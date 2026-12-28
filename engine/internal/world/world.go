// Package world puts every source together: one infrastructure, made of
// infrastructures. It names no provider.
package world

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Internet is the one thing that is outside every place.
const Internet = "internet"

// Source is one project that was read, with what is known of it.
type Source struct {
	ID      string
	Place   string // where a person put it, or ""
	Problem string // why it could not be read the last time
	Account bool   // read from a provider, not from code
	Graph   model.Graph
}

// Item is a thing or a link that was declared by hand.
type Item struct {
	Thing     *model.Thing
	Link      *model.Link
	Suggested bool
	ID        string // of a link
	Reach     Reach  // of a thing
}

type Thing struct {
	model.Thing
	Source    string `json:"source,omitempty"` // the project it was read from
	Origin    string `json:"origin"`
	Suggested bool   `json:"suggested"`
	Reach
}

// Reach says how a server declared by hand can be asked, and how that went.
type Reach struct {
	Host    string     `json:"host,omitempty"`
	AskedAt *time.Time `json:"askedAt,omitempty"`
	Problem string     `json:"problem,omitempty"`
}

type Link struct {
	model.Link
	ID        string `json:"id,omitempty"`
	Origin    string `json:"origin"`
	Suggested bool   `json:"suggested"`
	Change    string `json:"change,omitempty"` // added or cut, in the preview of a change
}

// Summary counts what is in a place, at every depth.
type Summary struct {
	Places     int        `json:"places"`
	Things     int        `json:"things"` // what is drawn, without details and zones
	Resources  int        `json:"resources"`
	Suggested  int        `json:"suggested"`
	Unreadable int        `json:"unreadable"`           // sources that could not be read the last time
	OldestRead *time.Time `json:"oldestRead,omitempty"` // of the sources involved
}

type Place struct {
	model.Place
	Summary Summary `json:"summary"`
}

type World struct {
	Places  []Place  `json:"places"`
	Things  []Thing  `json:"things"`
	Links   []Link   `json:"links"`
	Sources []string `json:"sources"`
	Summary Summary  `json:"summary"`
	// Crossing counts links between this part and the rest of the world.
	Crossing int `json:"crossing"`
	// Same gives, for what an account and code both describe, the id it is drawn
	// with. What was said of the other id still counts.
	Same map[string]string `json:"-"`
}

// Now is the id that x is drawn with.
func (w *World) Now(x string) string {
	if y, there := w.Same[x]; there {
		return y
	}
	return x
}

// id is the same each time for the same place, so that what refers to it lasts.
func id(parent string, s model.Step) string {
	h := sha256.Sum256([]byte(parent + "\x00" + s.Kind + "\x00" + s.Provider + "\x00" + s.Name))
	return "plc_" + hex.EncodeToString(h[:8])
}

// ThingID keeps equal addresses of different projects apart.
func ThingID(source, address string) string {
	if address == "" || address == Internet {
		return address
	}
	return source + ":" + address
}

