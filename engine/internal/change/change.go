// Package change works out what a change would do before anyone says yes to it.
// It changes nothing and names no provider.
package change

import (
	"fmt"
	"slices"
	"strconv"

	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

// Known is a fact that a change gives to a thing. An empty value removes it.
type Known struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// Operation is one part of a proposed change. Ref is a short name for what it
// adds, that later operations can use as an id.
type Operation struct {
	Do       string  `json:"do"` // add, change or remove
	Ref      string  `json:"ref,omitempty"`
	ID       string  `json:"id,omitempty"` // of what is changed or removed
	Sort     string  `json:"sort,omitempty"`
	Kind     string  `json:"kind,omitempty"`
	Type     string  `json:"type,omitempty"` // of resource, as the tool of its provider names it
	Name     string  `json:"name,omitempty"`
	Provider string  `json:"provider,omitempty"`
	Parent   string  `json:"parent,omitempty"`
	From     string  `json:"from,omitempty"`
	To       string  `json:"to,omitempty"`
	Facts    []Known `json:"facts,omitempty"`
}

// Certainty of an effect: worked out by the tool that would do it, estimated
// from what Infrarium knows, or unknown.
const (
	Calculated = "calculated"
	Estimated  = "estimated"
	Unknown    = "unknown"
)

type Effect struct {
	ID        string `json:"id"`
	Does      string `json:"does"` // create, update, replace or delete
	Certainty string `json:"certainty"`
}

// Hit is something the change does to what it does not name, or a stop of what
// it does.
type Hit struct {
	ID    string `json:"id"`
	What  string `json:"what"`            // stops, may_stop, loses, waits, unreached or unprotected
	About string `json:"about,omitempty"` // the thing it comes from
}

type Preview struct {
	World   world.World  // with what is added and what goes away, each marked
	Effects []Effect     // in the order they would happen
	Hits    []Hit        // the worst first
	Opens   []world.Link // new ways in from the internet
	// AccessUnclear: rules change, and what they let in now and after was not compared.
	AccessUnclear bool
	Lost          []string // things whose data goes away
	DataUnclear   bool
}

// Gone is an element that a proposal needs and that is not there.
type Gone struct{ ID string }

func (g Gone) Error() string { return "nothing has the id " + g.ID }

// Exists says whether a thing is there before, or after, the change.
func Exists(t model.Thing, after bool) bool {
	if after {
		return t.Lifecycle != "delete"
	}
	return t.Lifecycle != "create"
}

// Before gives a thing as it is before its change.
func Before(t model.Thing) model.Thing {
	facts := []model.Fact{}
	was := map[string]bool{}
	for _, f := range t.Was {
		if f.Value != "" { // empty is not known
			facts = append(facts, f)
		}
		was[f.Name] = true
	}
	for _, f := range t.Facts {
		if !was[f.Name] && (t.Lifecycle != "update" && t.Lifecycle != "replace" || f.Provenance != model.Planned && f.Provenance != model.Estimated) {
			facts = append(facts, f)
		}
	}
	t.Facts, t.Was = facts, nil
	return t
}

// Side keeps the world as it is before or after a change.
func Side(w world.World, after bool) world.World {
	out := w
	out.Things, out.Links = []world.Thing{}, []world.Link{}
	there := map[string]bool{}
	for _, p := range w.Places {
		there[p.ID] = true
	}
	for _, t := range w.Things {
		if !Exists(t.Thing, after) {
			continue
		}
		if !after {
			t.Thing = Before(t.Thing)
		}
		there[t.ID] = true
		out.Things = append(out.Things, t)
	}
	for _, l := range w.Links {
		if there[l.From] && there[l.To] && (l.Change != "cut" || !after) && (l.Change != "added" || after) {
			out.Links = append(out.Links, l)
		}
	}
	return out
}

func copyOf(w world.World) world.World {
	w.Places, w.Things, w.Links = slices.Clone(w.Places), slices.Clone(w.Things), slices.Clone(w.Links)
	for i := range w.Things {
		w.Things[i].Facts = slices.Clone(w.Things[i].Facts)
	}
	return w
}

// About gives the words for a type of resource, and whether it is understood.
type About func(typ string) (model.Thing, bool)

// Propose applies operations to a copy of the world. id starts the ids of what
// is added.
func Propose(before world.World, id string, ops []Operation, about About) (Preview, error) {
	w := Side(copyOf(before), false)
	places, things := map[string]int{}, map[string]int{}
	for i, p := range w.Places {
		places[p.ID] = i
	}
	for i := range w.Things { // only this change is shown, not what code would do
		if w.Things[i].Lifecycle != "found" {
			w.Things[i].Lifecycle = "declared"
		}
		things[w.Things[i].ID] = i
	}
	p := Preview{Effects: []Effect{}}
	refs := map[string]string{}
	find := func(x string) string {
		if y, ok := refs[x]; ok {
			return y
		}
		return x
	}
	at := func(list map[string]int, x string) int {
		if i, ok := list[x]; ok {
			return i
		}
		return -1
	}
	place := func(x string) int { return at(places, x) }
	thing := func(x string) int { return at(things, x) }
	there := func(x string) bool { return place(x) >= 0 || thing(x) >= 0 }
	effects := map[string]int{}
	does := func(x string) string {
		if i, ok := effects[x]; ok {
			return p.Effects[i].Does
		}
		return ""
	}
	effect := func(x, does, certainty string) {
		if i, ok := effects[x]; ok {
			if does == "delete" {
				p.Effects[i].Does = does
			}
			if certainty == Unknown {
				p.Effects[i].Certainty = Unknown
			}
			return
		}
		effects[x] = len(p.Effects)
		p.Effects = append(p.Effects, Effect{x, does, certainty})
	}
	for n, o := range ops {
		for _, x := range []string{o.ID, o.Parent, o.From, o.To} {
			if does(find(x)) == "delete" {
				return p, fmt.Errorf("%s is removed by the same change, and used after", x)
			}
		}
		parent := find(o.Parent)
		if parent != "" && parent != "top" && !there(parent) {
			return p, Gone{o.Parent}
		}
		if parent == "top" {
			parent = ""
		}
		switch o.Do {
		case "add":
			x := fmt.Sprintf("%s:%d", id, n+1)
			if o.Ref != "" {
				if refs[o.Ref] != "" || there(o.Ref) {
					return p, fmt.Errorf("the ref %s is used twice", o.Ref)
				}
				refs[o.Ref] = x
			}
			switch o.Sort {
			case "place":
				w.Places = append(w.Places, world.Place{Place: model.Place{ID: x, Parent: parent, Kind: o.Kind, Name: o.Name, Provider: o.Provider, Origin: "hand"}})
				places[x] = len(w.Places) - 1
				effect(x, "create", Estimated)
			case "thing":
				t := model.Thing{Kind: o.Kind, Label: o.Kind, DataClass: "unknown", Prominence: "block"}
				sure := Estimated
				if o.Type != "" {
					known := false
					if t, known = about(o.Type); !known {
						sure = Unknown
					}
				} else if o.Kind == "other" {
					sure = Unknown
				}
				if o.Provider != "" {
					t.Provider = o.Provider
				}
				t.ID, t.Parent, t.Name, t.Lifecycle, t.Provenance, t.Facts = x, parent, o.Name, "create", model.Estimated, []model.Fact{}
				give(&t, o.Facts)
				w.Things = append(w.Things, world.Thing{Thing: t, Origin: "hand"})
				things[x] = len(w.Things) - 1
				effect(x, "create", sure)
			case "link":
				from, to := find(o.From), find(o.To)
				for _, end := range [][2]string{{from, o.From}, {to, o.To}} {
					if end[0] == world.Internet && !there(end[0]) {
						w.Things = append(w.Things, world.Thing{Origin: "hand", Thing: model.Thing{ID: world.Internet, Kind: "network", Label: "Everyone outside", Name: "Internet",
							DataClass: "stateless", Lifecycle: "declared", Prominence: "block", Provenance: model.Declared, Facts: []model.Fact{}}})
						things[world.Internet] = len(w.Things) - 1
					} else if !there(end[0]) {
						return p, Gone{end[1]}
					}
				}
				w.Links = append(w.Links, world.Link{ID: x, Origin: "hand", Change: "added", Link: model.Link{From: from, To: to, Kind: o.Kind, Label: o.Name, Provenance: model.Estimated}})
				effect(x, "create", Estimated)
			}
		case "change":
			x := find(o.ID)
			if o.Parent != "" && (parent == x || slices.Contains(w.Above(parent), x)) {
				return p, fmt.Errorf("%s cannot be moved inside itself", o.ID)
			}
			if i := place(x); i >= 0 {
				sure := Estimated
				if o.Name != "" {
					w.Places[i].Name = o.Name
				}
				if o.Parent != "" {
					if parent != w.Places[i].Parent && does(x) != "create" { // what it holds may have to be made again
						sure, p.DataUnclear = Unknown, true
					}
					w.Places[i].Parent = parent
				}
				effect(x, "update", sure)
				continue
			}
			i := thing(x)
			if i < 0 || x == world.Internet {
				return p, Gone{o.ID}
			}
			t := &w.Things[i]
			if o.Name != "" {
				t.Name = o.Name
			}
			sure, risky := Estimated, false
			if o.Parent != "" {
				if parent != t.Parent {
					sure = Unknown
				}
				t.Parent = parent
			}
			was := slices.Clone(t.Facts)
			give(&t.Thing, o.Facts)
			if t.Lifecycle != "create" {
				t.Lifecycle = "update"
				for _, f := range o.Facts {
					old := model.Fact{Name: f.Name, Provenance: model.Declared} // not known until now
					if j := slices.IndexFunc(was, func(k model.Fact) bool { return k.Name == f.Name }); j >= 0 {
						old = was[j]
					}
					if old.Value == f.Value {
						continue
					}
					if !slices.ContainsFunc(t.Was, func(k model.Fact) bool { return k.Name == f.Name }) {
						t.Was = append(t.Was, old)
					}
					risky = risky || f.Name == "Engine" || f.Name == "Storage (GB)" && !more(old.Value, f.Value)
					if !slices.Contains(quiet, f.Name) && !slices.Contains(stopping, f.Name) {
						sure = Unknown
					}
				}
				if (sure == Unknown || risky) && t.DataClass != "stateless" || sure == Unknown && slices.ContainsFunc(below(w, x), func(y string) bool {
					i := thing(y)
					return i >= 0 && w.Things[i].DataClass != "stateless"
				}) {
					p.DataUnclear = true
				}
				effect(x, "update", sure)
			}
		case "remove":
			x := find(o.ID)
			cut := ""
			for i := range w.Links { // between two things there may be several, one for each port
				l := &w.Links[i]
				if l.Change == "cut" || !(l.ID != "" && l.ID == x || x == "" && l.From == find(o.From) && l.To == find(o.To)) {
					continue
				}
				if l.Change == "added" {
					return p, fmt.Errorf("%s is added by the same change", o.ID+o.From)
				}
				if l.ID == "" {
					l.ID = fmt.Sprintf("%s:%d", id, n+1)
				}
				if l.Change = "cut"; cut == "" {
					cut = l.ID
				}
			}
			if cut != "" {
				effect(cut, "delete", Estimated)
				continue
			}
			if !there(x) || x == world.Internet {
				return p, Gone{o.ID + o.From}
			}
			for _, y := range append([]string{x}, below(w, x)...) { // what it holds goes with it
				if does(y) == "create" {
					return p, fmt.Errorf("%s is or holds something added by the same change", o.ID)
				}
				if i := thing(y); i >= 0 {
					w.Things[i].Lifecycle = "delete"
				}
				effect(y, "delete", Estimated)
			}
		default:
			return p, fmt.Errorf("%q is not something a change can do", o.Do)
		}
	}
	// What is not known may as well open something.
	p.AccessUnclear = slices.ContainsFunc(p.Effects, func(e Effect) bool { return e.Certainty == Unknown })
	p.World = w
	p.consequences()
	return p, nil
}

// Compared reads the same from what a tool worked out: its plan is already in
// the lifecycle of each thing of that source.
func Compared(w world.World, source string) Preview {
	w = copyOf(w)
	p := Preview{Effects: []Effect{}}
	for i := range w.Things {
		if t := &w.Things[i]; t.Source != source && t.Lifecycle != "create" {
			t.Thing, t.Lifecycle = Before(t.Thing), "declared"
		}
	}
	// What another source would create is not there, before or after.
	w.Things = slices.DeleteFunc(w.Things, func(t world.Thing) bool { return t.Source != source && t.Lifecycle == "create" })
	for _, does := range []string{"create", "update", "replace", "delete"} {
		for _, t := range w.Things {
			if t.Source == source && t.Lifecycle == does {
				p.Effects = append(p.Effects, Effect{t.ID, does, Calculated})
			}
		}
	}
	p.World = w
	p.consequences()
	return p
}

func below(w world.World, x string) []string {
	holds := map[string][]string{}
	for _, p := range w.Places {
		holds[p.Parent] = append(holds[p.Parent], p.ID)
	}
	for _, t := range w.Things {
		holds[t.Parent] = append(holds[t.Parent], t.ID)
	}
	var out []string
	gone := map[string]bool{x: true}
	for next := []string{x}; len(next) > 0; next = next[1:] {
		for _, y := range holds[next[0]] {
			if !gone[y] {
				gone[y] = true
				out, next = append(out, y), append(next, y)
			}
		}
	}
	for _, t := range w.Things {
		if gone[t.Owner] && !gone[t.ID] {
			out = append(out, t.ID)
		}
	}
	return out
}

// What changes without a stop, and what usually needs one.
var (
	kept     = "Backups kept (days)"
	quiet    = []string{"Wanted", "Minimum", "Maximum", "Storage (GB)", "Standby copy", kept, "Deletion protection", "Skips final backup"}
	stopping = []string{"Size", "Engine", "Version", "Disk type", "Nodes"}
)

// more says whether a disk grows, the only way it does so without being made again.
func more(was, is string) bool {
	a, err := strconv.ParseFloat(was, 64)
	b, wrong := strconv.ParseFloat(is, 64)
	return err == nil && wrong == nil && b >= a
}

func give(t *model.Thing, facts []Known) {
	for _, f := range facts {
		i := slices.IndexFunc(t.Facts, func(k model.Fact) bool { return k.Name == f.Name })
		n := model.Fact{Name: f.Name, Value: f.Value, Provenance: model.Estimated}
		switch {
		case f.Value == "" && i >= 0:
			t.Facts = slices.Delete(t.Facts, i, i+1)
		case f.Value == "":
		case i >= 0:
			t.Facts[i] = n
		default:
			t.Facts = append(t.Facts, n)
		}
		if f.Name == "Zone" {
			t.Zone = f.Value
		}
	}
}

func open(t model.Thing) bool {
	return slices.ContainsFunc(t.Facts, func(f model.Fact) bool { return f.Name == model.OpenToInternet && f.Value == "Yes" })
}

// consequences reads what the change means for the rest, from the links alone.
func (p *Preview) consequences() {
	w := &p.World
	p.Hits, p.Opens, p.Lost = []Hit{}, []world.Link{}, []string{}
	things := map[string]world.Thing{}
	for _, t := range w.Things {
		things[t.ID] = t
	}
	does := func(x string) string {
		switch l := things[x].Lifecycle; l {
		case "create", "update", "replace", "delete":
			return l
		}
		return ""
	}
	stops := func(t world.Thing) bool {
		return (t.Kind == "compute" || t.Kind == "database") && slices.ContainsFunc(t.Was, func(f model.Fact) bool { return slices.Contains(stopping, f.Name) })
	}
	// A rule made for what already exists: which of its links are new is not known.
	existed := slices.ContainsFunc(w.Things, func(t world.Thing) bool {
		return t.ID != world.Internet && t.Prominence == "block" && t.Lifecycle != "create"
	})
	found := map[string][]Hit{}
	hit := func(x, what, about string) {
		if t := things[x]; t.Prominence == "block" && x != world.Internet {
			found[what] = append(found[what], Hit{x, what, about})
		}
	}
	for _, t := range w.Things {
		switch does(t.ID) {
		case "replace":
			if t.Kind != "policy" && t.Kind != "identity" {
				hit(t.ID, "stops", "")
			}
		case "update":
			if stops(t) {
				hit(t.ID, "may_stop", "")
			}
			if fact(t.Thing, kept) == "0" && slices.ContainsFunc(t.Was, func(f model.Fact) bool { return f.Name == kept && f.Value != "0" }) {
				hit(t.ID, "unprotected", "")
			}
		}
		if does(t.ID) != "" && (t.Kind == "policy" || t.Kind == "network" && t.Prominence == "detail") && (does(t.ID) != "create" || existed && does(t.Owner) != "create") {
			p.AccessUnclear = true
		}
		if d := does(t.ID); d == "delete" || d == "replace" {
			switch {
			case t.Prominence != "block":
			case t.DataClass == "stateful" || t.DataClass == "unknown" && (t.Kind == "database" || t.Kind == "storage"):
				p.Lost = append(p.Lost, t.ID)
			case t.DataClass == "unknown":
				p.DataUnclear = true
			}
		}
		if does(t.ID) != "delete" && does(t.ID) != "" && open(t.Thing) && !(does(t.ID) != "create" && open(Before(t.Thing))) {
			p.Opens = append(p.Opens, world.Link{Origin: t.Origin, Change: "added", Link: model.Link{From: world.Internet, To: t.ID, Kind: "allows", Provenance: t.Provenance}})
		}
	}
	for i := range w.Links {
		l := &w.Links[i]
		from, to := does(l.From), does(l.To)
		if l.Change == "" && (from == "delete" || to == "delete") {
			l.Change = "cut"
		}
		if l.Change == "" && (from == "create" || to == "create") {
			l.Change = "added"
		}
		if l.Change == "added" && l.From == world.Internet {
			p.Opens = append(p.Opens, *l)
		}
		uses := slices.Contains([]string{"depends_on", "connects", "routes_to", "allows"}, l.Kind)
		block := things[l.To].Prominence == "block" && things[l.From].Prominence == "block"
		switch {
		case !block:
		case l.Change == "cut":
			if uses && from == "" {
				hit(l.From, "loses", l.To)
			}
			if to == "" && (l.Kind == "routes_to" || l.Kind == "connects") {
				hit(l.To, map[string]string{"routes_to": "unreached", "connects": "loses"}[l.Kind], l.From)
			}
			if to == "" && l.Kind == "backs_up" {
				hit(l.To, "unprotected", l.From)
			}
		case uses && from == "" && (to == "replace" || to == "update" && stops(things[l.To])):
			hit(l.From, "waits", l.To)
		}
	}
	told := map[string]bool{}
	for _, what := range []string{"loses", "stops", "unreached", "unprotected", "waits", "may_stop"} {
		for _, h := range found[what] {
			if !told[h.ID] {
				told[h.ID] = true
				p.Hits = append(p.Hits, h)
			}
		}
	}
	w.Recount(nil)
}
