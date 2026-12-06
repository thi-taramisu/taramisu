package main

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// serve starts a server on a loopback port and returns the API-style address ":<port>" that check resolves to it.
func serve(t *testing.T, handler http.HandlerFunc) string {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	_, port, err := net.SplitHostPort(server.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	return ":" + port
}

func TestCheckReadyAPI(t *testing.T) {
	var path string
	addr := serve(t, func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	if err := check(context.Background(), http.DefaultClient, addr, defaultPath); err != nil {
		t.Fatalf("check() error = %v, want nil", err)
	}
	if path != "/health/ready" {
		t.Fatalf("requested %q, want /health/ready", path)
	}
}

func TestCheckNotReady(t *testing.T) {
	addr := serve(t, func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "database unavailable", http.StatusServiceUnavailable)
	})
	err := check(context.Background(), http.DefaultClient, addr, defaultPath)
	if err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("check() error = %v, want a 503 error", err)
	}
}

func TestCheckNothingListening(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	_ = listener.Close()
	if err := check(context.Background(), http.DefaultClient, ":"+port, defaultPath); err == nil {
		t.Fatal("check() error = nil, want an error when no API listens")
	}
}

func TestCheckInvalidAddr(t *testing.T) {
	if err := check(context.Background(), http.DefaultClient, "8080", defaultPath); err == nil {
		t.Fatal("check() error = nil, want an error for an address without port separator")
	}
}

func TestCheckGivenPath(t *testing.T) {
	var path string
	addr := serve(t, func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
	})
	if err := check(context.Background(), http.DefaultClient, addr, "/health/live"); err != nil {
		t.Fatalf("check() error = %v, want nil", err)
	}
	if path != "/health/live" {
		t.Fatalf("requested %q, want /health/live", path)
	}
}
