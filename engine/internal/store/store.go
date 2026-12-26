// Package store keeps the engine's own records in SQLite. It never receives a
// credential: callers pass names and references only.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"time"

	_ "modernc.org/sqlite"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

var ErrNotFound = errors.New("not found")

type Project struct {
	ID, Name, Environment, Path, Directory, VarFile, Tool string
	TrustedBy, TrustedCode, AWSProfile                    string
	TrustedAt, ImportedAt                                 time.Time
}

type Event struct {
	Seq       int64
	Time      time.Time
	ProjectID string
	Type      string
	Actor     string // human, agent or engine
	Person    string
}

type Person struct {
	ID, Name, Role string
}

type Store struct {
	db   *sql.DB
	mu   sync.Mutex
	subs map[chan struct{}]bool
}

// Migrations only go forward. Never edit one that was released.
var migrations = []string{`
CREATE TABLE person (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL);
CREATE TABLE project (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, environment TEXT NOT NULL, path TEXT NOT NULL,
  directory TEXT NOT NULL, var_file TEXT NOT NULL, tool TEXT NOT NULL,
  trusted_by TEXT REFERENCES person(id), trusted_at INTEGER,
  trusted_code TEXT NOT NULL DEFAULT '', aws_profile TEXT NOT NULL DEFAULT '', imported_at INTEGER NOT NULL,
  UNIQUE (path, directory, var_file));
CREATE TABLE scene (project_id TEXT PRIMARY KEY REFERENCES project(id), graph TEXT NOT NULL);
CREATE TABLE event (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL, project_id TEXT,
  type TEXT NOT NULL, actor TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES person(id));
`}

func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "infrarium.db")
	q := url.Values{"_pragma": {"foreign_keys(1)", "journal_mode(WAL)", "synchronous(FULL)", "busy_timeout(5000)"}}
	db, err := sql.Open("sqlite", (&url.URL{Scheme: "file", OmitHost: true, Path: filepath.ToSlash(path), RawQuery: q.Encode()}).String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{db: db, subs: map[chan struct{}]bool{}}
	if err := s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	_ = os.Chmod(path, 0o600)
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate() error {
	var v int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
	}
	if v > len(migrations) {
		return errors.New("this data was written by a newer version of Infrarium")
	}
	for ; v < len(migrations); v++ {
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		if _, err = tx.Exec(migrations[v]); err == nil {
			_, err = tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", v+1))
		}
		if err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// Owner returns the first person, creating it on first use.
func (s *Store) Owner(name string) (Person, error) {
	if _, err := s.db.Exec("INSERT INTO person SELECT 'owner', ?, 'owner' WHERE NOT EXISTS (SELECT 1 FROM person)", name); err != nil {
		return Person{}, err
	}
	var p Person
	err := s.db.QueryRow("SELECT id, name, role FROM person WHERE id = 'owner'").Scan(&p.ID, &p.Name, &p.Role)
	return p, err
}

const projectColumns = "id, name, environment, path, directory, var_file, tool, coalesce(trusted_by, ''), coalesce(trusted_at, 0), trusted_code, aws_profile, imported_at"

func scanProject(row interface{ Scan(...any) error }) (Project, error) {
	var p Project
	var trusted, imported int64
	err := row.Scan(&p.ID, &p.Name, &p.Environment, &p.Path, &p.Directory, &p.VarFile, &p.Tool, &p.TrustedBy, &trusted, &p.TrustedCode, &p.AWSProfile, &imported)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	p.TrustedAt, p.ImportedAt = time.UnixMilli(trusted).UTC(), time.UnixMilli(imported).UTC()
	return p, err
}

func (s *Store) Projects() ([]Project, error) {
	rows, err := s.db.Query("SELECT " + projectColumns + " FROM project ORDER BY imported_at DESC, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) Project(id string) (Project, error) {
	return scanProject(s.db.QueryRow("SELECT "+projectColumns+" FROM project WHERE id = ?", id))
}

// AddProject is idempotent: the same folder and environment is one project.
func (s *Store) AddProject(p Project) (Project, bool, error) {
	res, err := s.db.Exec(`INSERT INTO project (id, name, environment, path, directory, var_file, tool, imported_at)
		VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (path, directory, var_file) DO NOTHING`,
		p.ID, p.Name, p.Environment, p.Path, p.Directory, p.VarFile, p.Tool, time.Now().UnixMilli())
	if err != nil {
		return p, false, err
	}
	n, _ := res.RowsAffected()
	out, err := scanProject(s.db.QueryRow("SELECT "+projectColumns+" FROM project WHERE path = ? AND directory = ? AND var_file = ?", p.Path, p.Directory, p.VarFile))
	return out, n == 1, err
}

// Trust allows exactly this code to run, with this profile.
func (s *Store) Trust(id, person, code, profile string) error {
	_, err := s.db.Exec("UPDATE project SET trusted_by = ?, trusted_at = ?, trusted_code = ?, aws_profile = ? WHERE id = ?",
		person, time.Now().UnixMilli(), code, profile, id)
	return err
}

func (s *Store) EndTrust(id string) error {
	_, err := s.db.Exec("UPDATE project SET trusted_by = NULL, trusted_at = NULL, trusted_code = '' WHERE id = ?", id)
	return err
}

func (s *Store) SaveGraph(project string, g model.Graph) error {
	b, err := json.Marshal(g)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("INSERT INTO scene VALUES (?, ?) ON CONFLICT (project_id) DO UPDATE SET graph = excluded.graph", project, string(b))
	return err
}

func (s *Store) Graph(project string) (model.Graph, error) {
	var b string
	var g model.Graph
	err := s.db.QueryRow("SELECT graph FROM scene WHERE project_id = ?", project).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return g, ErrNotFound
	}
	if err != nil {
		return g, err
	}
	return g, json.Unmarshal([]byte(b), &g)
}

// Record appends an event. Every event names a person.
func (s *Store) Record(e Event) error {
	if e.Person == "" || e.Actor == "" {
		return errors.New("an event must name who acted")
	}
	_, err := s.db.Exec("INSERT INTO event (time, project_id, type, actor, person_id) VALUES (?, nullif(?, ''), ?, ?, ?)",
		time.Now().UnixMilli(), e.ProjectID, e.Type, e.Actor, e.Person)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.subs {
		select {
		case c <- struct{}{}:
		default:
		}
	}
	return nil
}

func (s *Store) Events(ctx context.Context, after int64) ([]Event, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT seq, time, coalesce(project_id, ''), type, actor, person_id FROM event WHERE seq > ? ORDER BY seq LIMIT 500", after)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Event
	for rows.Next() {
		var e Event
		var t int64
		if err := rows.Scan(&e.Seq, &t, &e.ProjectID, &e.Type, &e.Actor, &e.Person); err != nil {
			return nil, err
		}
		e.Time = time.UnixMilli(t).UTC()
		out = append(out, e)
	}
	return out, rows.Err()
}

// Watch signals when there may be new events.
func (s *Store) Watch() (<-chan struct{}, func()) {
	c := make(chan struct{}, 1)
	s.mu.Lock()
	s.subs[c] = true
	s.mu.Unlock()
	return c, func() { s.mu.Lock(); delete(s.subs, c); s.mu.Unlock() }
}
