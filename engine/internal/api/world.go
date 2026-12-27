package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/ssh"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

// everything reads all sources and puts them together. A source that cannot be
// read never hides the others.
func (s *Server) everything() (world.World, []world.Source, []store.Project, error) {
	projects, err := s.Store.Projects()
	if err != nil {
		return world.World{}, nil, nil, err
	}
	slices.Reverse(projects) // the oldest first, so that adding one moves nothing
	var sources []world.Source
	for i, p := range projects {
		g, err := s.Store.Graph(p.ID)
		if err != nil {
			g = model.Graph{}
			projects[i].Problem = "What was read before is damaged. Read the files again."
		}
		sources = append(sources, world.Source{ID: p.ID, Place: p.Place, Problem: projects[i].Problem, Graph: g})
	}
	items, err := s.Store.Items()
	if err != nil {
		return world.World{}, nil, nil, err
	}
	var places []model.Place
	var rest []world.Item
	for _, i := range items {
		suggested := i.ConfirmedBy == ""
		switch i.Sort {
		case "place":
			places = append(places, model.Place{ID: i.ID, Parent: i.Parent, Kind: i.Kind, Name: i.Name, Provider: i.Provider, Origin: "hand", Suggested: suggested})
		case "thing":
			label := thingWords[i.Kind]
			facts := []model.Fact{}
			for _, k := range i.Known {
				facts = append(facts, model.Fact{Name: k.Name, Value: k.Value, Provenance: model.Declared})
			}
			reach := world.Reach{Host: i.Host, Problem: i.Problem}
			if !i.AskedAt.IsZero() {
				facts, reach.AskedAt = append(facts, i.Facts...), &i.AskedAt
			}
			rest = append(rest, world.Item{Suggested: suggested, Reach: reach, Thing: &model.Thing{ID: i.ID, Parent: i.Parent, Kind: i.Kind, Provider: i.Provider,
				Label: label, Name: i.Name, DataClass: "unknown", Lifecycle: "declared", Prominence: "block", Provenance: model.Declared, Facts: facts}})
		case "link":
			rest = append(rest, world.Item{ID: i.ID, Suggested: suggested, Link: &model.Link{From: i.From, To: i.To, Kind: i.Kind, Label: i.Name, Provenance: model.Declared}})
		}
	}
	return world.Compose(places, rest, sources), sources, projects, nil
}

// visible is what the caller may see: everything, or the places it was given.
func (s *Server) visible(ctx context.Context) (world.World, []world.Source, []store.Project, error) {
	w, sources, projects, err := s.everything()
	if c := who(ctx); err == nil && len(c.Places) > 0 {
		part, there := w.Within(c.Places, sources)
		if !there { // the places are gone: nothing is left to see, rather than everything
			part = world.Compose(nil, nil, nil)
		}
		w = part
	}
	return w, sources, projects, err
}

func (s *Server) world(ctx context.Context, within string) (World, error) {
	w, sources, projects, err := s.visible(ctx)
	if err != nil {
		return World{}, err
	}
	if within != "" {
		part, there := w.Within([]string{within}, sources)
		if !there {
			return World{}, problem{404, "not_found", "That place was not found."}
		}
		w = part
	}
	kept := w.Sources
	w.Sources = nil
	b, err := json.Marshal(w) // same field names on both sides, as in scene
	if err != nil {
		return World{}, err
	}
	var out World
	if err := json.Unmarshal(b, &out); err != nil {
		return World{}, err
	}
	out.Sources = []Project{}
	for _, p := range projects {
		if slices.Contains(kept, p.ID) {
			x := project(p)
			if x.Place != nil && !slices.ContainsFunc(w.Places, func(q world.Place) bool { return q.ID == *x.Place }) {
				x.Place = nil // outside what is shown
			}
			out.Sources = append(out.Sources, x)
		}
	}
	return out, nil
}

