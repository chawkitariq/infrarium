package api

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/change"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

const maxProposals = 50 // that wait for a human

func (s *Server) proposal(c store.Change) Change {
	out := Change{ID: c.ID, Title: c.Title, Why: some(c.Why), At: c.At, State: ChangeState(c.State)}
	actor := ChangeActorHuman
	if c.Agent != "" || c.Person == "" {
		actor, out.AgentName = ChangeActorAgent, s.name(c.Agent)
		if text(out.AgentName) == "" { // the command line, which has no name of its own
			out.AgentName = nil
		}
	}
	out.Actor = &actor
	return out
}

// mine says whether the caller may see a proposal: an agent limited to some
// places only sees its own.
func mine(ctx context.Context, c store.Change) bool {
	return len(who(ctx).Places) == 0 || c.Agent == who(ctx).Agent
}

func (s *Server) changes(ctx context.Context) ([]Change, error) {
	w, _, projects, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	list, err := s.Store.Waiting()
	if err != nil {
		return nil, err
	}
	out := []Change{}
	for _, c := range list {
		if !mine(ctx, c) {
			continue
		}
		x := s.proposal(c)
		if _, err := change.Propose(w, c.ID, c.Operations, opentofu.About); err != nil {
			x.State = Outdated
		}
		out = append(out, x)
	}
	if len(who(ctx).Places) > 0 {
		return out, nil
	}
	for _, p := range projects {
		if x, ok, err := s.compared(w, p); err != nil {
			return nil, err
		} else if ok {
			out = append(out, x)
		}
	}
	slices.SortStableFunc(out, func(a, b Change) int { return b.At.Compare(a.At) })
	return out, nil
}

// compared is what the code of a project would do, when that is known.
func (s *Server) compared(w world.World, p store.Project) (Change, bool, error) {
	if !slices.ContainsFunc(w.Things, func(t world.Thing) bool {
		return t.Source == p.ID && slices.Contains([]string{"create", "update", "replace", "delete"}, t.Lifecycle)
	}) {
		return Change{}, false, nil
	}
	g, err := s.Store.Graph(p.ID)
	if err != nil || g.ComparedAt == nil {
		return Change{}, false, err
	}
	return Change{ID: p.ID, Title: title(p), Project: &p.ID, At: *g.ComparedAt, State: Ready}, true, nil
}

func (s *Server) ListChanges(ctx context.Context, _ ListChangesRequestObject) (ListChangesResponseObject, error) {
	out, err := s.changes(ctx)
	return ListChanges200JSONResponse(out), err
}

// preview works everything out again each time, so that it is never older than
// the infrastructure it is about.
func (s *Server) preview(ctx context.Context, w world.World, c Change, p change.Preview) (ChangePreview, error) {
	b, err := json.Marshal(struct {
		Effects []change.Effect `json:"effects"`
		Hits    []change.Hit    `json:"hits"`
		Opens   []world.Link    `json:"opens"`
		World   world.World     `json:"world"`
	}{p.Effects, p.Hits, p.Opens, p.World})
	if err != nil {
		return ChangePreview{}, err
	}
	// Sources are ids there and projects in the contract: they are filled below.
	var raw map[string]json.RawMessage
	var inner map[string]json.RawMessage
	if err := errors.Join(json.Unmarshal(b, &raw), json.Unmarshal(raw["world"], &inner)); err != nil {
		return ChangePreview{}, err
	}
	inner["sources"] = json.RawMessage("[]")
	if raw["world"], err = json.Marshal(inner); err != nil {
		return ChangePreview{}, err
	}
	if b, err = json.Marshal(raw); err != nil {
		return ChangePreview{}, err
	}
	var out ChangePreview
	if err := json.Unmarshal(b, &out); err != nil {
		return ChangePreview{}, err
	}
	now, err := s.world(ctx, "")
	if err != nil {
		return ChangePreview{}, err
	}
	out.World.Sources = now.Sources
	out.Change, out.AccessUnclear, out.DataUnclear, out.Lost = c, p.AccessUnclear, p.DataUnclear, append([]string{}, p.Lost...)
	before, after := change.Side(p.World, false), change.Side(p.World, true)
	whole, _, _, err := s.everything() // for the regions above what an agent may see
	if err != nil {
		return ChangePreview{}, err
	}
	own, err := s.prices(whole)
	if err != nil {
		return ChangePreview{}, err
	}
	around := regions(whole)
	later := maps.Clone(own)
	touched := map[string]bool{}
	for _, e := range p.Effects {
		touched[e.ID] = true
		if e.Certainty == change.Unknown {
			delete(later, e.ID)
		}
	}
	for _, t := range p.World.Things {
		if len(t.Was) > 0 {
			delete(later, t.ID) // a price given for what it was
		}
	}
	unknown := map[string]bool{}
	sum := func(b bill) map[string]float64 {
		v := map[string]float64{}
		for id, c := range b.costs {
			if !touched[id] {
				continue
			}
			if c.Monthly == nil {
				unknown[id] = true
			} else {
				v[c.Currency] += *c.Monthly
			}
		}
		return v
	}
	was, is := sum(price(before, own, usualTraffic, around)), sum(price(after, later, usualTraffic, around))
	for c := range was {
		is[c] += 0
	}
	out.Costs = totals(is)
	for i := range out.Costs {
		v := cents(was[out.Costs[i].Currency])
		out.Costs[i].Before = &v
	}
	out.CostUnknown = len(unknown)
	out.Findings = findings(change.New(change.Check(before), change.Check(after)))
	return out, nil
}

