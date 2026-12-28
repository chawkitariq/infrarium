package opentofu

import (
	"fmt"
	"maps"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// InternetID is the one thing in a scene that no code declares.
const InternetID = "internet"

type builder struct {
	byAddr  map[string]*Resource
	things  map[string]*model.Thing
	links   map[model.Link]bool
	order   []string
	members map[string][]string // security group -> things using it
	notes   map[string]bool
	toward  []model.Toward
}

// BuildGraph turns resources into things and links. Every resource becomes
// exactly one thing.
func BuildGraph(rs []Resource, notes []string) model.Graph {
	rs = slices.Clone(rs)
	b := &builder{byAddr: map[string]*Resource{}, things: map[string]*model.Thing{}, links: map[model.Link]bool{}, members: map[string][]string{}, notes: map[string]bool{}}
	for _, n := range notes {
		b.notes[n] = true
	}
	for i := range rs {
		b.byAddr[rs[i].Address] = &rs[i]
		b.order = append(b.order, rs[i].Address)
	}
	for _, a := range b.order {
		b.things[a] = b.thing(b.byAddr[a])
	}
	for _, d := range dialects {
		if d.zones != nil {
			d.zones(b) // before what they contain
		}
	}
	for _, a := range b.order {
		b.place(b.byAddr[a])
	}
	b.owners()
	for _, d := range dialects {
		for _, read := range []func(*builder){d.traffic, d.access} {
			if read != nil {
				read(b)
			}
		}
	}

	g := model.Graph{Resources: len(rs), Things: []model.Thing{}, Links: []model.Link{}, Notes: slices.AppendSeq([]string{}, maps.Keys(b.notes)), ReadAt: time.Now().UTC(), Toward: b.toward}
	touched := false
	for l := range b.links {
		touched = touched || l.From == InternetID || l.To == InternetID
		g.Links = append(g.Links, l)
	}
	slices.Sort(g.Notes)
	slices.SortFunc(g.Links, func(x, y model.Link) int {
		return strings.Compare(x.From+"\x00"+x.To+"\x00"+x.Kind+x.Label, y.From+"\x00"+y.To+"\x00"+y.Kind+y.Label)
	})
	if touched {
		g.Things = append(g.Things, model.Thing{ID: InternetID, Kind: "network", Label: "Everyone outside", Name: "Internet",
			DataClass: "stateless", Lifecycle: "declared", Prominence: block_, Provenance: model.Declared, Facts: []model.Fact{}})
	}
	for _, a := range b.order {
		g.Things = append(g.Things, *b.things[a])
	}
	return g
}

func (b *builder) note(format string, a ...any) { b.notes[fmt.Sprintf(format, a...)] = true }

func (b *builder) link(from, to, kind, label string) {
	if from != "" && to != "" && from != to {
		b.links[model.Link{From: from, To: to, Kind: kind, Label: label, Provenance: model.Declared}] = true
	}
}

// serves draws what answers for something. When it is an address that nothing
// here has, it may be in another account, or another cloud.
func (b *builder) serves(from string, to any, label string) {
	found := b.refs(to)
	if s, ok := b.text(to); ok && len(found) == 0 && public(s) {
		b.toward = append(b.toward, model.Toward{From: from, To: strings.ToLower(strings.TrimSuffix(s, ".")), Label: label})
	}
	for _, t := range found {
		if b.things[t].Prominence == block_ {
			b.link(from, t, "routes_to", label)
		}
	}
}

// text renders a value for display. ok is false when any part is unknown.
func (b *builder) text(v any) (string, bool) {
	switch x := v.(type) {
	case Linked:
		return b.text(x.Value)
	case string:
		return x, true
	case bool:
		if x {
			return "Yes", true
		}
		return "No", true
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64), true
	}
	return "", false
}

