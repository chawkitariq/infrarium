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
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

var ErrNotFound = errors.New("not found")

type Project struct {
	ID, Name, Environment, Path, Directory, VarFile, Tool string
	TrustedBy, TrustedCode                                string
	Connections                                           []Connection // chosen by a human when trusting
	Place                                                 string       // where a person put it, or ""
	Problem                                               string       // why the last reading failed, or ""
	TrustedAt, ImportedAt                                 time.Time
}

// Connection is a sign-in the user already has with a provider. Only its name
// is kept.
type Connection struct {
	Provider string `json:"provider"`
	Name     string `json:"name"`
}

// Item is a place, a thing or a link declared by hand. ConfirmedBy is empty
// while it is only the suggestion of an agent.
type Item struct {
	ID, Sort             string // Sort is "place", "thing" or "link"
	Parent               string // of a place or a thing
	Kind, Name           string
	Provider             string
	From, To             string // of a link
	ConfirmedBy, AddedBy string
	Host                 string       // an alias in the SSH configuration
	Facts                []model.Fact // what the server answered
	Known                []Known      // what a person or an agent wrote about it
	AskedAt              time.Time
	Problem              string // why it did not answer the last time
}

// Known is something written about an item, such as its size.
type Known struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type Event struct {
	Seq       int64
	Time      time.Time
	ProjectID string
	Type      string
	Actor     string // human, agent or engine
	Person    string
	Agent     string // which one, when it has its own access
	// What it was done to, with its name at that time: it may be gone since.
	Target, Name string
	// Read only, for those who show it.
	PersonName, AgentName string
	Undoable, Undone      bool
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
`, `
ALTER TABLE project ADD COLUMN connections TEXT NOT NULL DEFAULT '[]';
UPDATE project SET connections = json_array(json_object('provider', 'aws', 'name', aws_profile)) WHERE aws_profile <> '';
ALTER TABLE project DROP COLUMN aws_profile;
ALTER TABLE project ADD COLUMN place TEXT NOT NULL DEFAULT '';
ALTER TABLE project ADD COLUMN problem TEXT NOT NULL DEFAULT '';
CREATE TABLE item (
  id TEXT PRIMARY KEY, sort TEXT NOT NULL, parent TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, provider TEXT NOT NULL,
  from_id TEXT NOT NULL, to_id TEXT NOT NULL, host TEXT NOT NULL DEFAULT '',
  facts TEXT NOT NULL DEFAULT '[]', asked_at INTEGER NOT NULL DEFAULT 0, problem TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL REFERENCES person(id), confirmed_by TEXT REFERENCES person(id), added_at INTEGER NOT NULL);
CREATE TABLE agent (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, program TEXT NOT NULL, places TEXT NOT NULL,
  added_by TEXT NOT NULL REFERENCES person(id), added_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL DEFAULT 0, removed_at INTEGER NOT NULL DEFAULT 0,
  ai TEXT NOT NULL DEFAULT '', month TEXT NOT NULL DEFAULT '', used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE request (
  id TEXT PRIMARY KEY, agent TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES person(id), text TEXT NOT NULL, about TEXT NOT NULL,
  asked_at INTEGER NOT NULL, answer TEXT NOT NULL DEFAULT '', answered_by TEXT REFERENCES person(id), answered_at INTEGER NOT NULL DEFAULT 0);
ALTER TABLE event ADD COLUMN agent TEXT NOT NULL DEFAULT '';
`, `
ALTER TABLE event ADD COLUMN target TEXT NOT NULL DEFAULT '';
ALTER TABLE event ADD COLUMN name TEXT NOT NULL DEFAULT '';
UPDATE event SET target = coalesce(project_id, ''), name = coalesce((SELECT name || ' / ' || environment FROM project WHERE id = project_id), '');
CREATE INDEX event_target ON event (target, seq);
`, `
ALTER TABLE agent ADD COLUMN key_hash TEXT NOT NULL DEFAULT '';
CREATE TABLE setting (name TEXT PRIMARY KEY, value TEXT NOT NULL);
ALTER TABLE item ADD COLUMN known TEXT NOT NULL DEFAULT '[]';
ALTER TABLE event ADD COLUMN edit TEXT NOT NULL DEFAULT '';
ALTER TABLE event ADD COLUMN undone INTEGER NOT NULL DEFAULT 0;
`, `
-- These two were set by Infrarium, not by a person. There is no limit unless a person asks for one.
UPDATE agent SET ai = json_remove(ai, '$.monthlyTokens') WHERE ai <> '' AND json_extract(ai, '$.monthlyTokens') IN (200000, 1000000);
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
	if err := s.migrate(path); err != nil {
		db.Close()
		return nil, err
	}
	_ = os.Chmod(path, 0o600)
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate(path string) error {
	var v int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
	}
	if v > len(migrations) {
		return errors.New("this data was written by a newer version of Infrarium")
	}
	if v > 0 && v < len(migrations) {
		// Kept, so that a mistake here never costs the user their data.
		backup := fmt.Sprintf("%s.version-%d", path, v)
		if _, err := os.Stat(backup); errors.Is(err, os.ErrNotExist) {
			// Under another name until it is whole, so that a crash never leaves half a copy to trust.
			part := backup + ".part"
			_ = os.Remove(part)
			_, err := s.db.Exec("VACUUM INTO ?", part)
			if err == nil {
				_ = os.Chmod(part, 0o600)
				err = os.Rename(part, backup)
			}
			if err != nil {
				return fmt.Errorf("the data could not be copied before updating it: %w", err)
			}
		}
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

const projectColumns = "id, name, environment, path, directory, var_file, tool, coalesce(trusted_by, ''), coalesce(trusted_at, 0), trusted_code, connections, place, problem, imported_at"

func scanProject(row interface{ Scan(...any) error }) (Project, error) {
	var p Project
	var trusted, imported int64
	var connections string
	err := row.Scan(&p.ID, &p.Name, &p.Environment, &p.Path, &p.Directory, &p.VarFile, &p.Tool, &p.TrustedBy, &trusted, &p.TrustedCode, &connections, &p.Place, &p.Problem, &imported)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	if err == nil {
		err = json.Unmarshal([]byte(connections), &p.Connections)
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

// Trust allows exactly this code to run, with these connections.
func (s *Store) Trust(id, person, code string, with []Connection) error {
	b, err := json.Marshal(append([]Connection{}, with...))
	if err != nil {
		return err
	}
	_, err = s.db.Exec("UPDATE project SET trusted_by = ?, trusted_at = ?, trusted_code = ?, connections = ? WHERE id = ?",
		person, time.Now().UnixMilli(), code, string(b), id)
	return err
}

func (s *Store) SetProblem(id, problem string) error {
	_, err := s.db.Exec("UPDATE project SET problem = ? WHERE id = ?", problem, id)
	return err
}

func (s *Store) MoveProject(id, place string) error {
	_, err := s.db.Exec("UPDATE project SET place = ? WHERE id = ?", place, id)
	return err
}

// RemoveProject forgets a project. Nothing is touched outside the database, and
// the events that name it stay.
func (s *Store) RemoveProject(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{"DELETE FROM scene WHERE project_id = ?", "DELETE FROM project WHERE id = ?"} {
		if _, err := tx.Exec(q, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

const itemColumns = "id, sort, parent, kind, name, provider, from_id, to_id, added_by, coalesce(confirmed_by, ''), host, facts, asked_at, problem, known"

func scanItem(row interface{ Scan(...any) error }) (Item, error) {
	var i Item
	var facts, known string
	var asked int64
	err := row.Scan(&i.ID, &i.Sort, &i.Parent, &i.Kind, &i.Name, &i.Provider, &i.From, &i.To, &i.AddedBy, &i.ConfirmedBy, &i.Host, &facts, &asked, &i.Problem, &known)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	if err == nil {
		err = errors.Join(json.Unmarshal([]byte(facts), &i.Facts), json.Unmarshal([]byte(known), &i.Known))
	}
	if asked > 0 {
		i.AskedAt = time.UnixMilli(asked)
	}
	return i, err
}

// Answered keeps what a server said about itself. A failure keeps the older answer.
func (s *Store) Answered(id string, facts []model.Fact, problem string) error {
	if problem != "" {
		_, err := s.db.Exec("UPDATE item SET problem = ? WHERE id = ?", problem, id)
		return err
	}
	b, err := json.Marshal(facts)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("UPDATE item SET facts = ?, asked_at = ?, problem = '' WHERE id = ?", string(b), time.Now().UnixMilli(), id)
	return err
}

func (s *Store) Items() ([]Item, error) {
	rows, err := s.db.Query("SELECT " + itemColumns + " FROM item ORDER BY added_at, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Item
	for rows.Next() {
		i, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, i)
	}
	return out, rows.Err()
}

func (s *Store) Item(id string) (Item, error) {
	return scanItem(s.db.QueryRow("SELECT "+itemColumns+" FROM item WHERE id = ?", id))
}

func (s *Store) AddItem(i Item) error {
	_, err := s.db.Exec("INSERT INTO item (id, sort, parent, kind, name, provider, from_id, to_id, added_by, confirmed_by, added_at, host, known) VALUES (?,?,?,?,?,?,?,?,?,nullif(?,''),?,?,?)",
		i.ID, i.Sort, i.Parent, i.Kind, i.Name, i.Provider, i.From, i.To, i.AddedBy, i.ConfirmedBy, time.Now().UnixMilli(), i.Host, knownText(i.Known))
	return err
}

func (s *Store) ConfirmItem(id, person string) error {
	_, err := s.db.Exec("UPDATE item SET confirmed_by = ? WHERE id = ? AND confirmed_by IS NULL", person, id)
	return err
}

func (s *Store) ChangeItem(i Item) error {
	_, err := s.db.Exec("UPDATE item SET name = ?, parent = ?, kind = ?, provider = ?, known = ? WHERE id = ?", i.Name, i.Parent, i.Kind, i.Provider, knownText(i.Known), i.ID)
	return err
}

// RemoveItem forgets one item. What it held moves up to where it was.
func (s *Store) RemoveItem(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{
		"UPDATE project SET place = (SELECT parent FROM item WHERE id = ?1) WHERE place = ?1",
		"UPDATE item SET parent = (SELECT parent FROM item WHERE id = ?1) WHERE parent = ?1",
		"DELETE FROM item WHERE id = ?1 OR from_id = ?1 OR to_id = ?1",
	} {
		if _, err := tx.Exec(q, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Renamed updates what items refer to, after places read from code changed
// their identifier because they moved.
// An agent only follows to a place that is new: one that already existed may
// hold more than the agent was given.
func (s *Store) Renamed(ids map[string]string, existed map[string]bool) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for old, now := range ids {
		if !existed[now] {
			if _, err := tx.Exec(`UPDATE agent SET places = replace(places, json_quote(?), json_quote(?))`, old, now); err != nil {
				return err
			}
		}
		for _, column := range []string{"parent", "from_id", "to_id"} {
			if _, err := tx.Exec("UPDATE item SET "+column+" = ? WHERE "+column+" = ?", now, old); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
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
func (s *Store) Record(e Event) error { return s.RecordEdit(e, nil) }

// RecordEdit also keeps what is needed to undo it.
func (s *Store) RecordEdit(e Event, edit *Edit) error {
	if e.Person == "" || e.Actor == "" {
		return errors.New("an event must name who acted")
	}
	_, err := s.db.Exec("INSERT INTO event (time, project_id, type, actor, person_id, agent, target, name, edit) VALUES (?, nullif(?, ''), ?, ?, ?, ?, ?, ?, ?)",
		time.Now().UnixMilli(), e.ProjectID, e.Type, e.Actor, e.Person, e.Agent, e.Target, e.Name, edit.text())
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

// Events lists what happened after one event, the oldest first.
func (s *Store) Events(ctx context.Context, after int64) ([]Event, error) {
	return s.events(ctx, "WHERE e.seq > ? ORDER BY e.seq LIMIT 500", after)
}

// Activity lists what happened, the newest first, before one event if it is
// not 0, and to one of these targets if there are any.
func (s *Store) Activity(ctx context.Context, before int64, limit int, targets ...string) ([]Event, error) {
	// A step that an agent said is not something done.
	where, args := "WHERE e.type <> 'work.said' AND (? = 0 OR e.seq < ?)", []any{before, before}
	if len(targets) > 0 {
		where += " AND e.target IN (?" + strings.Repeat(", ?", len(targets)-1) + ")"
		for _, t := range targets {
			args = append(args, t)
		}
	}
	return s.events(ctx, where+" ORDER BY e.seq DESC LIMIT ?", append(args, limit)...)
}

// An agent that was removed keeps the name it had when that was written down.
func (s *Store) events(ctx context.Context, rest string, args ...any) ([]Event, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT e.seq, e.time, coalesce(e.project_id, ''), e.type, e.actor, e.person_id, e.agent, e.target, e.name,
		coalesce((SELECT name FROM person WHERE id = e.person_id), ''),
		CASE WHEN e.agent = '' THEN '' ELSE coalesce((SELECT name FROM agent WHERE id = e.agent),
			(SELECT x.name FROM event x WHERE x.target = e.agent AND x.name <> '' ORDER BY x.seq DESC LIMIT 1), '') END, e.edit <> '', e.undone
		FROM event e `+rest, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Event
	for rows.Next() {
		var e Event
		var t int64
		if err := rows.Scan(&e.Seq, &t, &e.ProjectID, &e.Type, &e.Actor, &e.Person, &e.Agent, &e.Target, &e.Name, &e.PersonName, &e.AgentName, &e.Undoable, &e.Undone); err != nil {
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
