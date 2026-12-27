package store

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
)

// Data of Milestone 1 must survive, with a copy of what it was.
func TestDataOfTheFirstVersionIsKept(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "infrarium.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(migrations[0] + `
		PRAGMA user_version = 1;
		INSERT INTO person VALUES ('owner', 'Sara', 'owner');
		INSERT INTO project (id, name, environment, path, directory, var_file, tool, trusted_by, trusted_at, trusted_code, aws_profile, imported_at)
		  VALUES ('prj_1', 'shop', 'production', '/shop', '.', '', 'opentofu', 'owner', 5, 'code', 'shop-readonly', 4),
		         ('prj_2', 'tool', 'default', '/tool', '.', '', 'opentofu', NULL, NULL, '', '', 3);
		INSERT INTO scene VALUES ('prj_1', '{"resources":7,"things":[],"links":[],"notes":[],"readAt":"2026-12-26T10:00:00Z"}');`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	for range 2 { // the second time, there is nothing left to do
		s, err := Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		ps, err := s.Projects()
		if err != nil || len(ps) != 2 {
			t.Fatal(ps, err)
		}
		if p := ps[0]; p.TrustedBy != "owner" || p.TrustedCode != "code" || len(p.Connections) != 1 || p.Connections[0] != (Connection{"aws", "shop-readonly"}) {
			t.Errorf("%+v", p)
		}
		if len(ps[1].Connections) != 0 {
			t.Errorf("%+v", ps[1])
		}
		if g, err := s.Graph("prj_1"); err != nil || g.Resources != 7 {
			t.Error(g, err)
		}
		s.Close()
	}

	old, err := sql.Open("sqlite", path+".version-1")
	if err != nil {
		t.Fatal(err)
	}
	defer old.Close()
	var profile string
	if err := old.QueryRow("SELECT aws_profile FROM project WHERE id = 'prj_1'").Scan(&profile); err != nil || profile != "shop-readonly" {
		t.Error(profile, err)
	}
	if info, err := os.Stat(path + ".version-1"); err != nil || (os.PathSeparator == '/' && info.Mode().Perm() != 0o600) {
		t.Error(info, err)
	}
}

// The limits that Infrarium set by itself go away. One that a person chose stays.
func TestOnlyTheLimitsOfAPersonStay(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "infrarium.db"))
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range migrations[:4] {
		if _, err := db.Exec(m); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(`PRAGMA user_version = 4;
		INSERT INTO person VALUES ('owner', 'Sara', 'owner');
		INSERT INTO agent (id, name, program, places, added_by, added_at, ai) VALUES
		  ('agt_1', 'a', '', '[]', 'owner', 1, '{"model":"m-1","monthlyTokens":200000}'),
		  ('agt_2', 'b', '', '[]', 'owner', 2, '{"model":"m-1","monthlyTokens":5000}'),
		  ('agt_3', 'c', 'codex', '[]', 'owner', 3, '');`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	list, err := s.Agents()
	if err != nil || len(list) != 3 || list[0].AI.MonthlyTokens != 0 || list[0].AI.Model != "m-1" || list[1].AI.MonthlyTokens != 5000 || list[2].AI != nil {
		t.Error(list, err)
	}
}