func (b *builder) thing(r *Resource) *model.Thing {
	e := lookup(r.Type)
	provider, location := locate(r)
	t := &model.Thing{ID: r.Address, Address: r.Address, Kind: e.kind, Provider: provider, Type: r.Type, Label: e.label,
		Name: b.name(r), DataClass: e.data, Lifecycle: "declared", Prominence: e.prominence, Provenance: model.Declared, Location: location, Real: r.Real,
		File: r.File, Line: r.Line, Facts: []model.Fact{}}
	if r.Lifecycle != "" {
		t.Lifecycle = r.Lifecycle
	}
	switch r.Lifecycle {
	case "create":
		t.Provenance = model.Planned
	case "present", "found", "update", "replace", "delete":
		t.Provenance = model.Delayed // it was there when the tool last looked
	}
	for _, n := range shownOrder {
		if s, ok := b.text(r.Before[n]); ok && s != "" {
			t.Was = append(t.Was, model.Fact{Name: shown[n], Value: s, Provenance: model.Delayed, ObservedAt: r.Observed})
		}
		if v, has := r.Attrs[n]; has {
			if s, ok := b.text(v); ok && s != "" {
				t.Facts = append(t.Facts, model.Fact{Name: shown[n], Value: s, Provenance: r.factProvenance(n), ObservedAt: r.observed(n)})
			} else if _, unknown := bare(v).(Unknown); unknown {
				t.Facts = append(t.Facts, model.Fact{Name: shown[n], Value: "Known when it runs", Provenance: model.Declared})
			}
		}
	}
	if z, ok := b.text(r.Attrs["availability_zone"]); ok {
		t.Zone = z
	} else {
		t.Zone = r.ZoneHint
	}
	return t
}

func (b *builder) name(r *Resource) string {
	for _, tags := range []string{"tags", "tags_all"} {
		if m, ok := bare(r.Attrs[tags]).(map[string]any); ok {
			if s, known := b.text(m["Name"]); known && s != "" {
				return s
			}
		}
	}
	for _, n := range []string{"name", "identifier", "bucket", "function_name", "cluster_identifier", "script_name", "title", "zone"} {
		if s, known := b.text(r.Attrs[n]); known && s != "" {
			return s
		}
	}
	name := r.Name
	if name == "main" || name == "this" || name == "default" {
		name = lookup(r.Type).label
	}
	if i := strings.LastIndex(r.Address, "["); i > 0 && strings.HasSuffix(r.Address, "]") {
		key := strings.Trim(r.Address[i:], `[]"`)
		if n, err := strconv.Atoi(key); err == nil {
			key = strconv.Itoa(n + 1)
		}
		name += " " + key
	}
	return human(name, "")
}

// refs lists the resources of the given types that a value points to.
func (b *builder) refs(v any, types ...string) []string {
	found := map[string]bool{}
	collectRefs(v, found)
	var out []string
	for a := range found {
		if r := b.byAddr[a]; r != nil && (len(types) == 0 || slices.Contains(types, r.Type)) {
			out = append(out, a)
		}
	}
	slices.Sort(out)
	return out
}

func list(v any) []any {
	if l, ok := v.(Linked); ok {
		if in, ok := l.Value.([]any); ok {
			return in
		}
	}
	if l, ok := v.([]any); ok {
		return l
	}
	if v == nil {
		return nil
	}
	return []any{v}
}

func first(m map[string]any, keys ...string) any {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil && v != "" {
			return v
		}
	}
	return nil
}

// everyone says whether a range is, or nearly is, the whole internet.
func everyone(cidr string) bool {
	p, err := netip.ParsePrefix(cidr)
	return err == nil && p.Bits() <= 1
}

// place finds the zone that contains a resource. Which zones it uses is said
// by the dialect of its provider.
func (b *builder) place(r *Resource) {
	t := b.things[r.Address]
	for _, u := range r.Uses {
		if b.byAddr[u] != nil {
			b.link(r.Address, u, "depends_on", "")
		}
	}
	d := dialectOf(r.Type)
	if t.Prominence != block_ || d == nil || d.networkOf == nil {
		return
	}
	subnets, network, expected := d.networkOf(b, r)
	switch {
	case len(subnets) == 1:
		t.Parent = subnets[0]
	case len(subnets) > 1:
		networks := map[string]bool{}
		for _, s := range subnets {
			b.link(r.Address, s, "attached_to", "")
			if p := b.things[s].Parent; p != "" {
				networks[p] = true
			}
		}
		if len(networks) == 1 {
			t.Parent = slices.Collect(maps.Keys(networks))[0]
		}
	default:
		t.Parent = network
	}
	if t.Parent == "" && expected {
		t.Tier = "unknown"
		b.note("%s: the network it is in is not known from the files.", r.Address)
	}
	if t.Parent != "" {
		b.link(t.Parent, r.Address, "contains", "")
	}
}

// rule says who may reach the members of a group, in words common to all
// providers.
type rule struct {
	origin  string   // the resource that says so
	port    string   // "443", "1-1024", "every port" or "port not known"
	from    []string // things
	ranges  []string // addresses or named networks, as written
	unclear bool
}