func (s *Server) GetWorld(ctx context.Context, r GetWorldRequestObject) (GetWorldResponseObject, error) {
	within := ""
	if r.Params.Within != nil {
		within = *r.Params.Within
	}
	out, err := s.world(ctx, within)
	if err != nil {
		return nil, err
	}
	return GetWorld200JSONResponse(out), nil
}

var (
	placeKinds = []string{"cloud", "account", "region", "site", "host", "network", "group", "service"}
	linkKinds  = []string{"connects", "depends_on", "routes_to", "attached_to", "backs_up", "same_as"}
	thingWords = map[string]string{"compute": "Server", "database": "Database", "storage": "Storage", "network": "Network device",
		"gateway": "Gateway", "balancer": "Load balancer", "policy": "Firewall", "identity": "Identity", "other": "Other"}
)

// Enough for anything declared by hand, and an end to a program that loops.
const maxItems = 2000

func text(v *string) string {
	if v == nil {
		return ""
	}
	return strings.TrimSpace(*v)
}

func checkName(name string) error {
	if name == "" || len(name) > 120 || strings.ContainsFunc(name, unicode.IsControl) {
		return problem{400, "invalid_name", "Give a name of at most 120 characters."}
	}
	return nil
}

// holds says whether x may hold something: a place, or a network.
func holds(w world.World, x string) bool {
	return slices.ContainsFunc(w.Places, func(p world.Place) bool { return p.ID == x }) ||
		slices.ContainsFunc(w.Things, func(t world.Thing) bool { return t.ID == x && t.Prominence == "zone" })
}

func exists(w world.World, x string) bool {
	return slices.ContainsFunc(w.Places, func(p world.Place) bool { return p.ID == x }) ||
		slices.ContainsFunc(w.Things, func(t world.Thing) bool { return t.ID == x && t.Prominence != "detail" })
}

func item(i store.Item) Item {
	out := Item{ID: i.ID, Sort: ItemSort(i.Sort), Name: i.Name, Kind: i.Kind, Suggested: i.ConfirmedBy == ""}
	for _, f := range []struct {
		to   **string
		from string
	}{{&out.Provider, i.Provider}, {&out.Parent, i.Parent}, {&out.From, i.From}, {&out.To, i.To}, {&out.Host, i.Host}} {
		if f.from != "" {
			*f.to = &f.from
		}
	}
	return out
}