func (s *Server) GetChange(ctx context.Context, r GetChangeRequestObject) (GetChangeResponseObject, error) {
	w, _, projects, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	missing := problem{404, "not_found", "That change was not found."}
	if strings.HasPrefix(r.ChangeID, "prj_") {
		for _, p := range projects {
			if p.ID != r.ChangeID || len(who(ctx).Places) > 0 {
				continue
			}
			c, ok, err := s.compared(w, p)
			if err != nil {
				return nil, err
			}
			if ok {
				out, err := s.preview(ctx, w, c, change.Compared(w, p.ID))
				return GetChange200JSONResponse(out), err
			}
		}
		return nil, missing
	}
	c, err := s.Store.Change(r.ChangeID)
	if errors.Is(err, store.ErrNotFound) || err == nil && !mine(ctx, c) {
		return nil, missing
	}
	if err != nil {
		return nil, err
	}
	x := s.proposal(c)
	p, err := change.Propose(w, c.ID, c.Operations, opentofu.About)
	if err != nil { // what it was about is gone: it is shown as it is now, with nothing to decide
		if x.State == Ready {
			x.State = Outdated
		}
		p = change.Preview{World: change.Side(w, false)}
		p.World.Links = append([]world.Link{}, p.World.Links...)
		p.Effects, p.Hits, p.Opens = []change.Effect{}, []change.Hit{}, []world.Link{}
	}
	out, err := s.preview(ctx, w, x, p)
	return GetChange200JSONResponse(out), err
}