// Compose never fails. Whatever a source lacks, the others are still shown.
// Nothing leaves the places in keep: an agent is limited to them.
func Compose(places []model.Place, items []Item, sources []Source, keep ...string) World {
	w := World{Places: []Place{}, Things: []Thing{}, Links: []Link{}, Sources: []string{}}
	at := map[string]int{}
	add := func(p model.Place) {
		if _, there := at[p.ID]; !there {
			at[p.ID] = len(w.Places)
			w.Places = append(w.Places, Place{Place: p})
		}
	}
	for _, p := range places {
		add(p)
	}
	internet := false
	for _, s := range sources {
		w.Sources = append(w.Sources, s.ID)
		start := s.Place
		if _, there := at[start]; !there {
			start = ""
		}
		for _, t := range s.Graph.Things {
			if t.ID == Internet {
				if !internet {
					w.Things = append(w.Things, Thing{Thing: t, Origin: "code"})
				}
				internet = true
				continue
			}
			here := start
			for _, step := range t.Location {
				if step.Provider != "" && w.inside(at, start, step) {
					continue // someone already put it in a place that stands for that cloud or region
				}
				next := id(here, step)
				add(model.Place{ID: next, Parent: here, Kind: step.Kind, Name: step.Name, Provider: step.Provider, Origin: "code"})
				here = next
			}
			t.ID, t.Location = ThingID(s.ID, t.ID), nil
			t.Owner = ThingID(s.ID, t.Owner)
			if t.Parent = ThingID(s.ID, t.Parent); t.Parent == "" {
				t.Parent = here
			}
			w.Things = append(w.Things, Thing{Thing: t, Source: s.ID, Origin: "code"})
		}
		for _, l := range s.Graph.Links {
			l.From, l.To = ThingID(s.ID, l.From), ThingID(s.ID, l.To)
			w.Links = append(w.Links, Link{Link: l, Origin: "code"})
		}
	}
	items = w.join(sources, items, keep)
	for _, i := range items {
		if i.Thing != nil {
			w.Things = append(w.Things, Thing{Thing: *i.Thing, Origin: "hand", Suggested: i.Suggested, Reach: i.Reach})
		}
	}
	known := map[string]bool{}
	for _, p := range w.Places {
		known[p.ID] = true
	}
	for _, t := range w.Things {
		known[t.ID] = true
	}
	for _, i := range items { // a link to something that is gone waits, unseen, for its return
		if i.Link != nil && i.Link.From != i.Link.To && known[i.Link.From] && known[i.Link.To] {
			w.Links = append(w.Links, Link{Link: *i.Link, ID: i.ID, Origin: "hand", Suggested: i.Suggested})
		}
	}
	for i := range w.Things {
		if t := &w.Things[i]; t.Parent != "" && !known[t.Parent] {
			t.Parent = ""
		}
	}
	up := w.parents()
	for i := range w.Places {
		p := &w.Places[i]
		if !known[p.Parent] || loops(up, p.ID) {
			p.Parent, up[p.ID] = "", ""
		}
	}
	slices.SortStableFunc(w.Places, func(a, b Place) int {
		return cmp.Or(strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), strings.Compare(a.ID, b.ID))
	})
	w.summarize(sources)
	return w
}

// join draws once what is both in code and in an account, and links what one
// source sends elsewhere to what answers there in another. It gives back the
// items, with the ids that things are drawn with.
func (w *World) join(sources []Source, items []Item, keep []string) []Item {
	account, filed := map[string]bool{}, map[string]bool{}
	for _, s := range sources {
		account[s.ID], filed[s.ID] = s.Account, s.Place != ""
	}
	coded := map[string]int{} // what exists, by its real name
	for i, t := range w.Things {
		if t.Real != "" && !account[t.Source] {
			if _, there := coded[t.Real]; !there {
				coded[t.Real] = i
			}
		}
	}
	same, isThing := map[string]string{}, map[string]bool{}
	for _, t := range w.Things {
		isThing[t.ID] = true
		if i, there := coded[t.Real]; t.Real != "" && there && account[t.Source] {
			same[t.ID] = w.Things[i].ID
		}
	}
	w.Same = same
	now := w.Now
	if len(same) > 0 {
		items = slices.Clone(items)
		for i := range items {
			if t := items[i].Thing; t != nil && now(t.Parent) != t.Parent {
				x := *t
				x.Parent = now(x.Parent)
				items[i].Thing = &x
			}
			if l := items[i].Link; l != nil && (now(l.From) != l.From || now(l.To) != l.To) {
				x := *l
				x.From, x.To = now(x.From), now(x.To)
				items[i].Link = &x
			}
		}
		up := w.parents()
		kept := func(x string) bool {
			for n := 0; x != "" && n <= len(up); n, x = n+1, up[x] {
				if slices.Contains(keep, x) {
					return true
				}
			}
			return false
		}
		left := map[string]bool{} // places that may have nothing any more
		for _, t := range w.Things {
			if _, twice := same[t.ID]; !twice {
				continue
			}
			c := &w.Things[coded[t.Real]]
			c.Answers = append(slices.Clone(c.Answers), t.Answers...)
			// Code rarely says which account it is for. The account knows.
			if !filed[c.Source] && !isThing[c.Parent] && t.Parent != "" && now(t.Parent) != c.ID && !kept(c.Parent) {
				left[c.Parent] = true
				c.Parent = t.Parent
			}
		}
		w.Things = slices.DeleteFunc(w.Things, func(t Thing) bool { _, twice := same[t.ID]; return twice })
		for i := range w.Things {
			t := &w.Things[i]
			t.Parent, t.Owner = now(t.Parent), now(t.Owner)
		}
		w.dropEmpty(left, items)
	}
	known, answers := map[string]bool{}, map[string]string{}
	for _, t := range w.Things {
		known[t.ID] = true
		for _, a := range t.Answers {
			answers[a] = t.ID
		}
	}
	type ends struct{ from, to, kind string }
	seen, links := map[ends]bool{}, []Link{}
	for _, l := range w.Links {
		_, a := same[l.From]
		_, b := same[l.To]
		l.From, l.To = now(l.From), now(l.To)
		k := ends{l.From, l.To, l.Kind}
		if (a || b) && (seen[k] || l.From == l.To) {
			continue
		}
		seen[k] = true
		links = append(links, l)
	}
	for _, s := range sources {
		for _, t := range s.Graph.Toward {
			from, to := now(ThingID(s.ID, t.From)), answers[t.To]
			if k := (ends{from, to, "routes_to"}); known[from] && to != "" && from != to && !seen[k] {
				seen[k] = true
				links = append(links, Link{Link: model.Link{From: from, To: to, Kind: "routes_to", Label: t.Label, Provenance: model.Delayed}, Origin: "code"})
			}
		}
	}
	w.Links = links
	return items
}

