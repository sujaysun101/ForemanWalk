// Package web is ForemanWalk's REST API (stack spec 4.22: Go + Chi
// style routing, sync endpoints as first-class citizens, the standard
// portfolio error format). Auth is a bearer token checked against the
// API token env var; per-crew-member device enrolment replaces this
// single token in the next slice and is recorded as such in the README.
package web

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"os"

	"foremanwalk/internal/store"
	"foremanwalk/internal/syncx"
)

type Server struct {
	Store *store.Store
	Sync  *syncx.Engine
	Log   *slog.Logger
}

func writeError(w http.ResponseWriter, r *http.Request, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error":      map[string]any{"code": code, "message": message, "details": map[string]any{}},
		"request_id": r.Header.Get("x-request-id"),
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) auth(next http.Handler) http.Handler {
	want := os.Getenv("FOREMANWALK_API_TOKEN")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}
		if want == "" || r.Header.Get("Authorization") != "Bearer "+want {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "Missing or invalid API token.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
	mux.HandleFunc("GET /api/v1/sites", s.listSites)
	mux.HandleFunc("POST /api/v1/sites", s.createSite)
	mux.HandleFunc("GET /api/v1/inspections", s.listInspections)
	mux.HandleFunc("POST /api/v1/sync/push", s.syncPush)
	mux.HandleFunc("GET /api/v1/sync/pull", s.syncPull)
	return s.auth(mux)
}

func (s *Server) listSites(w http.ResponseWriter, r *http.Request) {
	sites, err := s.Store.ListSites()
	if err != nil {
		writeError(w, r, 500, "internal", "Could not list sites.")
		return
	}
	writeJSON(w, 200, map[string]any{"items": sites})
}

func (s *Server) createSite(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Name == "" {
		writeError(w, r, 400, "invalid_body", "A site needs a name.")
		return
	}
	site, err := s.Store.CreateSite(body.Name)
	if err != nil {
		writeError(w, r, 500, "internal", "Could not create the site.")
		return
	}
	writeJSON(w, 201, site)
}

func (s *Server) listInspections(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListInspectionsSince("")
	if err != nil {
		writeError(w, r, 500, "internal", "Could not list inspections.")
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}

func (s *Server) syncPush(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Records []syncx.PushRecord `json:"records"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, r, 400, "invalid_body", "Push body must be JSON with a records array.")
		return
	}
	outcomes := make([]syncx.Outcome, 0, len(body.Records))
	for _, rec := range body.Records {
		outcome, err := s.Sync.Push(rec)
		if err != nil {
			writeError(w, r, 422, "invalid_record", err.Error())
			return
		}
		outcomes = append(outcomes, outcome)
	}
	writeJSON(w, 200, map[string]any{"outcomes": outcomes})
}

func (s *Server) syncPull(w http.ResponseWriter, r *http.Request) {
	since := r.URL.Query().Get("since")
	items, err := s.Store.ListInspectionsSince(since)
	if err != nil {
		writeError(w, r, 500, "internal", "Could not pull inspections.")
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}