// operation checks one part of a proposal with the rules of what is described
// by hand.
func operation(o Operation) (change.Operation, error) {
	out := change.Operation{Do: string(o.Do), Ref: text(o.Ref), ID: text(o.ID), Kind: text(o.Kind), Type: text(o.Type), Name: text(o.Name),
		Provider: text(o.Provider), Parent: text(o.Parent), From: text(o.From), To: text(o.To)}
	if o.Sort != nil {
		out.Sort = string(*o.Sort)
	}
	if strings.Contains(out.Ref, ":") || len(out.Ref) > 60 || len(out.Type) > 100 {
		return out, problem{400, "invalid", "A ref is a short name, and a type is the name of a kind of resource."}
	}
	i := store.Item{Sort: out.Sort, Kind: out.Kind, Provider: out.Provider}
	switch out.Do {
	case "add":
		if out.Sort != "link" || out.Name != "" {
			if err := checkName(out.Name); err != nil {
				return out, err
			}
		}
		if out.Sort == "thing" && out.Type != "" {
			i.Kind = "other" // the type says what it is
		}
		if out.Sort == "link" && (out.Kind == "allows" || out.Kind == "routes_to") {
			i.Kind = "connects"
		}
		if err := checkKind(i); err != nil {
			return out, err
		}
		if out.Sort == "link" && (out.From == "" || out.To == "" || out.From == out.To) {
			return out, problem{400, "unknown_end", "A link needs two different ends that exist."}
		}
	case "change":
		i.Sort = "thing"
		if out.ID == "" || out.Name == "" && out.Parent == "" && o.Facts == nil {
			return out, problem{400, "invalid", "Say what changes: an id, with a name, a parent or facts."}
		}
		if out.Name != "" {
			if err := checkName(out.Name); err != nil {
				return out, err
			}
		}
	case "remove":
		if out.ID == "" && (out.From == "" || out.To == "") {
			return out, problem{400, "invalid", "Say what is removed: an id, or both ends of a link."}
		}
	default:
		return out, problem{400, "invalid", "A change adds, changes or removes."}
	}
	if o.Facts != nil {
		// The same limits as for what is described. Only empty values differ: they remove.
		if _, err := know(i, o.Facts); err != nil {
			return out, err
		}
		for _, f := range *o.Facts {
			out.Facts = append(out.Facts, change.Known{Name: strings.TrimSpace(f.Name), Value: strings.TrimSpace(f.Value)})
		}
	}
	return out, nil
}

func (s *Server) ProposeChange(ctx context.Context, r ProposeChangeRequestObject) (ProposeChangeResponseObject, error) {
	b, c := r.Body, who(ctx)
	title, err := sentence(b.Title, 120)
	if err != nil {
		return nil, err
	}
	x := store.Change{ID: newID("chg_"), Title: title, Person: c.Person, Agent: c.Agent, At: time.Now(), State: "ready"}
	if c.Actor != "human" && c.Agent == "" {
		x.Agent = "command" // an agent without its own access, such as the command line
	}
	if w := text(b.Why); w != "" {
		if x.Why, err = sentence(w, 600); err != nil {
			return nil, err
		}
	}
	if len(b.Operations) == 0 || len(b.Operations) > 100 {
		return nil, problem{400, "invalid", "A change has 1 to 100 operations."}
	}
	refs := map[string]bool{}
	for _, o := range b.Operations {
		y, err := operation(o)
		if err != nil {
			return nil, err
		}
		if len(c.Places) > 0 && y.Do != "remove" && (y.Do == "add" && y.Sort != "link" && y.Parent == "" || y.Parent == "top") {
			return nil, problem{403, "refused", "This agent is limited to some places. Give the place that holds it."}
		}
		refs[y.Ref] = true
		x.Operations = append(x.Operations, y)
	}
	s.edits.Lock()
	defer s.edits.Unlock()
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	whole, _, projects, err := s.everything()
	if err != nil {
		return nil, err
	}
	if len(spaces(whole, projects, x.Operations)) > 1 {
		return nil, problem{400, "two_spaces", "A change stays in one space. Make one for each."}
	}
	for i, o := range x.Operations {
		if o.Do == "add" && o.Sort == "thing" && o.Type == "" { // the provider is known from the place
			x.Operations[i].Type = opentofu.Usual(providerOf(whole, o), o.Kind)
		}
		if o.Parent != "" && o.Parent != "top" && !refs[o.Parent] && !holds(w, o.Parent) {
			return nil, problem{400, "unknown_place", "The place that should hold it was not found: " + o.Parent}
		}
	}
	p, err := change.Propose(w, x.ID, x.Operations, opentofu.About)
	var gone change.Gone
	if errors.As(err, &gone) {
		return nil, problem{400, "not_found", "Nothing has this id: " + gone.ID}
	}
	if err != nil {
		return nil, problem{400, "invalid", strings.ToUpper(err.Error()[:1]) + err.Error()[1:] + "."}
	}
	for _, y := range x.Operations {
		if slices.Contains(c.Places, y.ID) {
			return nil, problem{403, "refused", "This agent changes what is inside its places, never the places themselves."}
		}
	}
	waiting, err := s.Store.Waiting()
	if err != nil {
		return nil, err
	}
	old := text(b.Replaces)
	waiting = slices.DeleteFunc(waiting, func(c store.Change) bool { return c.ID == old })
	if len(waiting) >= maxProposals {
		return nil, problem{409, "too_many", "Too many changes wait for a decision."}
	}
	out, err := s.preview(ctx, w, s.proposal(x), p) // before it is kept: what cannot be shown cannot be decided on
	if err != nil {
		return nil, err
	}
	if old != "" {
		if err := s.closing(ctx, old, "replaced"); err != nil {
			return nil, err
		}
	}
	if err := s.Store.AddChange(x); err != nil {
		return nil, err
	}
	return ProposeChange200JSONResponse(out), s.record(ctx, "change.proposed", x.ID, x.Title)
}

