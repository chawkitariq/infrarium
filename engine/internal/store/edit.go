package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Edit is what one change of the described world did, so that it can be undone.
type Edit struct {
	Items []ItemEdit        `json:"items,omitempty"`
	Moved map[string]string `json:"moved,omitempty"` // where each project that moved was
	Now   map[string]string `json:"now,omitempty"`   // and where it went
	// Imported is a project that was added, and Removed one that was forgotten.
	Imported string       `json:"imported,omitempty"`
	Removed  *Project     `json:"removed,omitempty"`
	Graph    *model.Graph `json:"graph,omitempty"`
}

// ItemEdit is one item before and after. Before is nil when it was added, and
// After when it was removed.
type ItemEdit struct {
	Before *Item `json:"before,omitempty"`
	After  *Item `json:"after,omitempty"`
}

var (
	ErrChangedSince = errors.New("something changed since")
	ErrCannotUndo   = errors.New("this cannot be undone")
)

func (e *Edit) text() string {
	if e == nil || len(e.Items)+len(e.Moved) == 0 && e.Imported == "" && e.Removed == nil {
		return ""
	}
	b, _ := json.Marshal(e)
	return string(b)
}

func knownText(k []Known) string {
	b, _ := json.Marshal(append([]Known{}, k...))
	return string(b)
}

// same ignores what a server answered: that is not a change of the description.
func same(a, b Item) bool {
	return a.ID == b.ID && a.Sort == b.Sort && a.Parent == b.Parent && a.Kind == b.Kind && a.Name == b.Name && a.Provider == b.Provider &&
		a.From == b.From && a.To == b.To && a.ConfirmedBy == b.ConfirmedBy && a.Host == b.Host && slices.Equal(a.Known, b.Known)
}

// Snapshot is what a person or an agent described, at one time.
type Snapshot struct {
	Items  []Item
	Places map[string]string // of each project
}

func (s *Store) Snapshot() (Snapshot, error) {
	items, err := s.Items()
	if err != nil {
		return Snapshot{}, err
	}
	projects, err := s.Projects()
	out := Snapshot{Items: items, Places: map[string]string{}}
	for _, p := range projects {
		out.Places[p.ID] = p.Place
	}
	return out, err
}

// Since says what changed between two snapshots.
func (now Snapshot) Since(before Snapshot) Edit {
	e := Edit{Moved: map[string]string{}, Now: map[string]string{}}
	was := map[string]Item{}
	for _, i := range before.Items {
		was[i.ID] = i
	}
	for _, i := range now.Items {
		old, there := was[i.ID]
		delete(was, i.ID)
		if !there {
			e.Items = append(e.Items, ItemEdit{After: &i})
		} else if !same(old, i) {
			e.Items = append(e.Items, ItemEdit{Before: &old, After: &i})
		}
	}
	for _, i := range before.Items { // in their order
		if _, gone := was[i.ID]; gone {
			e.Items = append(e.Items, ItemEdit{Before: &i})
		}
	}
	for id, place := range now.Places {
		if old, there := before.Places[id]; there && old != place {
			e.Moved[id], e.Now[id] = old, place
		}
	}
	return e
}

// EditOf returns an event and what it changed.
func (s *Store) EditOf(ctx context.Context, seq int64) (Event, Edit, error) {
	list, err := s.events(ctx, "WHERE e.seq = ?", seq)
	if err != nil {
		return Event{}, Edit{}, err
	}
	if len(list) == 0 {
		return Event{}, Edit{}, ErrNotFound
	}
	if !list[0].Undoable {
		return list[0], Edit{}, ErrCannotUndo
	}
	var text string
	var e Edit
	if err := s.db.QueryRow("SELECT edit FROM event WHERE seq = ?", seq).Scan(&text); err != nil {
		return list[0], e, err
	}
	return list[0], e, json.Unmarshal([]byte(text), &e)
}

