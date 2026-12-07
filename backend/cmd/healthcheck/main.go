// Command healthcheck reports whether the service in the same container is ready to serve requests.
// Docker runs it as the healthcheck of the API and the LLM service, which share a distroless image without shell or
// wget (deploy/compose.backend.yaml, deploy/compose.llm.yaml). It asks GET on the given path (default /health/ready)
// at the port from HTTP_ADDR (default :8080) and exits with 0 when the service answers 200.
// Deployments stop the old instances only once the new ones report healthy (deploy/roll.sh).
package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"
)

const (
	defaultHTTPAddr = ":8080"
	defaultPath     = "/health/ready"
	timeout         = 2 * time.Second
)

func main() {
	os.Exit(run())
}

func run() int {
	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = defaultHTTPAddr
	}
	path := defaultPath
	if len(os.Args) > 1 {
		path = os.Args[1]
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	if err := check(ctx, http.DefaultClient, addr, path); err != nil {
		fmt.Fprintln(os.Stderr, "not ready:", err)
		return 1
	}
	return 0
}

// check asks path of the service listening on addr, always through the loopback interface:
// only the port is taken from addr.
func check(ctx context.Context, client *http.Client, addr, path string) error {
	_, portText, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid HTTP_ADDR %q: %w", addr, err)
	}
	port, err := strconv.ParseUint(portText, 10, 16)
	if err != nil {
		return fmt.Errorf("invalid port in HTTP_ADDR %q: %w", addr, err)
	}
	url := fmt.Sprintf("http://127.0.0.1:%d%s", port, path)
	// #nosec G704 -- fixed loopback host; the port is parsed as a number from the container's HTTP_ADDR, and the
	// path comes from the healthcheck command in the Compose file.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return err
	}
	// #nosec G704 -- same request as above.
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %s", url, resp.Status)
	}
	return nil
}