func (s *Server) AddItem(ctx context.Context, r AddItemRequestObject) (AddItemResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	s.items.Lock()
	defer s.items.Unlock()
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	b := r.Body
	if len(who(ctx).Places) > 0 && b.Sort != "link" && (text(b.Parent) == "" || text(b.Host) != "") {
		return nil, problem{403, "refused", "This agent is limited to some places. Give the place that holds it, and no SSH name."}
	}
	i := store.Item{Sort: string(b.Sort), Name: text(b.Name), Kind: text(b.Kind), Provider: text(b.Provider), Parent: text(b.Parent)}
	switch i.Sort {
	case "place", "thing":
	case "link":
		i.From, i.To, i.Parent, i.Provider = text(b.From), text(b.To), "", ""
		if i.From == i.To || !exists(w, i.From) || !exists(w, i.To) {
			return nil, problem{400, "unknown_end", "A link needs two different ends that exist."}
		}
	default:
		return nil, problem{400, "invalid", "Choose a place, a thing or a link."}
	}
	if i.Sort != "link" || i.Name != "" {
		if err := checkName(i.Name); err != nil {
			return nil, err
		}
	}
	if err := checkKind(i); err != nil {
		return nil, err
	}
	if i.Known, err = know(i, b.Facts); err != nil {
		return nil, err
	}
	if i.Parent != "" && !holds(w, i.Parent) {
		return nil, problem{400, "unknown_place", "The place that should hold it was not found."}
	}
	if i.Host = text(b.Host); i.Host != "" {
		if i.Sort != "thing" || i.Kind != "compute" {
			return nil, problem{400, "invalid", "Only a server can have a name in the SSH configuration."}
		}
		if !slices.Contains(ssh.Hosts(), i.Host) {
			return nil, problem{400, "unknown_host", "That name was not found in your SSH configuration."}
		}
	}
	known, err := s.Store.Items()
	if err != nil {
		return nil, err
	}
	if len(known) >= maxItems {
		return nil, problem{409, "too_many", "Too many things were declared by hand."}
	}
	c := who(ctx)
	for _, k := range known { // asking twice declares it once
		if k.Sort == i.Sort && k.Parent == i.Parent && k.Kind == i.Kind && k.Name == i.Name && k.Provider == i.Provider && k.From == i.From && k.To == i.To && k.Host == i.Host {
			if k.ConfirmedBy == "" && c.Actor == "human" {
				return s.confirm(ctx, k)
			}
			if len(i.Known) > 0 && !slices.Equal(i.Known, k.Known) {
				return nil, problem{409, "same_name", "Something with this name and kind is already there: " + k.ID + ". Change that one, or give this one another name."}
			}
			return AddItem200JSONResponse(item(k)), nil
		}
	}
	id := make([]byte, 8)
	_, _ = rand.Read(id)
	i.ID, i.AddedBy = map[string]string{"place": "plc_", "thing": "thg_", "link": "lnk_"}[i.Sort]+hex.EncodeToString(id), c.Person
	i.ConfirmedBy = c.Person
	event := "item.added"
	if c.Actor != "human" && b.Suggest != nil && *b.Suggest {
		i.ConfirmedBy, event = "", "item.suggested"
	}
	return AddItem200JSONResponse(item(i)), s.edited(ctx, event, i.ID, called(w, i), store.Edit{}, func() error { return s.Store.AddItem(i) })
}

func (s *Server) confirm(ctx context.Context, i store.Item) (AddItem200JSONResponse, error) {
	i.ConfirmedBy = who(ctx).Person
	return AddItem200JSONResponse(item(i)), s.edited(ctx, "item.confirmed", i.ID, i.Name, store.Edit{}, func() error { return s.Store.ConfirmItem(i.ID, i.ConfirmedBy) })
}

func (s *Server) ConfirmItem(ctx context.Context, r ConfirmItemRequestObject) (ConfirmItemResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	i, err := s.Store.Item(r.ItemID)
	if err != nil {
		return nil, err
	}
	if i.ConfirmedBy == "" {
		if _, err := s.confirm(ctx, i); err != nil {
			return nil, err
		}
		i.ConfirmedBy = who(ctx).Person
	}
	return ConfirmItem200JSONResponse(item(i)), nil
}

// within says whether the caller may change i, and put something in to. An agent
// limited to some places changes what is inside them, never the places themselves.
func within(ctx context.Context, w world.World, i store.Item, to string) error {
	if len(who(ctx).Places) == 0 {
		return nil
	}
	if i.Sort == "link" {
		if exists(w, i.From) && exists(w, i.To) {
			return nil
		}
	} else if holds(w, i.Parent) && holds(w, to) {
		return nil
	}
	return problem{403, "refused", "This agent is limited to some places, and this reaches further. Ask the person you work for."}
}

