// Command llm is the LLM service from the architecture overview: a thin forwarder between the API and an
// OpenAI-compatible model API (SAIA by GWDG). It holds the API key, so the key never reaches the API, and it is
// the only container with internet access for model requests (network llm-egress in deploy/compose.llm.yaml).
//
// It forwards only the endpoints the API needs and never logs request or response bodies. It has no
// authentication of its own: only the API can reach it, through the internal llm network.
// Optionally it reports chat completions to a self-hosted Langfuse (langfuse.go).
package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/thi-taramisu/taramisu/backend/internal/llm"
)

const (
	defaultHTTPAddr    = ":8080"
	defaultUpstreamURL = "https://chat-ai.academiccloud.de"
	// maxRequestBytes bounds a chat request, including the conversation history and tool results.
	maxRequestBytes = 1 << 20
	// maxTracedResponseBytes bounds how much of a model response is kept for a Langfuse report.
	maxTracedResponseBytes = 1 << 20
	// shutdownTimeout lets running model requests finish when the service stops, e.g. during an update
	// (deploy/roll.sh); stop_grace_period in deploy/compose.llm.yaml is longer.
	shutdownTimeout = llm.RequestTimeout
)

func main() {
	if err := run(); err != nil {
		slog.Error("llm service stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	addr := envOr("HTTP_ADDR", defaultHTTPAddr)
	upstream, err := parseUpstream(envOr("LLM_UPSTREAM_URL", defaultUpstreamURL))
	if err != nil {
		return err
	}
	apiKey := os.Getenv("LLM_API_KEY")
	if apiKey == "" {
		slog.Warn("LLM_API_KEY not set: the assistant is disabled and every model request returns 503")
	}
	tracing, err := newLangfuseFromEnv()
	if err != nil {
		return err
	}
	if tracing != nil {
		slog.Info("reporting model requests to Langfuse", "host", os.Getenv("LANGFUSE_HOST"))
		defer tracing.wait()
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	server := &http.Server{Handler: newHandler(upstream, apiKey, tracing), ReadHeaderTimeout: 5 * time.Second}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	slog.Info("llm service listening", "address", listener.Addr().String(), "upstream", upstream.Host)

	serveErr := make(chan error, 1)
	go func() { serveErr <- server.Serve(listener) }()
	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return err
	}
	if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// newHandler forwards the allowed endpoints to upstream and adds the API key. Paths are kept as they are,
// so upstream is the base URL without /v1. Other paths get 404, other methods on an allowed path 405.
// With tracing, chat completions are also reported to Langfuse; tracing may be nil.
func newHandler(upstream *url.URL, apiKey string, tracing *langfuse) http.Handler {
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(upstream)
			// Only our key leaves the network; nothing the caller sent is passed on as credentials.
			r.Out.Header.Del("Cookie")
			r.Out.Header.Del(llm.TraceHeader)
			// Without the caller's Accept-Encoding, Go's transport asks for gzip itself and unpacks the
			// response. Otherwise a compressed response would reach the trace as bytes it cannot read.
			r.Out.Header.Del("Accept-Encoding")
			r.Out.Header.Set("Authorization", "Bearer "+apiKey)
		},
		// Pass streamed (SSE) responses on immediately instead of buffering them.
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			slog.Error("model API request failed", "path", r.URL.Path, "error", err)
			http.Error(w, "model API unavailable", http.StatusBadGateway)
		},
	}

	forward := func(trace bool) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if apiKey == "" {
				http.Error(w, "assistant is not configured", http.StatusServiceUnavailable)
				return
			}
			// Read the whole body first, so an oversized request is rejected before anything reaches the model API.
			body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRequestBytes))
			if err != nil {
				var tooLarge *http.MaxBytesError
				if errors.As(err, &tooLarge) {
					http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
					return
				}
				http.Error(w, "could not read request", http.StatusBadRequest)
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(body))
			r.ContentLength = int64(len(body))
			traced := trace && tracing != nil
			traceID := traceIDFrom(r)
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK, keep: traced}
			proxy.ServeHTTP(rec, r)
			end := time.Now()
			slog.Info("model request", "method", r.Method, "path", r.URL.Path, "status", rec.status,
				"duration", end.Sub(start).Round(time.Millisecond))
			if traced {
				tracing.report(r.Context(), generation{traceID: traceID, start: start, end: end, status: rec.status,
					request: body, response: rec.body.Bytes()})
			}
		}
	}

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/chat/completions", forward(true))
	mux.HandleFunc("GET /v1/models", forward(false))
	// Docker's healthcheck (/healthcheck /health/live): the service runs, without asking the model API.
	mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	return mux
}

// statusRecorder remembers the status code for the request log and, with keep, the start of the body for tracing.
// Unwrap lets the proxy flush streamed responses.
type statusRecorder struct {
	http.ResponseWriter
	status int
	keep   bool
	body   bytes.Buffer
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *statusRecorder) Write(p []byte) (int, error) {
	if r.keep {
		if room := maxTracedResponseBytes - r.body.Len(); room > 0 {
			r.body.Write(p[:min(len(p), room)])
		}
	}
	return r.ResponseWriter.Write(p)
}

func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// parseUpstream checks LLM_UPSTREAM_URL. The service forwards /v1/... paths unchanged, so the URL must not end in
// /v1 like the base URL that OpenAI-compatible clients usually take; every request would go to /v1/v1/... otherwise.
func parseUpstream(raw string) (*url.URL, error) {
	upstream, err := url.Parse(raw)
	if err != nil || (upstream.Scheme != "http" && upstream.Scheme != "https") || upstream.Host == "" {
		return nil, fmt.Errorf("invalid LLM_UPSTREAM_URL %q", raw)
	}
	if strings.HasSuffix(strings.TrimRight(upstream.Path, "/"), "/v1") {
		return nil, fmt.Errorf("invalid LLM_UPSTREAM_URL %q: leave out /v1, the service adds it", raw)
	}
	return upstream, nil
}

func envOr(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
