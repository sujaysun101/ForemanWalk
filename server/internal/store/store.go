// Package store is ForemanWalk's server-side system of record
// (stack spec 4.22: Postgres in production; this slice runs the same
// schema on SQLite so the sync semantics are testable anywhere).
// The production migration to Postgres is a DSN change plus the
// migration files under migrations/, which are written in portable SQL.
package store

import (
	"database/sql"
	"fmt"
	"time"

	_ "modernc.org/sqlite"
)

type Store struct{ DB *sql.DB }

var migrations = []string{
	`CREATE TABLE IF NOT EXISTS sites (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		created_at TEXT NOT NULL
	);`,
	`CREATE TABLE IF NOT EXISTS inspections (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		client_id TEXT NOT NULL UNIQUE,
		site_id INTEGER NOT NULL REFERENCES sites(id),
		inspector TEXT NOT NULL,
		item TEXT NOT NULL,
		result TEXT NOT NULL CHECK(result IN ('pass','fail','na')),
		note TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		updated_at TEXT NOT NULL,
		created_at TEXT NOT NULL
	);`,
	`CREATE TABLE IF NOT EXISTS sync_conflicts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		client_id TEXT NOT NULL,
		reason TEXT NOT NULL,
		incoming TEXT NOT NULL,
		created_at TEXT NOT NULL
	);`,
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{DB: db}
	for _, m := range migrations {
		if _, err := db.Exec(m); err != nil {
			return nil, fmt.Errorf("migration: %w", err)
		}
	}
	return s, nil
}

func Now() string { return time.Now().UTC().Format(time.RFC3339) }

type Site struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type Inspection struct {
	ID        int64  `json:"id"`
	ClientID  string `json:"client_id"`
	SiteID    int64  `json:"site_id"`
	Inspector string `json:"inspector"`
	Item      string `json:"item"`
	Result    string `json:"result"`
	Note      string `json:"note"`
	Version   int64  `json:"version"`
	UpdatedAt string `json:"updated_at"`
}

func (s *Store) CreateSite(name string) (Site, error) {
	res, err := s.DB.Exec(`INSERT INTO sites(name, created_at) VALUES(?,?)`, name, Now())
	if err != nil {
		return Site{}, err
	}
	id, _ := res.LastInsertId()
	return Site{ID: id, Name: name}, nil
}

func (s *Store) ListSites() ([]Site, error) {
	rows, err := s.DB.Query(`SELECT id, name FROM sites ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Site
	for rows.Next() {
		var site Site
		if err := rows.Scan(&site.ID, &site.Name); err != nil {
			return nil, err
		}
		out = append(out, site)
	}
	return out, rows.Err()
}

func (s *Store) GetInspectionByClientID(clientID string) (Inspection, bool, error) {
	var in Inspection
	err := s.DB.QueryRow(
		`SELECT id, client_id, site_id, inspector, item, result, note, version, updated_at
		 FROM inspections WHERE client_id=?`, clientID).
		Scan(&in.ID, &in.ClientID, &in.SiteID, &in.Inspector, &in.Item, &in.Result, &in.Note, &in.Version, &in.UpdatedAt)
	if err == sql.ErrNoRows {
		return Inspection{}, false, nil
	}
	return in, err == nil, err
}

func (s *Store) InsertInspection(in Inspection) (Inspection, error) {
	res, err := s.DB.Exec(
		`INSERT INTO inspections(client_id, site_id, inspector, item, result, note, version, updated_at, created_at)
		 VALUES(?,?,?,?,?,?,1,?,?)`,
		in.ClientID, in.SiteID, in.Inspector, in.Item, in.Result, in.Note, Now(), Now())
	if err != nil {
		return Inspection{}, err
	}
	id, _ := res.LastInsertId()
	in.ID = id
	in.Version = 1
	in.UpdatedAt = Now()
	return in, nil
}

func (s *Store) UpdateInspection(in Inspection) (Inspection, error) {
	_, err := s.DB.Exec(
		`UPDATE inspections SET site_id=?, inspector=?, item=?, result=?, note=?, version=version+1, updated_at=? WHERE client_id=?`,
		in.SiteID, in.Inspector, in.Item, in.Result, in.Note, Now(), in.ClientID)
	if err != nil {
		return Inspection{}, err
	}
	got, _, err := s.GetInspectionByClientID(in.ClientID)
	return got, err
}

func (s *Store) ListInspectionsSince(since string) ([]Inspection, error) {
	rows, err := s.DB.Query(
		`SELECT id, client_id, site_id, inspector, item, result, note, version, updated_at
		 FROM inspections WHERE updated_at > ? ORDER BY updated_at, id`, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Inspection
	for rows.Next() {
		var in Inspection
		if err := rows.Scan(&in.ID, &in.ClientID, &in.SiteID, &in.Inspector, &in.Item, &in.Result, &in.Note, &in.Version, &in.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, in)
	}
	return out, rows.Err()
}

func (s *Store) RecordConflict(clientID, reason, incoming string) error {
	_, err := s.DB.Exec(
		`INSERT INTO sync_conflicts(client_id, reason, incoming, created_at) VALUES(?,?,?,?)`,
		clientID, reason, incoming, Now())
	return err
}

func (s *Store) CountConflicts() (int, error) {
	var n int
	err := s.DB.QueryRow(`SELECT COUNT(*) FROM sync_conflicts`).Scan(&n)
	return n, err
}
