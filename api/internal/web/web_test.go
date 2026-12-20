package web_test

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"foremanwalk/internal/store"
	"foremanwalk/internal/syncx"
	"foremanwalk/internal/web"
)

func newServer(t *testing.T) http.Handler {
	t.Helper()
	t.Setenv("FOREMANWALK_API_TOKEN", "test-token")
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	srv := &web.Server{Store: st, Sync: &syncx.Engine{Store: st}}
	return srv.Handler()
}

func authed(method, path, body string) *http.Request {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer test-token")
	req.Header.Set("Content-Type", "application/json")
	return req
}

func TestAuthRequired(t *testing.T) {
	h := newServer(t)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sites", nil))
	if rec.Code != http.StatusUnauthorized || !strings.Contains(rec.Body.String(), "unauthorized") {
		t.Fatalf("expected the standard 401 error format, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestSiteAndSyncFlow(t *testing.T) {
	h := newServer(t)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, authed(http.MethodPost, "/api/v1/sites", `{"name":"Tower A"}`))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create site: %d %s", rec.Code, rec.Body.String())
	}
	push := `{"records":[{"client_id":"dev1-insp-1","site_id":1,"inspector":"Sam Crew","item":"Harness check","result":"pass","version":1}]}`
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, authed(http.MethodPost, "/api/v1/sync/push", push))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"applied"`) {
		t.Fatalf("push: %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, authed(http.MethodGet, "/api/v1/sync/pull?since=", ""))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Harness check") {
		t.Fatalf("pull: %d %s", rec.Code, rec.Body.String())
	}
}