// spaces lists the groups at the top that hold accounts, such as a person's own
// and their company's, that a change touches. They are never mixed.
func spaces(w world.World, projects []store.Project, list []change.Operation) []string {
	top := func(x string) string {
		if up := w.Above(x); len(up) > 0 {
			return up[len(up)-1]
		}
		return x
	}
	kept := map[string]bool{}
	for _, p := range projects {
		if p.Tool == accountTool && p.Place != "" {
			kept[top(p.Place)] = true
		}
	}
	if len(kept) > 0 { // then what is in none of them is apart too
		for _, p := range projects {
			if p.Tool != accountTool || p.Place != "" {
				continue
			}
			for _, t := range w.Things {
				if t.Source == p.ID {
					kept[top(t.ID)] = true
				}
			}
		}
	}
	touched := []string{}
	for _, o := range list {
		for _, x := range []string{o.ID, o.Parent, o.From, o.To} {
			if y := top(x); x != "" && kept[y] && !slices.Contains(touched, y) {
				touched = append(touched, y)
			}
		}
	}
	return touched
}

// oneSpace stops an agent that would join two spaces. A person may.
func (s *Server) oneSpace(ctx context.Context, o change.Operation) error {
	if who(ctx).Actor == "human" {
		return nil
	}
	w, _, projects, err := s.everything()
	if err != nil {
		return err
	}
	if len(spaces(w, projects, []change.Operation{o})) > 1 {
		return problem{400, "two_spaces", "This would join two spaces. Only a person does that."}
	}
	return nil
}

// providerOf is the one said, or that of the nearest place that has one.
func providerOf(w world.World, o change.Operation) string {
	if o.Provider != "" {
		return o.Provider
	}
	for _, x := range append([]string{o.Parent}, w.Above(o.Parent)...) {
		if i := slices.IndexFunc(w.Places, func(p world.Place) bool { return p.ID == x }); i >= 0 && w.Places[i].Provider != "" {
			return w.Places[i].Provider
		}
	}
	return ""
}

// closing ends a proposal. An agent ends only its own.
func (s *Server) closing(ctx context.Context, id, state string) error {
	x, err := s.Store.Change(id)
	if errors.Is(err, store.ErrNotFound) || err == nil && !mine(ctx, x) {
		return problem{404, "not_found", "That change was not found."}
	}
	if err != nil {
		return err
	}
	c := who(ctx)
	if c.Actor != "human" {
		if x.Agent != cmp.Or(c.Agent, "command") {
			return problem{403, "refused", "Only a human can refuse or replace what someone else proposed. Propose yours beside it."}
		}
		if state == "refused" {
			state = "withdrawn"
		}
	}
	done, err := s.Store.CloseChange(id, state)
	if err == nil && !done {
		return problem{409, "already_closed", "This change no longer waits for a decision."}
	}
	return err
}

func (s *Server) CloseChange(ctx context.Context, r CloseChangeRequestObject) (CloseChangeResponseObject, error) {
	if strings.HasPrefix(r.ChangeID, "prj_") {
		return nil, problem{400, "from_code", "This is what the code would do. Change the code, or read it again."}
	}
	if err := s.closing(ctx, r.ChangeID, "refused"); err != nil {
		return nil, err
	}
	x, err := s.Store.Change(r.ChangeID)
	if err != nil {
		return nil, err
	}
	if err := s.record(ctx, "change."+x.State, x.ID, x.Title); err != nil {
		return nil, err
	}
	out, err := s.changes(ctx)
	return CloseChange200JSONResponse(out), err
}
