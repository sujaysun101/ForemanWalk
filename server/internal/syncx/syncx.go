// Package syncx implements ForemanWalk's offline sync semantics
// (stack spec 4.22). Devices work offline and push records when they
// reconnect. The conflict policy is the product's safety rule, decided
// in the spec, not in code review:
//
//   - A push carrying the current server version updates the record.
//   - A push carrying an older version than the server's is a CONFLICT.
//     Safety records are never silently overwritten: the incoming record
//     is stored in sync_conflicts for human review and the server copy
//     stays authoritative until a person resolves it.
//   - Pushes are idempotent: re-pushing the same client_id at the same
//     version is a no-op, so a retried upload never duplicates a record.
package syncx

import (
	"encoding/json"
	"fmt"

	"foremanwalk/internal/store"
)

type PushRecord struct {
	ClientID  string `json:"client_id"`
	SiteID    int64  `json:"site_id"`
	Inspector string `json:"inspector"`
	Item      string `json:"item"`
	Result    string `json:"result"`
	Note      string `json:"note"`
	Version   int64  `json:"version"`
}

type Outcome struct {
	ClientID string `json:"client_id"`
	Status   string `json:"status"` // applied | duplicate | conflict
	Version  int64  `json:"version"`
}

type Engine struct{ Store *store.Store }

func (e *Engine) Push(rec PushRecord) (Outcome, error) {
	if rec.Result != "pass" && rec.Result != "fail" && rec.Result != "na" {
		return Outcome{}, fmt.Errorf("invalid result %q", rec.Result)
	}
	existing, found, err := e.Store.GetInspectionByClientID(rec.ClientID)
	if err != nil {
		return Outcome{}, err
	}
	in := store.Inspection{
		ClientID: rec.ClientID, SiteID: rec.SiteID, Inspector: rec.Inspector,
		Item: rec.Item, Result: rec.Result, Note: rec.Note,
	}
	if !found {
		if rec.Version != 0 && rec.Version != 1 {
			raw, _ := json.Marshal(rec)
			if err := e.Store.RecordConflict(rec.ClientID, "first push arrived with a non-initial version", string(raw)); err != nil {
				return Outcome{}, err
			}
			return Outcome{ClientID: rec.ClientID, Status: "conflict", Version: 0}, nil
		}
		saved, err := e.Store.InsertInspection(in)
		if err != nil {
			return Outcome{}, err
		}
		return Outcome{ClientID: rec.ClientID, Status: "applied", Version: saved.Version}, nil
	}
	if rec.Version == existing.Version {
		// Same version: a retry of an upload that already landed, or a
		// device re-pushing unchanged data. Either way, no duplicate.
		return Outcome{ClientID: rec.ClientID, Status: "duplicate", Version: existing.Version}, nil
	}
	if rec.Version == existing.Version+1 {
		saved, err := e.Store.UpdateInspection(in)
		if err != nil {
			return Outcome{}, err
		}
		return Outcome{ClientID: rec.ClientID, Status: "applied", Version: saved.Version}, nil
	}
	// Stale or skipped version: never overwrite a safety record silently.
	raw, _ := json.Marshal(rec)
	reason := fmt.Sprintf("incoming version %d against server version %d", rec.Version, existing.Version)
	if err := e.Store.RecordConflict(rec.ClientID, reason, string(raw)); err != nil {
		return Outcome{}, err
	}
	return Outcome{ClientID: rec.ClientID, Status: "conflict", Version: existing.Version}, nil
}