func (s *Server) ChangeItem(ctx context.Context, r ChangeItemRequestObject) (ChangeItemResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	i, err := s.Store.Item(r.ItemID)
	if err != nil {
		return nil, err
	}
	seen, _, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	b, to := r.Body, i.Parent
	if b.Parent != nil {
		to = text(b.Parent)
	}
	if err := within(ctx, seen, i, to); err != nil {
		return nil, err
	}
	if b.Name != nil {
		i.Name = text(b.Name)
		if err := checkName(i.Name); err != nil && (i.Sort != "link" || i.Name != "") {
			return nil, err
		}
	}
	if b.Kind != nil {
		i.Kind = text(b.Kind)
		if i.Host != "" && i.Kind != "compute" {
			return nil, problem{400, "invalid", "Only a server can have a name in the SSH configuration."}
		}
	}
	if b.Provider != nil && i.Sort != "link" {
		i.Provider = text(b.Provider)
	}
	if err := checkKind(i); err != nil {
		return nil, err
	}
	if i.Known, err = know(i, b.Facts); err != nil {
		return nil, err
	}
	err = s.edited(ctx, "item.changed", i.ID, called(seen, i), store.Edit{}, func() error {
		return s.moving(func(w world.World) error {
			if i.Sort != "link" && to != i.Parent {
				i.Parent = to
				if err := mayMove(w, i.ID, to); err != nil {
					return err
				}
			}
			return s.Store.ChangeItem(i)
		})
	})
	return ChangeItem200JSONResponse(item(i)), err
}

// checkKind says whether the kind and the provider of an item make sense.
func checkKind(i store.Item) error {
	ok := i.Sort == "place" && slices.Contains(placeKinds, i.Kind) || i.Sort == "link" && slices.Contains(linkKinds, i.Kind) || i.Sort == "thing" && thingWords[i.Kind] != ""
	if !ok {
		return problem{400, "unknown_kind", "That kind is not known."}
	}
	if len(i.Provider) > 60 || strings.ContainsFunc(i.Provider, unicode.IsControl) {
		return problem{400, "invalid", "That provider name is not valid."}
	}
	return nil
}

// know adds to what is written about a thing. An empty value removes one.
func know(i store.Item, more *[]NamedValue) ([]store.Known, error) {
	out := slices.Clone(i.Known)
	if more == nil {
		return out, nil
	}
	if i.Sort != "thing" && len(*more) > 0 {
		return nil, problem{400, "invalid", "Only a thing has facts."}
	}
	for _, f := range *more {
		name, value := strings.TrimSpace(f.Name), strings.TrimSpace(f.Value)
		if name == "" || len(name) > 60 || len(value) > 300 || strings.ContainsFunc(name+value, unicode.IsControl) {
			return nil, problem{400, "invalid", "A fact has a name of at most 60 characters and a value of at most 300."}
		}
		at := slices.IndexFunc(out, func(k store.Known) bool { return strings.EqualFold(k.Name, name) })
		switch {
		case at < 0 && value != "":
			out = append(out, store.Known{Name: name, Value: value})
		case at >= 0 && value == "":
			out = slices.Delete(out, at, at+1)
		case at >= 0:
			out[at].Value = value
		}
	}
	if len(out) > 30 {
		return nil, problem{400, "invalid", "That is too many facts for one thing. Keep 30 at most."}
	}
	return out, nil
}

// called is the name an event keeps. A link has the names of its ends.
func called(w world.World, i store.Item) string {
	if i.Sort != "link" {
		return i.Name
	}
	name := func(x string) string {
		for _, p := range w.Places {
			if p.ID == x {
				return p.Name
			}
		}
		for _, t := range w.Things {
			if t.ID == x {
				return t.Name
			}
		}
		return "?"
	}
	return name(i.From) + " – " + name(i.To)
}

// edited runs one change of what is described, and writes down who did it with
// what is needed to undo it. The caller holds s.edits.
func (s *Server) edited(ctx context.Context, typ, target, name string, edit store.Edit, change func() error) error {
	before, err := s.Store.Snapshot()
	if err != nil {
		return err
	}
	if err := change(); err != nil {
		return err
	}
	after, err := s.Store.Snapshot()
	if err != nil {
		return err
	}
	since := after.Since(before)
	since.Imported, since.Removed, since.Graph = edit.Imported, edit.Removed, edit.Graph
	return s.Store.RecordEdit(s.acted(ctx, typ, target, name), &since)
}