// dropEmpty removes places that only code named, once nothing is in them.
func (w *World) dropEmpty(some map[string]bool, items []Item) {
	for len(some) > 0 {
		used := map[string]bool{}
		for _, t := range w.Things {
			used[t.Parent] = true
		}
		for _, p := range w.Places {
			used[p.Parent] = true
		}
		for _, i := range items {
			if i.Thing != nil {
				used[i.Thing.Parent] = true
			} else if i.Link != nil {
				used[i.Link.From], used[i.Link.To] = true, true
			}
		}
		next := map[string]bool{}
		w.Places = slices.DeleteFunc(w.Places, func(p Place) bool {
			gone := some[p.ID] && !used[p.ID] && p.Origin == "code"
			if gone && p.Parent != "" {
				next[p.Parent] = true
			}
			return gone
		})
		some = next
	}
}

// inside says whether a place, or one that holds it, already is this step.
func (w *World) inside(at map[string]int, x string, s model.Step) bool {
	seen := map[string]bool{}
	for i, there := at[x]; there && !seen[x]; i, there = at[x] {
		seen[x] = true
		p := w.Places[i]
		if p.Provider == s.Provider && p.Kind == s.Kind && (s.Kind != "region" || strings.EqualFold(p.Name, s.Name)) {
			return true
		}
		x = p.Parent
	}
	return false
}

func loops(up map[string]string, from string) bool {
	seen := map[string]bool{}
	for x := from; x != ""; x = up[x] {
		if seen[x] {
			return true
		}
		seen[x] = true
	}
	return false
}

// parents says what holds what, for places and things together.
func (w *World) parents() map[string]string {
	up := map[string]string{}
	for _, p := range w.Places {
		up[p.ID] = p.Parent
	}
	for _, t := range w.Things {
		up[t.ID] = t.Parent
	}
	return up
}

// Above lists what holds x, from the nearest to the widest.
func (w *World) Above(x string) []string {
	up := w.parents()
	var out []string
	for x = up[x]; x != "" && !slices.Contains(out, x); x = up[x] {
		out = append(out, x)
	}
	return out
}

// Recount counts again what each place holds, after places or things were added.
func (w *World) Recount(sources []Source) { w.summarize(sources) }

