package store

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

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
// again since is never overwritten.
func (s *Store) Undo(seq int64, e Edit) error {
	if e.Removed != nil {
		// Trust is not given back: a person gives it again.
		p := *e.Removed
		p.TrustedBy, p.TrustedCode, p.Connections = "", "", nil
		if _, created, err := s.AddProject(p); err != nil {
			return err
		} else if !created {
			return ErrChangedSince
		}
		if e.Graph != nil {
			if err := s.SaveGraph(p.ID, *e.Graph); err != nil {
				return err
			}
		}
		if err := s.MoveProject(p.ID, p.Place); err != nil {
			return err
		}
	}
	if e.Imported != "" {
		if _, err := s.Project(e.Imported); err != nil {
			return ErrChangedSince
		}
		if err := s.RemoveProject(e.Imported); err != nil {
			return err
		}
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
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
		r, err := tx.Exec("UPDATE project SET place = ? WHERE id = ? AND place = ?", old, id, e.Now[id])
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n == 0 {
			return ErrChangedSince
		}
	}
	// Nothing may be left inside, or linked to, something that is not there any more.
	var lost int
	if err := tx.QueryRow(`WITH named (id) AS (SELECT parent FROM item UNION SELECT from_id FROM item UNION SELECT to_id FROM item UNION SELECT place FROM project)
		SELECT count(*) FROM named WHERE (id LIKE 'plc\_%' ESCAPE '\' OR id LIKE 'thg\_%' ESCAPE '\') AND id NOT IN (SELECT id FROM item)`).Scan(&lost); err != nil {
		return err
	}
	if lost > 0 {
		return ErrChangedSince
	}
	if _, err := tx.Exec("UPDATE event SET undone = 1 WHERE seq = ?", seq); err != nil {
		return err
	}
	return tx.Commit()
}