// UndoChange puts back what one change did. What a person did is theirs: an
// agent cannot undo it.
func (s *Server) UndoChange(ctx context.Context, r UndoChangeRequestObject) (UndoChangeResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	e, edit, err := s.Store.EditOf(ctx, r.Seq)
	if errors.Is(err, store.ErrCannotUndo) {
		return nil, problem{409, "cannot_undo", "This cannot be undone."}
	}
	if err != nil {
		return nil, err
	}
	if who(ctx).Actor != "human" && e.Actor == "human" {
		return nil, problem{403, "refused", "A person did this. Only a person can undo it."}
	}
	if e.Undone {
		return nil, problem{409, "already_undone", "This was already undone."}
	}
	again := store.Edit{}
	if edit.Imported != "" {
		if again, err = s.forgetting(edit.Imported); err != nil {
			return nil, err
		}
	}
	if edit.Removed != nil {
		again.Imported = edit.Removed.ID
	}
	err = s.edited(ctx, "change.undone", e.Target, e.Name, again, func() error {
		return s.moving(func(w world.World) error {
			return s.Store.Undo(r.Seq, edit, func(id string) bool { return there(w, id) })
		})
	})
	if errors.Is(err, store.ErrChangedSince) {
		return nil, problem{409, "changed_since", "Something changed since. Undo the later changes first."}
	}
	if err != nil {
		return nil, err
	}
	out, err := s.world(ctx, "")
	return UndoChange200JSONResponse(out), err
}

// forgetting keeps what is needed to bring a project back.
func (s *Server) forgetting(id string) (store.Edit, error) {
	p, err := s.Store.Project(id)
	if err != nil {
		return store.Edit{}, err
	}
	s.mu.Lock()
	busy := s.busy[id]
	s.mu.Unlock()
	if busy {
		return store.Edit{}, problem{409, "busy", "This project is being compared. Try again when it is done."}
	}
	e := store.Edit{Removed: &p}
	if g, err := s.Store.Graph(id); err == nil {
		e.Graph = &g
	}
	return e, nil
}

// mayMove refuses a place that does not exist, or that is inside what moves.
func mayMove(w world.World, x, to string) error {
	if to == "" {
		return nil
	}
	if !holds(w, to) {
		return problem{400, "unknown_place", "That place was not found."}
	}
	if to == x || slices.Contains(w.Above(to), x) {
		return problem{400, "inside_itself", "A place cannot be put inside itself."}
	}
	return nil
}

func (s *Server) RemoveItem(ctx context.Context, r RemoveItemRequestObject) (RemoveItemResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	i, err := s.Store.Item(r.ItemID)
	if err != nil {
		return nil, err
	}
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	if err := within(ctx, w, i, i.Parent); err != nil {
		return nil, err
	}
	all, err := s.Store.Items()
	if err != nil {
		return nil, err
	}
	for _, l := range all { // its links go with it, also those that reach further
		if l.Sort == "link" && (l.From == i.ID || l.To == i.ID) {
			if err := within(ctx, w, l, ""); err != nil {
				return nil, err
			}
		}
	}
	err = s.edited(ctx, "item.removed", i.ID, called(w, i), store.Edit{}, func() error {
		return s.moving(func(world.World) error { return s.Store.RemoveItem(i.ID) })
	})
	if err != nil {
		return nil, err
	}
	out, err := s.world(ctx, "")
	return RemoveItem200JSONResponse(out), err
}

