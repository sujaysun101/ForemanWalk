package main

import "testing"

func TestEvaluateWalkStopWorkAndOverdue(t *testing.T) {
	res, err := EvaluateWalk(WalkEvaluationRequest{
		SiteName: "Site North-4",
		AsOf:     "2027-01-01",
		Findings: []Finding{
			{ID: "F-1", Category: "Fall Protection", Severity: "critical", DueDate: "2026-12-30", Resolved: false},
			{ID: "F-2", Category: "PPE", Severity: "medium", DueDate: "2027-01-05", Resolved: false},
			{ID: "F-3", Category: "Housekeeping", Severity: "low", DueDate: "2026-12-20", Resolved: true},
		},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.StopWorkRequired {
		t.Fatal("expected stop_work_required for unresolved critical finding")
	}
	if res.OpenFindings != 2 {
		t.Fatalf("expected 2 open findings, got %d", res.OpenFindings)
	}
	if len(res.OverdueIDs) != 1 || res.OverdueIDs[0] != "F-1" {
		t.Fatalf("expected overdue [F-1], got %v", res.OverdueIDs)
	}
}

func TestEvaluateWalkRejectsInvalidSeverity(t *testing.T) {
	_, err := EvaluateWalk(WalkEvaluationRequest{
		SiteName: "Site A",
		AsOf:     "2027-01-01",
		Findings: []Finding{{ID: "F-1", Severity: "extreme"}},
	})
	if err == nil {
		t.Fatal("expected error for invalid severity")
	}
}
