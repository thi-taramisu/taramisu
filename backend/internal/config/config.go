package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	defaultHTTPAddr = ":8080"
	// defaultLLMModel called a tool for every question in the tests for #299. The faster qwen3-30b-a3b-instruct-2507
	// answered some of them without a tool and invented project data.
	defaultLLMModel = "qwen3.6-35b-a3b"
)

// Config contains the runtime configuration for the API.
type Config struct {
	S3                        S3Config
	HTTPAddr                  string
	DatabaseURL               string
	OIDCIssuer                string
	OIDCClientID              string
	OIDCJWKSURL               string
	AuthentikURL              string
	AuthentikToken            string
	IAMUserCacheTTL           time.Duration
	AuthentikMetadataCacheTTL time.Duration
	// AssistantEnabled turns the AI assistant on; off by default so it can ship in main unused (#393).
	AssistantEnabled bool
	// LLMURL is the base URL of the LLM service (deploy/compose.llm.yaml); empty disables the assistant.
	LLMURL                    string
	LLMModel                  string
	LogLevel                  slog.Level
	AuditRetentionAfterDelete time.Duration
	ProjectDeleteGracePeriod  time.Duration
	// RequireIfMatch rejects a PUT, PATCH, or DELETE on a versioned record without If-Match with 428.
	RequireIfMatch bool
	// MCPWriteEnabled offers the experimental MCP tools that change project data (ADR 0007).
	MCPWriteEnabled bool
}

// S3Config holds S3 settings.
type S3Config struct {
	Endpoint     string
	Region       string
	Bucket       string
	AccessKey    string
	SecretKey    string
	UsePathStyle bool
}

// Load reads and validates the runtime configuration from the environment.
func Load() (Config, error) {
	httpAddr := os.Getenv("HTTP_ADDR")
	if httpAddr == "" {
		httpAddr = defaultHTTPAddr
	}
	if err := validateHTTPAddr(httpAddr); err != nil {
		return Config{}, fmt.Errorf("invalid HTTP_ADDR: %w", err)
	}

	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	if err := validateDatabaseURL(databaseURL); err != nil {
		return Config{}, fmt.Errorf("invalid DATABASE_URL: %w", err)
	}

	oidcIssuer := os.Getenv("OIDC_ISSUER")
	if oidcIssuer != "" {
		if err := validateHTTPURL(oidcIssuer); err != nil {
			return Config{}, fmt.Errorf("invalid OIDC_ISSUER: %w", err)
		}
	}

	oidcJWKSURL := os.Getenv("OIDC_JWKS_URL")
	if oidcJWKSURL == "" && oidcIssuer != "" {
		oidcJWKSURL = strings.TrimRight(oidcIssuer, "/") + "/jwks/"
	}
	if oidcJWKSURL != "" {
		if err := validateHTTPURL(oidcJWKSURL); err != nil {
			return Config{}, fmt.Errorf("invalid OIDC_JWKS_URL: %w", err)
		}
	}

	authentikURL := os.Getenv("AUTHENTIK_API_URL")
	if authentikURL != "" {
		if err := validateHTTPURL(authentikURL); err != nil {
			return Config{}, fmt.Errorf("invalid AUTHENTIK_API_URL: %w", err)
		}
	}

	authentikToken := os.Getenv("AUTHENTIK_API_TOKEN")

	iamUserCacheTTL := 10 * time.Minute
	if raw := os.Getenv("IAM_USER_CACHE_TTL"); raw != "" {
		parsed, err := time.ParseDuration(raw)
		if err != nil || parsed <= 0 {
			return Config{}, fmt.Errorf("invalid IAM_USER_CACHE_TTL: must be a positive duration: %q", raw)
		}
		iamUserCacheTTL = parsed
	}

	authentikMetadataCacheTTL := 5 * time.Minute
	if raw := os.Getenv("AUTHENTIK_METADATA_CACHE_TTL"); raw != "" {
		parsed, err := time.ParseDuration(raw)
		if err != nil || parsed <= 0 {
			return Config{}, fmt.Errorf("invalid AUTHENTIK_METADATA_CACHE_TTL: must be a positive duration: %q", raw)
		}
		authentikMetadataCacheTTL = parsed
	}

	llmURL := os.Getenv("LLM_URL")
	if llmURL != "" {
		if err := validateHTTPURL(llmURL); err != nil {
			return Config{}, fmt.Errorf("invalid LLM_URL: %w", err)
		}
	}
	llmModel := os.Getenv("LLM_MODEL")
	if llmModel == "" {
		llmModel = defaultLLMModel
	}

	s3, err := loadS3()
	if err != nil {
		return Config{}, err
	}

	// Audit events of a deleted project are kept this long after its deletion was requested (one year).
	auditRetentionAfterDelete, err := positiveDuration("AUDIT_RETENTION_AFTER_DELETE", 8760*time.Hour)
	if err != nil {
		return Config{}, err
	}
	// A deleted project can be restored this long, then it is deleted for good (30 days).
	projectDeleteGracePeriod, err := positiveDuration("PROJECT_DELETE_GRACE_PERIOD", 720*time.Hour)
	if err != nil {
		return Config{}, err
	}

	// Off until every client sends If-Match, so that the current frontend can still save (#241).
	requireIfMatch, err := boolEnv("REQUIRE_IF_MATCH")
	if err != nil {
		return Config{}, err
	}
	assistantEnabled, err := boolEnv("ASSISTANT_ENABLED")
	if err != nil {
		return Config{}, err
	}
	mcpWriteEnabled, err := boolEnv("MCP_WRITE_ENABLED")
	if err != nil {
		return Config{}, err
	}

	logLevel := slog.LevelInfo
	if raw := os.Getenv("LOG_LEVEL"); raw != "" {
		if err := logLevel.UnmarshalText([]byte(raw)); err != nil {
			return Config{}, fmt.Errorf("invalid LOG_LEVEL: must be debug, info, warn, or error: %q", raw)
		}
	}

	return Config{
		S3:                        s3,
		HTTPAddr:                  httpAddr,
		DatabaseURL:               databaseURL,
		OIDCIssuer:                oidcIssuer,
		OIDCClientID:              os.Getenv("OIDC_CLIENT_ID"),
		OIDCJWKSURL:               oidcJWKSURL,
		AuthentikURL:              authentikURL,
		AuthentikToken:            authentikToken,
		IAMUserCacheTTL:           iamUserCacheTTL,
		AuthentikMetadataCacheTTL: authentikMetadataCacheTTL,
		AssistantEnabled:          assistantEnabled,
		LLMURL:                    llmURL,
		LLMModel:                  llmModel,
		LogLevel:                  logLevel,
		AuditRetentionAfterDelete: auditRetentionAfterDelete,
		ProjectDeleteGracePeriod:  projectDeleteGracePeriod,
		RequireIfMatch:            requireIfMatch,
		MCPWriteEnabled:           mcpWriteEnabled,
	}, nil
}

