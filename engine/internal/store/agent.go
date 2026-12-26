package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// Agent is a program that was given its own access. Its key is not kept here.
type Agent struct {
	ID, Name, Program string
	Places            []string // all it sees, or empty for everything
	AddedBy           string
	AddedAt, SeenAt   time.Time
}

// Request is what an agent asked a person.
type Request struct {
	ID, Agent, Person   string
	Text, Answer        string
	About               []string
	AskedAt, AnsweredAt time.Time
}

func when(ms int64) time.Time {
	if ms == 0 {
		return time.Time{}
	}
	return time.UnixMilli(ms).UTC()
}

func list(v []string) string {
	b, _ := json.Marshal(append([]string{}, v...))
	return string(b)
}

// Agents lists those that still have an access.
func (s *Store) Agents() ([]Agent, error) {
	rows, err := s.db.Query("SELECT id, name, program, places, added_by, added_at, seen_at FROM agent WHERE removed_at = 0 ORDER BY added_at, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Agent
	for rows.Next() {
		var a Agent
		var places string
		var added, seen int64
		if err := rows.Scan(&a.ID, &a.Name, &a.Program, &places, &a.AddedBy, &added, &seen); err != nil {
			return nil, err
		}
		// An unreadable limit must never become no limit.
		if err := json.Unmarshal([]byte(places), &a.Places); err != nil {
			return nil, err
		}
		a.AddedAt, a.SeenAt = when(added), when(seen)
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) AddAgent(a Agent) error {
	_, err := s.db.Exec("INSERT INTO agent (id, name, program, places, added_by, added_at) VALUES (?,?,?,?,?,?)",
		a.ID, a.Name, a.Program, list(a.Places), a.AddedBy, a.AddedAt.UnixMilli())
	return err
}

func (s *Store) ChangeAgent(a Agent) error {
	_, err := s.db.Exec("UPDATE agent SET name = ?, places = ? WHERE id = ? AND removed_at = 0", a.Name, list(a.Places), a.ID)
	return err
}

func (s *Store) SeenAgent(id string) error {
	_, err := s.db.Exec("UPDATE agent SET seen_at = ? WHERE id = ?", time.Now().UnixMilli(), id)
	return err
}

// RemoveAgent keeps the name, for the events and requests that mention it.
func (s *Store) RemoveAgent(id string) error {
	_, err := s.db.Exec("UPDATE agent SET removed_at = ? WHERE id = ?", time.Now().UnixMilli(), id)
	return err
}

func (s *Store) AgentName(id string) string {
	var name string
	_ = s.db.QueryRow("SELECT name FROM agent WHERE id = ?", id).Scan(&name)
	return name
}

const requestColumns = "id, agent, person_id, text, about, asked_at, answer, answered_at"

func scanRequest(row interface{ Scan(...any) error }) (Request, error) {
	var r Request
	var about string
	var asked, answered int64
	err := row.Scan(&r.ID, &r.Agent, &r.Person, &r.Text, &about, &asked, &r.Answer, &answered)
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrNotFound
	}
	if err == nil {
		err = json.Unmarshal([]byte(about), &r.About)
	}
	r.AskedAt, r.AnsweredAt = when(asked), when(answered)
	return r, err
}

// Requests lists the newest first: those that wait, then the last answered.
func (s *Store) Requests() ([]Request, error) {
	rows, err := s.db.Query("SELECT " + requestColumns + " FROM request ORDER BY answered_at > 0, asked_at DESC, id LIMIT 500")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Request
	for rows.Next() {
		r, err := scanRequest(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) Request(id string) (Request, error) {
	return scanRequest(s.db.QueryRow("SELECT "+requestColumns+" FROM request WHERE id = ?", id))
}

func (s *Store) AddRequest(r Request) error {
	_, err := s.db.Exec("INSERT INTO request (id, agent, person_id, text, about, asked_at) VALUES (?,?,?,?,?,?)",
		r.ID, r.Agent, r.Person, r.Text, list(r.About), r.AskedAt.UnixMilli())
	return err
}

func (s *Store) AnswerRequest(id, person, answer string) error {
	_, err := s.db.Exec("UPDATE request SET answer = ?, answered_by = ?, answered_at = ? WHERE id = ?", answer, person, time.Now().UnixMilli(), id)
	return err
}
