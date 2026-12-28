package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/change"
)

// Change is a proposal. It waits until a human decides, and is kept after.
type Change struct {
	ID, Title, Why string
	Person, Agent  string // who proposed it
	At             time.Time
	State          string // ready, refused, withdrawn or replaced
	Operations     []change.Operation
}

const changeColumns = "id, title, why, person_id, agent, proposed_at, state, operations"

func scanChange(row interface{ Scan(...any) error }) (Change, error) {
	var c Change
	var at int64
	var ops string
	err := row.Scan(&c.ID, &c.Title, &c.Why, &c.Person, &c.Agent, &at, &c.State, &ops)
	if errors.Is(err, sql.ErrNoRows) {
		return c, ErrNotFound
	}
	if err != nil {
		return c, err
	}
	c.At = when(at)
	return c, json.Unmarshal([]byte(ops), &c.Operations)
}

// Waiting lists the proposals nobody decided on yet, the newest first.
func (s *Store) Waiting() ([]Change, error) {
	rows, err := s.db.Query("SELECT " + changeColumns + " FROM change WHERE state = 'ready' ORDER BY proposed_at DESC, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Change
	for rows.Next() {
		c, err := scanChange(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) Change(id string) (Change, error) {
	return scanChange(s.db.QueryRow("SELECT "+changeColumns+" FROM change WHERE id = ?", id))
}

func (s *Store) AddChange(c Change) error {
	b, err := json.Marshal(c.Operations)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("INSERT INTO change ("+changeColumns+") VALUES (?,?,?,?,?,?,?,?)", c.ID, c.Title, c.Why, c.Person, c.Agent, c.At.UnixMilli(), c.State, string(b))
	return err
}

// CloseChange answers false when it was already closed.
func (s *Store) CloseChange(id, state string) (bool, error) {
	r, err := s.db.Exec("UPDATE change SET state = ? WHERE id = ? AND state = 'ready'", state, id)
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	return n == 1, err
}

// Price is what a human says a thing costs each month.
type Price struct {
	Monthly  float64
	Currency string
	Person   string
	At       time.Time
}

func (s *Store) Prices() (map[string]Price, error) {
	rows, err := s.db.Query("SELECT thing, monthly, currency, person_id, set_at FROM price")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]Price{}
	for rows.Next() {
		var thing string
		var p Price
		var at int64
		if err := rows.Scan(&thing, &p.Monthly, &p.Currency, &p.Person, &at); err != nil {
			return nil, err
		}
		p.At = when(at)
		out[thing] = p
	}
	return out, rows.Err()
}

func (s *Store) SetPrice(thing string, p Price) error {
	_, err := s.db.Exec("INSERT OR REPLACE INTO price (thing, monthly, currency, person_id, set_at) VALUES (?,?,?,?,?)", thing, p.Monthly, p.Currency, p.Person, p.At.UnixMilli())
	return err
}

func (s *Store) RemovePrice(thing string) error {
	_, err := s.db.Exec("DELETE FROM price WHERE thing = ?", thing)
	return err
}
