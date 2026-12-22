package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/config"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
	"github.com/thi-taramisu/taramisu/backend/internal/llm"
	"github.com/thi-taramisu/taramisu/backend/internal/logging"
	"github.com/thi-taramisu/taramisu/backend/internal/storage"
)

// HTTP draining, pool closure, and Sentry flushing together stay below the API's
// stop_grace_period (70s) in deploy/compose.backend.yaml. Keep these budgets in sync.
// Draining lasts as long as one model call may, so an update does not cut off an assistant answer.
const (
	shutdownTimeout    = llm.RequestTimeout
	poolCloseTimeout   = time.Second
	sentryFlushTimeout = 5 * time.Second
	// stopLinger keeps a stopping instance, and so its address, for at least this long after it stopped accepting
	// connections; it runs alongside draining. NGINX keeps the address until it resolves the name again (every 2s):
	// meanwhile a refused connection is retried at once on another instance, an address that is gone only after
	// the connect timeout, which fails the request if NGINX re-resolves in between.
	stopLinger = 3 * time.Second
)

// How often a new instance asks for its database; it listens only once the database answers.
const databaseWaitInterval = 500 * time.Millisecond

func main() { os.Exit(exitCode()) }

func exitCode() int {
	options := sentry.ClientOptions{
		Dsn:         os.Getenv("SENTRY_DSN"),
		Environment: os.Getenv("SENTRY_ENVIRONMENT"),
		Release:     os.Getenv("SENTRY_RELEASE"),
	}
	if tunnel := os.Getenv("SENTRY_TUNNEL_URL"); options.Dsn != "" && tunnel != "" {
		transport, err := logging.NewTunnelTransport(tunnel)
		if err != nil {
			slog.Error("configure Sentry ingest tunnel", "error", err)
			return 1
		}
		options.HTTPTransport = transport
	}
	logLevel := new(slog.LevelVar)
	logger, flush, err := logging.New(options, os.Stderr, logLevel)
	if err != nil {
		slog.Error("initialize logging", "error", err)
		return 1
	}
	slog.SetDefault(logger)
	defer func() {
		if !flush(sentryFlushTimeout) {
			slog.New(slog.NewJSONHandler(os.Stderr, nil)).Warn("Sentry flush timed out")
		}
	}()
	if err := run(logLevel); err != nil {
		slog.Error("server stopped", "error", err)
		return 1
	}
	return 0
}

func run(logLevel *slog.LevelVar) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logLevel.Set(cfg.LogLevel)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// Once shutdown starts, restore default signal handling so a second signal terminates immediately.
	context.AfterFunc(ctx, stop)
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer closePool(pool, poolCloseTimeout)
	queries := db.NewStore(pool)
	// Deferred after closePool, so the cleanups are cancelled before the pool closes, also when run returns early.
	purgeCtx, stopPurge := context.WithCancel(ctx)
	defer stopPurge()
	go runCleanup(purgeCtx, "deleted projects", purgeDeletedProjects(queries, cfg.ProjectDeleteGracePeriod), cleanupInterval, cleanupRetry)
	go runCleanup(purgeCtx, "audit retention", purgeAuditEvents(queries, cfg.AuditRetentionAfterDelete), cleanupInterval, cleanupRetry)
	iam, err := auth.New(ctx, auth.Config{
		Issuer:   cfg.OIDCIssuer,
		ClientID: cfg.OIDCClientID,
		JWKSURL:  cfg.OIDCJWKSURL,
	}, queries)
	if err != nil {
		return fmt.Errorf("configure authentication: %w", err)
	}
	files := httpapi.NewAttachments(queries.Queries, storage.New(cfg.S3))
	cleanupCtx, stopCleanup := context.WithCancel(ctx)
	cleanupDone := make(chan struct{})
	go func() { defer close(cleanupDone); files.RunCleanup(cleanupCtx) }()
	defer func() { stopCleanup(); <-cleanupDone }()
	opts := []httpapi.Option{httpapi.WithAttachments(files)}
	if cfg.AuthentikURL != "" && cfg.AuthentikToken != "" {
		directory, err := auth.NewDirectoryResolver(auth.DirectoryConfig{
			BaseURL: cfg.AuthentikURL,
			Token:   cfg.AuthentikToken,
			TTL:     cfg.AuthentikMetadataCacheTTL,
		})
		if err != nil {
			return fmt.Errorf("configure Authentik directory: %w", err)
		}
		opts = append(opts, httpapi.WithDirectory(directory))
		go runCleanup(purgeCtx, "account sync", syncAccounts(directory, queries, accountSyncConfirmAfter), accountSyncInterval, accountSyncRetry)
	} else {
		slog.Warn("AUTHENTIK_API_URL or AUTHENTIK_API_TOKEN not set: member names are hidden, adding members is disabled, " +
			"and deleted accounts and groups are not removed")
	}
	if cfg.RequireIfMatch {
		opts = append(opts, httpapi.WithRequiredIfMatch())
	} else {
		slog.Info("REQUIRE_IF_MATCH is off: changes without If-Match are not checked for conflicting edits")
	}
	if cfg.MCPWriteEnabled {
		opts = append(opts, httpapi.WithMCPWrite())
		slog.Info("MCP_WRITE_ENABLED is on: MCP clients can change project data (experimental)")
	}
	if client, reason := assistantClient(cfg); client != nil {
		opts = append(opts, httpapi.WithAssistant(client, cfg.LLMModel))
	} else if cfg.AssistantEnabled {
		slog.Warn(reason)
	} else {
		slog.Info(reason)
	}
	handler := httpapi.New(queries, iam, opts...)
	if os.Getenv("SENTRY_DSN") != "" {
		handler = logging.WithSentryHub(handler)
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	if err := waitForDatabase(ctx, queries, databaseWaitInterval); err != nil {
		return err
	}
	listener, err := net.Listen("tcp", cfg.HTTPAddr)
	if err != nil {
		return err
	}
	slog.Info("HTTP server listening", "address", listener.Addr().String())
	// The deferred closePool runs only after serve has drained in-flight requests.
	return serve(ctx, server, listener, shutdownTimeout, stopLinger)
}