func (w *World) summarize(sources []Source) {
	up := w.parents()
	bySource := map[string]Source{}
	for _, s := range sources {
		bySource[s.ID] = s
	}
	found := map[string]*Summary{}
	involved := map[string]map[string]bool{}
	count := func(x string, change func(*Summary), source string) {
		seen := map[string]bool{}
		for {
			if found[x] == nil {
				found[x], involved[x] = &Summary{}, map[string]bool{}
			}
			change(found[x])
			if source != "" {
				involved[x][source] = true
			}
			if x == "" || seen[x] {
				return
			}
			seen[x] = true
			x = up[x]
		}
	}
	for _, p := range w.Places {
		count(p.Parent, func(s *Summary) {
			s.Places++
			if p.Suggested {
				s.Suggested++
			}
		}, "")
	}
	for _, t := range w.Things {
		if t.ID == Internet {
			continue
		}
		count(t.Parent, func(s *Summary) {
			if t.Source != "" {
				s.Resources++
			}
			if t.Prominence == "block" {
				s.Things++
			}
			if t.Suggested {
				s.Suggested++
			}
		}, t.Source)
	}
	for _, s := range sources { // an empty source still counts for the whole
		count("", func(*Summary) {}, s.ID)
		if s.Place != "" && slices.ContainsFunc(w.Places, func(p Place) bool { return p.ID == s.Place }) {
			count(s.Place, func(*Summary) {}, s.ID)
		}
	}
	finish := func(x string) Summary {
		s := found[x]
		if s == nil {
			return Summary{}
		}
		for src := range involved[x] {
			g := bySource[src]
			if g.Problem != "" {
				s.Unreadable++
			}
			if at := g.Graph.ReadAt; !at.IsZero() && (s.OldestRead == nil || at.Before(*s.OldestRead)) {
				s.OldestRead = &at
			}
		}
		return *s
	}
	w.Summary = finish("")
	for i := range w.Places {
		w.Places[i].Summary = finish(w.Places[i].ID)
	}
	for _, l := range w.Links {
		if l.Suggested {
			w.Summary.Suggested++
		}
	}
}

// Within keeps some parts of the world: places, or things that hold others,
// such as a network. What is outside is counted, never named.
func (w World) Within(roots []string, sources []Source) (World, bool) {
	up := w.parents()
	memo := map[string]bool{}
	for _, x := range roots {
		x = w.Now(x)
		if _, there := up[x]; there {
			memo[x] = true
		}
	}
	if len(memo) == 0 {
		return World{}, false
	}
	inside := func(y string) bool {
		var path []string
		in := false
		for z := y; z != ""; z = up[z] {
			if v, done := memo[z]; done {
				in = v
				break
			}
			memo[z] = false // ends a loop
			path = append(path, z)
		}
		for _, z := range path {
			memo[z] = in
		}
		return in
	}
	out := World{Places: []Place{}, Things: []Thing{}, Links: []Link{}, Sources: []string{}}
	touched := false
	for _, l := range w.Links {
		from, to := inside(l.From), inside(l.To)
		switch {
		case (from || l.From == Internet) && (to || l.To == Internet):
			if from || to {
				out.Links = append(out.Links, l)
				touched = touched || !from || !to
			}
		case from || to:
			out.Crossing++
		}
	}
	for _, p := range w.Places {
		if inside(p.ID) {
			if p.Parent != "" && !inside(p.Parent) {
				p.Parent = ""
			}
			out.Places = append(out.Places, p)
		}
	}
	used := map[string]bool{}
	for _, t := range w.Things {
		if t.ID == Internet && touched {
			out.Things = append(out.Things, t)
		} else if inside(t.ID) {
			if t.Parent != "" && !inside(t.Parent) {
				t.Parent = ""
			}
			if t.Owner != "" && !inside(t.Owner) {
				t.Owner = ""
			}
			out.Things = append(out.Things, t)
			used[t.Source] = true
		}
	}
	var kept []Source
	for _, s := range sources {
		if used[s.ID] || (s.Place != "" && inside(s.Place)) {
			kept = append(kept, s)
			out.Sources = append(out.Sources, s.ID)
		}
	}
	places := slices.Clone(out.Places)
	out.summarize(kept)
	for i := range out.Places { // counted with their whole content, as before
		out.Places[i].Summary = places[i].Summary
	}
	return out, true
}