func (s *Server) MoveProject(ctx context.Context, r MoveProjectRequestObject) (MoveProjectResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	p, err := s.Store.Project(r.ProjectID)
	if err != nil {
		return nil, err
	}
	err = s.edited(ctx, "project.moved", p.ID, title(p), store.Edit{}, func() error {
		return s.moving(func(w world.World) error {
			to := text(r.Body.Place)
			if to != "" {
				// A place read from this project moves with it, so it cannot hold it.
				i := slices.IndexFunc(w.Places, func(x world.Place) bool { return x.ID == to && x.Origin == "hand" })
				if i < 0 {
					return problem{400, "unknown_place", "Choose a place that you added yourself."}
				}
				for _, above := range append([]string{to}, w.Above(to)...) {
					for _, x := range w.Places {
						if x.ID == above && x.Origin == "code" {
							return problem{400, "inside_itself", "That place is inside one that was read from code. Move it to the top first."}
						}
					}
					if strings.HasPrefix(above, "prj_") {
						return problem{400, "inside_itself", "That place is inside a network that was read from code. Move it to the top first."}
					}
				}
			}
			return s.Store.MoveProject(p.ID, to)
		})
	})
	if err != nil {
		return nil, err
	}
	out, err := s.world(ctx, "")
	return MoveProject200JSONResponse(out), err
}

func (s *Server) RemoveProject(ctx context.Context, r RemoveProjectRequestObject) (RemoveProjectResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	edit, err := s.forgetting(r.ProjectID)
	if err != nil {
		return nil, err
	}
	p := *edit.Removed
	if err := s.edited(ctx, "project.removed", p.ID, title(p), edit, func() error { return s.Store.RemoveProject(p.ID) }); err != nil {
		return nil, err
	}
	out, err := s.world(ctx, "")
	return RemoveProject200JSONResponse(out), err
}

// ReadOld reads again what a version without places had read. Its things would
// otherwise be shown under the name of their provider in the code. No file is
// changed, and a project whose files are gone keeps what was known.
func (s *Server) ReadOld(ctx context.Context, by policy.Caller) error {
	ctx = context.WithValue(ctx, callerKey{}, by)
	projects, err := s.Store.Projects()
	if err != nil {
		return err
	}
	for _, p := range projects {
		old, err := s.Store.Graph(p.ID)
		if err != nil || !slices.ContainsFunc(old.Things, func(t model.Thing) bool { return t.ID != world.Internet && len(t.Location) == 0 }) {
			continue // a damaged one says so by itself
		}
		_, _, g, err := s.current(ctx, p.ID)
		if err != nil {
			g = old
			opentofu.Place(&g)
		}
		if err := s.saveGraph(ctx, p.ID, g); err != nil {
			return err
		}
	}
	return nil
}

// saveGraph keeps the places that code no longer names, when something was
// filed in them by hand or an agent is limited to them.
func (s *Server) saveGraph(ctx context.Context, project string, g model.Graph) error {
	s.items.Lock()
	defer s.items.Unlock()
	before, _, _, err := s.everything()
	if err != nil {
		return err
	}
	if err := s.Store.SaveGraph(project, g); err != nil {
		return err
	}
	after, _, _, err := s.everything()
	if err != nil {
		return err
	}
	was, now := map[string]world.Place{}, map[string]bool{}
	for _, p := range before.Places {
		was[p.ID] = p
	}
	for _, p := range after.Places {
		now[p.ID] = true
	}
	var used []string
	for _, t := range before.Things {
		if t.Origin == "hand" {
			used = append(used, t.Parent)
		}
	}
	for _, p := range before.Places {
		if p.Origin == "hand" {
			used = append(used, p.Parent)
		}
	}
	for _, l := range before.Links {
		if l.Origin == "hand" {
			used = append(used, l.From, l.To)
		}
	}
	agents, err := s.Store.Agents()
	if err != nil {
		return err
	}
	for _, a := range agents {
		used = append(used, a.Places...)
	}
	for _, x := range used {
		for p := was[x]; p.ID != "" && !now[p.ID]; p = was[p.Parent] {
			now[p.ID] = true
			c := who(ctx)
			if err := s.Store.AddItem(store.Item{ID: p.ID, Sort: "place", Parent: p.Parent, Kind: p.Kind, Name: p.Name, Provider: p.Provider, AddedBy: c.Person, ConfirmedBy: c.Person}); err != nil {
				return err
			}
		}
	}
	return nil
}

