package syncx_test

import (
	"path/filepath"
	"testing"

	"foremanwalk/internal/store"
	"foremanwalk/internal/syncx"
)

func newEngine(t *testing.T) (*syncx.Engine, *store.Store, store.Site) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	site, err := st.CreateSite("Tower A")
	if err != nil {
		t.Fatal(err)
	}
	return &syncx.Engine{Store: st}, st, site
}

func rec(siteID int64, version int64, result string) syncx.PushRecord {
	return syncx.PushRecord{
		ClientID: "dev1-insp-1", SiteID: siteID, Inspector: "Sam Crew",
		Item: "Harness check", Result: result, Version: version,
	}
}

func TestPushApplyThenDuplicateRetry(t *testing.T) {
	eng, _, site := newEngine(t)
	out, err := eng.Push(rec(site.ID, 1, "pass"))
	if err != nil || out.Status != "applied" || out.Version != 1 {
		t.Fatalf("first push: %+v err %v", out, err)
	}
	// The airplane-mode retry: same record, same version, must not duplicate.
	out, err = eng.Push(rec(site.ID, 1, "pass"))
	if err != nil || out.Status != "duplicate" {
		t.Fatalf("retry push: %+v err %v", out, err)
	}
}

func TestSequentialUpdateApplies(t *testing.T) {
	eng, st, site := newEngine(t)
	_, _ = eng.Push(rec(site.ID, 1, "pass"))
	out, err := eng.Push(rec(site.ID, 2, "fail"))
	if err != nil || out.Status != "applied" || out.Version != 2 {
		t.Fatalf("update push: %+v err %v", out, err)
	}
	got, found, _ := st.GetInspectionByClientID("dev1-insp-1")
	if !found || got.Result != "fail" || got.Version != 2 {
		t.Fatalf("stored record wrong: %+v", got)
	}
}

func TestStalePushConflictsAndNeverOverwrites(t *testing.T) {
	eng, st, site := newEngine(t)
	_, _ = eng.Push(rec(site.ID, 1, "pass"))
	_, _ = eng.Push(rec(site.ID, 2, "fail"))
	// A second device still holding version 1 pushes its stale copy.
	out, err := eng.Push(rec(site.ID, 1, "pass"))
	if err != nil || out.Status != "conflict" {
		t.Fatalf("stale push: %+v err %v", out, err)
	}
	got, _, _ := st.GetInspectionByClientID("dev1-insp-1")
	if got.Result != "fail" || got.Version != 2 {
		t.Fatalf("server record must stay authoritative, got %+v", got)
	}
	n, _ := st.CountConflicts()
	if n != 1 {
		t.Fatalf("conflict must be recorded for human review, count %d", n)
	}
}

func TestInvalidResultRejected(t *testing.T) {
	eng, _, site := newEngine(t)
	if _, err := eng.Push(rec(site.ID, 1, "maybe")); err == nil {
		t.Fatal("an invalid checklist result must be rejected")
	}
}