// allow draws a rule for the things it protects.
func (b *builder) allow(members []string, r rule) {
	from := slices.Clone(r.from)
	for _, s := range r.ranges {
		if everyone(s) {
			from = append(from, InternetID)
			continue
		}
		for _, t := range members {
			f := model.Fact{Name: model.AlsoOpenTo, Value: s + " on " + portName(r.port), Provenance: b.things[r.origin].Provenance}
			if x := b.things[t]; !slices.Contains(x.Facts, f) {
				x.Facts = append(x.Facts, f)
			}
		}
	}
	if r.unclear {
		b.note("%s: who may use %s is not fully known from the files.", r.origin, portName(r.port))
	}
	n := 0
	for _, f := range from {
		for _, t := range members {
			if n++; n > maxPairs {
				b.note("%s connects more than %d pairs. Only the first are drawn.", r.origin, maxPairs)
				return
			}
			b.link(f, t, "allows", r.port)
		}
	}
}

// owners attaches each detail to a visible thing, following chains such as
// listener rule -> listener -> load balancer.
func (b *builder) owners() {
	parentOf := map[string]string{}
	usedBy := map[string][]string{}
	for _, a := range b.order {
		for _, u := range b.byAddr[a].Uses {
			usedBy[u] = append(usedBy[u], a)
		}
	}
	for _, a := range b.order {
		if b.things[a].Prominence != detail {
			continue
		}
		r := b.byAddr[a]
		for _, attr := range lookup(r.Type).owner {
			if x := b.refs(r.Attrs[attr]); len(x) > 0 {
				parentOf[a] = x[0]
				break
			}
		}
		if parentOf[a] == "" {
			parentOf[a] = b.nearest(a, usedBy)
		}
	}
	for _, a := range b.order {
		if b.things[a].Prominence != detail {
			continue
		}
		at, seen := parentOf[a], map[string]bool{a: true}
		for at != "" && !seen[at] && b.things[at] != nil && b.things[at].Prominence == detail {
			seen[at] = true
			at = parentOf[at]
		}
		if at != "" && b.things[at] != nil && b.things[at].Prominence != detail {
			b.things[a].Owner = at
		} else {
			// Nothing visible to attach it to, so it must be visible itself.
			b.things[a].Prominence = block_
		}
	}
}

// nearest finds the visible thing that uses a, else what a uses, else the
// closest one through other details. It never passes through what only groups
// others, because that would tie strangers together.
func (b *builder) nearest(a string, usedBy map[string][]string) string {
	seen, ring := map[string]bool{a: true}, []string{a}
	for range 4 {
		var next []string
		for _, x := range ring {
			for _, c := range append(slices.Clone(usedBy[x]), b.byAddr[x].Uses...) {
				t := b.things[c]
				if t == nil || seen[c] {
					continue
				}
				seen[c] = true
				if t.Prominence != detail {
					return c
				}
				if t.Kind != "other" {
					next = append(next, c)
				}
			}
		}
		ring = next
	}
	return ""
}

func isFalse(v any) bool { x, ok := bare(v).(bool); return v == nil || (ok && !x) }

// Drawing every pair of a large group helps nobody and costs a lot.
const maxPairs = 400

func portName(port string) string {
	if port == "" || strings.HasPrefix(port, "every") {
		return "every port"
	}
	return strings.Replace("port "+port, "port port", "a port that is", 1)
}

func hasUnknown(v any) bool {
	switch x := v.(type) {
	case Unknown:
		return true
	case Linked:
		return hasUnknown(x.Value)
	case []any:
		return slices.ContainsFunc(x, hasUnknown)
	case map[string]any:
		for _, e := range x {
			if hasUnknown(e) {
				return true
			}
		}
	}
	return false
}

func (u Unknown) String() string { return "unknown" }

// factProvenance: a value counts as observed only when the comparison found it
// in reality and the code is not about to change it.
func (r *Resource) factProvenance(attr string) model.Provenance {
	switch {
	case r.Observed != nil && !r.Changing[attr]:
		return model.Delayed
	case r.Lifecycle == "create" || r.Changing[attr]:
		return model.Planned
	}
	return model.Declared
}

func (r *Resource) observed(attr string) *time.Time {
	if r.Changing[attr] {
		return nil
	}
	return r.Observed
}

// Uncertain says whether a note means that a way in may be missing from the graph.
func Uncertain(note string) bool {
	for _, x := range []string{" known", "could not be read", "comes from elsewhere", "contains itself", "Only the first", "Only what both", "may close it", "not in the comparison"} {
		if strings.Contains(note, x) {
			return true
		}
	}
	return false
}