// moving runs a change of the tree. Places read from code are named after
// where they are, so what refers to them by hand must follow.
func (s *Server) moving(change func(world.World) error) error {
	s.items.Lock()
	defer s.items.Unlock()
	before, _, _, err := s.everything()
	if err != nil {
		return err
	}
	if err := change(before); err != nil {
		return err
	}
	after, _, _, err := s.everything()
	if err != nil {
		return err
	}
	now := map[string]bool{}
	where := map[string]string{}
	for _, p := range after.Places {
		now[p.ID] = true
	}
	for _, t := range after.Things {
		where[t.ID] = t.Parent
	}
	renamed := map[string]string{}
	name := func(w world.World) map[string]world.Place {
		m := map[string]world.Place{}
		for _, p := range w.Places {
			m[p.ID] = p
		}
		return m
	}
	was, is := name(before), name(after)
	existed := map[string]bool{}
	for id := range was {
		existed[id] = true
	}
	for _, t := range before.Things { // the same thing is in the same place, whatever its new identifier
		x, y := t.Parent, where[t.ID]
		for was[x].Origin == "code" && is[y].Origin == "code" && was[x].Kind == is[y].Kind && was[x].Name == is[y].Name {
			if x != y && !now[x] {
				renamed[x] = y
			}
			x, y = was[x].Parent, is[y].Parent
		}
	}
	if len(renamed) == 0 {
		return nil
	}
	if err := s.Store.Renamed(renamed, existed); err != nil {
		return err
	}
	s.limitCallers()
	return nil
}

// AskItem connects to a server the human chose. A failure is kept beside it,
// so that everyone sees why what is shown is older.
func (s *Server) AskItem(ctx context.Context, r AskItemRequestObject) (AskItemResponseObject, error) {
	i, err := s.Store.Item(r.ItemID)
	if err != nil {
		return nil, err
	}
	if i.Host == "" {
		return nil, problem{400, "no_host", "This has no name in the SSH configuration."}
	}
	if i.ConfirmedBy == "" {
		return nil, problem{409, "not_confirmed", "Confirm this suggestion first."}
	}
	look, asked := ssh.Ask(ctx, i.Host)
	if asked != nil {
		if err := s.Store.Answered(i.ID, nil, asked.Error()); err != nil {
			return nil, err
		}
		if err := s.record(ctx, "item.unanswered", i.ID, i.Name); err != nil {
			return nil, err
		}
		return nil, problem{422, askCode(asked), strings.ToUpper(asked.Error()[:1]) + asked.Error()[1:] + "."}
	}
	now := time.Now()
	facts := []model.Fact{}
	for _, f := range [][2]string{{"System", look.System}, {"Processors", look.Processors}, {"Memory", look.Memory}, {"Disk", look.Disk}, {"Running for (days)", look.Running}} {
		if f[1] != "" {
			facts = append(facts, model.Fact{Name: f[0], Value: f[1], Provenance: model.Delayed, ObservedAt: &now})
		}
	}
	if err := s.Store.Answered(i.ID, facts, ""); err != nil {
		return nil, err
	}
	if err := s.record(ctx, "item.answered", i.ID, i.Name); err != nil {
		return nil, err
	}
	out, err := s.world(ctx, "")
	return AskItem200JSONResponse(out), err
}

func askCode(err error) string {
	switch {
	case errors.Is(err, ssh.ErrNoSSH):
		return "ssh_missing"
	case errors.Is(err, ssh.ErrUnknown):
		return "unknown_host"
	case errors.Is(err, ssh.ErrKey):
		return "ssh_key"
	case errors.Is(err, ssh.ErrSignIn):
		return "ssh_sign_in"
	case errors.Is(err, ssh.ErrTime):
		return "ssh_time"
	case errors.Is(err, ssh.ErrNotUnderst):
		return "ssh_answer"
	}
	return "ssh_no_answer"
}