// waitForDatabase returns once the readiness query of /health/ready succeeds, so the API starts listening only
// when it can serve requests: during a deployment, NGINX may send requests to a new instance as soon as it accepts
// connections (deploy/roll.sh), while refused connections are retried on another instance. It waits until the
// container stops: a database that comes back later still gets the API serving, and a deployment gives up on its own.
func waitForDatabase(ctx context.Context, database handlers.StatusReader, interval time.Duration) error {
	for attempt := 0; ; attempt++ {
		_, err := database.GetServiceStatus(ctx)
		if err == nil {
			if attempt > 0 {
				slog.Info("database reachable; accepting requests")
			}
			return nil
		}
		// Warnings also reach Sentry, so only the first failure is one.
		if attempt == 0 {
			slog.Warn("database not reachable yet; not accepting requests until it is", "error", err)
		} else {
			slog.Debug("database still not reachable", "error", err)
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("stopped while waiting for the database: %w", err)
		case <-time.After(interval):
		}
	}
}

// closePool closes the pool but gives up after timeout, so a handler that ignores its cancelled context and
// keeps a connection cannot hold the process until SIGKILL.
func closePool(pool interface{ Close() }, timeout time.Duration) {
	closed := make(chan struct{})
	go func() {
		pool.Close()
		close(closed)
	}()
	select {
	case <-closed:
	case <-time.After(timeout):
		slog.Error("database pool did not close in time; exiting with connections still in use", "timeout", timeout)
	}
}

// serve handles requests until ctx is cancelled or Serve fails, then stops accepting connections and waits up
// to timeout for in-flight requests to finish, and at least linger in total. Serve returns as soon as Shutdown
// starts, so returning on that alone would cut off requests that are still running. It returns Serve's error, or nil
// for a planned stop.
func serve(ctx context.Context, server *http.Server, listener net.Listener, timeout, linger time.Duration) error {
	serveErr := make(chan error, 1)
	go func() { serveErr <- server.Serve(listener) }()
	var failed error
	select {
	case failed = <-serveErr:
		// Serve stopped on its own, e.g. because Accept failed; requests it already accepted still run.
	case <-ctx.Done():
	}
	lingered := time.After(linger)
	drain(ctx, server, timeout)
	<-lingered
	if failed != nil {
		return failed
	}
	if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// drain shuts the server down gracefully. Requests still running after timeout get their connections closed,
// which cancels their contexts; that is logged, not returned, because a planned stop is not a crash. It logs
// right away because the deferred closePool in run may still wait for those requests.
func drain(ctx context.Context, server *http.Server, timeout time.Duration) {
	shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
	defer cancel()
	err := server.Shutdown(shutdownCtx)
	switch {
	case err == nil:
	case errors.Is(err, context.DeadlineExceeded):
		slog.Error("HTTP server did not drain in time; closing remaining connections", "timeout", timeout)
		if err := server.Close(); err != nil {
			slog.Error("closing remaining HTTP connections failed", "error", err)
		}
	default:
		// Shutdown still waited for in-flight requests; only closing the listener failed.
		slog.Error("closing the HTTP listener failed during shutdown", "error", err)
	}
}

// assistantClient returns the model client for the AI assistant, or nil and the reason it is off. The assistant
// needs both the feature flag and the LLM service, so it can be merged into main without reaching users (#393).
func assistantClient(cfg config.Config) (llm.Client, string) {
	if !cfg.AssistantEnabled {
		return nil, "ASSISTANT_ENABLED is off: the AI assistant is disabled"
	}
	if cfg.LLMURL == "" {
		return nil, "LLM_URL not set: the AI assistant is disabled"
	}
	return llm.NewHTTPClient(cfg.LLMURL), ""
}