// Undo puts back what an event changed, all of it or nothing. What was changed
// again since is never overwritten. exists says what is in the world now, also
// what comes from code.
func (s *Store) Undo(seq int64, e Edit, exists func(id string) bool) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	one := func(q string, args ...any) error {
		r, err := tx.Exec(q, args...)
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n != 1 {
			return ErrChangedSince
		}
		return nil
	}
	if p := e.Removed; p != nil {
		// Trust is not given back: a person gives it again.
		if err := one(`INSERT INTO project (id, name, environment, path, directory, var_file, tool, imported_at, place)
			VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`, p.ID, p.Name, p.Environment, p.Path, p.Directory, p.VarFile, p.Tool, time.Now().UnixMilli(), p.Place); err != nil {
			return err
		}
		if e.Graph != nil {
			b, err := json.Marshal(e.Graph)
			if err != nil {
				return err
			}
			if _, err := tx.Exec("INSERT INTO scene VALUES (?, ?) ON CONFLICT (project_id) DO UPDATE SET graph = excluded.graph", p.ID, string(b)); err != nil {
				return err
			}
		}
	}
	if e.Imported != "" {
		if _, err := tx.Exec("DELETE FROM scene WHERE project_id = ?", e.Imported); err != nil {
			return err
		}
		if err := one("DELETE FROM project WHERE id = ?", e.Imported); err != nil {
			return err
		}
	}
	for _, x := range e.Items {
		id := ""
		if x.After != nil {
			id = x.After.ID
		} else {
			id = x.Before.ID
		}
		now, err := scanItem(tx.QueryRow("SELECT "+itemColumns+" FROM item WHERE id = ?", id))
		if err != nil && !errors.Is(err, ErrNotFound) {
			return err
		}
		there := err == nil
		if there != (x.After != nil) || there && !same(now, *x.After) {
			return ErrChangedSince
		}
		if x.Before == nil {
			_, err = tx.Exec("DELETE FROM item WHERE id = ?", id)
		} else {
			b, facts := *x.Before, []byte("[]")
			if len(b.Facts) > 0 {
				facts, _ = json.Marshal(b.Facts)
			}
			asked := int64(0)
			if !b.AskedAt.IsZero() {
				asked = b.AskedAt.UnixMilli()
			}
			if there { // what it answered since stays
				_, err = tx.Exec("UPDATE item SET parent = ?, kind = ?, name = ?, provider = ?, from_id = ?, to_id = ?, confirmed_by = nullif(?, ''), host = ?, known = ? WHERE id = ?",
					b.Parent, b.Kind, b.Name, b.Provider, b.From, b.To, b.ConfirmedBy, b.Host, knownText(b.Known), id)
			} else {
				_, err = tx.Exec(`INSERT INTO item (id, sort, parent, kind, name, provider, from_id, to_id, added_by, confirmed_by, added_at, host, known, facts, asked_at, problem)
					VALUES (?,?,?,?,?,?,?,?,?,nullif(?,''),unixepoch() * 1000,?,?,?,?,?)`,
					id, b.Sort, b.Parent, b.Kind, b.Name, b.Provider, b.From, b.To, b.AddedBy, b.ConfirmedBy, b.Host, knownText(b.Known), string(facts), asked, b.Problem)
			}
		}
		if err != nil {
			return err
		}
	}
	for id, old := range e.Moved {
		if err := one("UPDATE project SET place = ? WHERE id = ? AND place = ?", old, id, e.Now[id]); err != nil {
			return err
		}
	}
	if err := fits(tx, e, exists); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE event SET undone = 1 WHERE seq = ?", seq); err != nil {
		return err
	}
	return tx.Commit()
}

// fits refuses what would leave something inside, or linked to, what is not
// there any more, or a place inside itself. It only looks at what e touched.
func fits(tx *sql.Tx, e Edit, exists func(string) bool) error {
	parent := func(id string) (string, bool, error) {
		var up string
		err := tx.QueryRow("SELECT parent FROM item WHERE id = ?", id).Scan(&up)
		if errors.Is(err, sql.ErrNoRows) {
			return "", false, nil
		}
		return up, err == nil, err
	}
	gone := map[string]bool{}
	for _, x := range e.Items {
		if x.Before == nil {
			gone[x.After.ID] = true
			var n int
			if err := tx.QueryRow("SELECT (SELECT count(*) FROM item WHERE parent = ?1 OR from_id = ?1 OR to_id = ?1) + (SELECT count(*) FROM project WHERE place = ?1)", x.After.ID).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				return ErrChangedSince
			}
		}
	}
	there := func(id string) error {
		if id == "" {
			return nil
		}
		_, ok, err := parent(id)
		if err != nil || ok {
			return err
		}
		// What comes from the code of a project that is put back is not in the world yet.
		if gone[id] || !exists(id) && e.Removed == nil {
			return ErrChangedSince
		}
		return nil
	}
	for _, x := range e.Items {
		if x.Before == nil {
			continue
		}
		for _, id := range []string{x.Before.Parent, x.Before.From, x.Before.To} {
			if err := there(id); err != nil {
				return err
			}
		}
		up := x.Before.Parent
		for n := 0; up != ""; n++ {
			if up == x.Before.ID || n > 10_000 {
				return ErrChangedSince
			}
			next, _, err := parent(up)
			if err != nil {
				return err
			}
			up = next
		}
	}
	places := []string{}
	for _, old := range e.Moved {
		places = append(places, old)
	}
	if e.Removed != nil {
		places = append(places, e.Removed.Place)
	}
	for _, id := range places { // a project is only filed in what was described
		if id == "" {
			continue
		}
		if _, ok, err := parent(id); err != nil || !ok {
			if err == nil {
				err = ErrChangedSince
			}
			return err
		}
	}
	return nil
}