func validateHTTPAddr(addr string) error {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("must be a valid host:port address: %w", err)
	}
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 0 || portNumber > 65535 {
		return fmt.Errorf("port %q must be between 0 and 65535", port)
	}
	return nil
}

func validateDatabaseURL(rawURL string) error {
	databaseURL, err := url.Parse(rawURL)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			return urlErr.Err
		}
		return errors.New("must be a valid URL")
	}
	if databaseURL.Scheme != "postgres" && databaseURL.Scheme != "postgresql" {
		return errors.New("scheme must be postgres or postgresql")
	}
	if databaseURL.Hostname() == "" {
		return errors.New("host is required")
	}
	return nil
}

func validateHTTPURL(rawURL string) error {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			return urlErr.Err
		}
		return errors.New("must be a valid URL")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return errors.New("scheme must be http or https")
	}
	if parsed.Hostname() == "" {
		return errors.New("host is required")
	}
	if parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
		return errors.New("must not contain credentials, query parameters, or fragments")
	}
	return nil
}

func loadS3() (S3Config, error) {
	cfg := S3Config{Endpoint: os.Getenv("S3_ENDPOINT"), Region: os.Getenv("S3_REGION"), Bucket: os.Getenv("S3_BUCKET"), AccessKey: os.Getenv("S3_ACCESS_KEY"), SecretKey: os.Getenv("S3_SECRET_KEY"), UsePathStyle: true}
	for _, field := range []struct{ name, value string }{
		{"S3_ENDPOINT", cfg.Endpoint}, {"S3_BUCKET", cfg.Bucket}, {"S3_ACCESS_KEY", cfg.AccessKey}, {"S3_SECRET_KEY", cfg.SecretKey},
	} {
		if field.value == "" {
			return S3Config{}, fmt.Errorf("%s is required", field.name)
		}
	}
	endpoint, err := url.Parse(cfg.Endpoint)
	if err != nil || (endpoint.Scheme != "http" && endpoint.Scheme != "https") || endpoint.Hostname() == "" || endpoint.User != nil || endpoint.RawQuery != "" || endpoint.Fragment != "" || (endpoint.Path != "" && endpoint.Path != "/") {
		return S3Config{}, errors.New("invalid S3_ENDPOINT: must be an http(s) origin without credentials, query or fragment")
	}
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$`).MatchString(cfg.Bucket) {
		return S3Config{}, errors.New("invalid S3_BUCKET: use 3-63 lowercase letters, numbers or hyphens")
	}
	if cfg.Region == "" {
		cfg.Region = "us-east-1"
	}
	return cfg, nil
}

// positiveDuration reads a duration such as "720h" from the environment variable name, or returns
// fallback if it is not set.
func positiveDuration(name string, fallback time.Duration) (time.Duration, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	parsed, err := time.ParseDuration(raw)
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("invalid %s: must be a positive duration: %q", name, raw)
	}
	return parsed, nil
}

// boolEnv reads a boolean variable; unset or empty is false.
func boolEnv(name string) (bool, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return false, nil
	}
	parsed, err := strconv.ParseBool(raw)
	if err != nil {
		return false, fmt.Errorf("invalid %s: must be a boolean such as true or false: %q", name, raw)
	}
	return parsed, nil
}
