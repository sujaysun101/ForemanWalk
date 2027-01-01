package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"time"
)

type Finding struct {
	ID         string `json:"id"`
	Category   string `json:"category"`
	Severity   string `json:"severity"` // critical, high, medium, low
	DueDate    string `json:"due_date"` // YYYY-MM-DD
	Resolved   bool   `json:"resolved"`
	Corrective string `json:"corrective"`
}

type WalkEvaluationRequest struct {
	SiteName string    `json:"site_name"`
	AsOf     string    `json:"as_of"` // YYYY-MM-DD
	Findings []Finding `json:"findings"`
}

type WalkEvaluationResponse struct {
	SiteName          string         `json:"site_name"`
	TotalFindings     int            `json:"total_findings"`
	OpenFindings      int            `json:"open_findings"`
	OverdueIDs        []string       `json:"overdue_ids"`
	SeverityBreakdown map[string]int `json:"severity_breakdown"`
	StopWorkRequired  bool           `json:"stop_work_required"`
}

var validSeverities = map[string]bool{
	"critical": true,
	"high":     true,
	"medium":   true,
	"low":      true,
}

func EvaluateWalk(req WalkEvaluationRequest) (WalkEvaluationResponse, error) {
	if req.SiteName == "" {
		return WalkEvaluationResponse{}, errors.New("site_name is required")
	}
	asOf, err := time.Parse("2006-01-02", req.AsOf)
	if err != nil {
		return WalkEvaluationResponse{}, errors.New("as_of must be YYYY-MM-DD")
	}
	res := WalkEvaluationResponse{
		SiteName:          req.SiteName,
		TotalFindings:     len(req.Findings),
		OverdueIDs:        []string{},
		SeverityBreakdown: map[string]int{},
	}
	for _, f := range req.Findings {
		if !validSeverities[f.Severity] {
			return WalkEvaluationResponse{}, errors.New("invalid severity: " + f.Severity)
		}
		res.SeverityBreakdown[f.Severity]++
		if f.Resolved {
			continue
		}
		res.OpenFindings++
		if f.Severity == "critical" {
			res.StopWorkRequired = true
		}
		if f.DueDate != "" {
			due, err := time.Parse("2006-01-02", f.DueDate)
			if err != nil {
				return WalkEvaluationResponse{}, errors.New("due_date must be YYYY-MM-DD for finding " + f.ID)
			}
			if due.Before(asOf) {
				res.OverdueIDs = append(res.OverdueIDs, f.ID)
			}
		}
	}
	return res, nil
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok", "service": "plumb-api"})
	})
	mux.HandleFunc("/v1/walks/evaluate", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req WalkEvaluationRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}
		res, err := EvaluateWalk(req)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(res)
	})
	port := os.Getenv("PORT")
	if port == "" {
		port = "8081"
	}
	log.Printf("plumb-api listening on :%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
