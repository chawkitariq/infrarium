package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestDataOfAnotherSchemaIsSetAside(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "infrarium.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("PRAGMA journal_mode = WAL; PRAGMA user_version = 4; CREATE TABLE person (name TEXT); INSERT INTO person VALUES ('Sara')"); err != nil {
		t.Fatal(err)
	}
	db.Close()

	s, aside, err := Open(dir)
	if err != nil || aside == "" {
		t.Fatal(aside, err)
	}
	if ps, err := s.Projects(); err != nil || len(ps) != 0 {
		t.Error(ps, err)
	}
	if p, err := s.Owner("Me"); err != nil || p.Name != "Me" {
		t.Error(p, err)
	}
	s.Close()

	// The second time, what is there is ours and stays.
	s, again, err := Open(dir)
	if err != nil || again != "" {
		t.Fatal(again, err)
	}
	defer s.Close()
	if p, err := s.Owner("Other"); err != nil || p.Name != "Me" {
		t.Error(p, err)
	}

	old, err := sql.Open("sqlite", aside)
	if err != nil {
		t.Fatal(err)
	}
	defer old.Close()
	var name string
	if err := old.QueryRow("SELECT name FROM person").Scan(&name); err != nil || name != "Sara" {
		t.Error(name, err)
	}
}
