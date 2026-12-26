package opentofu

import (
	"maps"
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
}

// BuildGraph turns resources into things and links. Every resource becomes
// exactly one thing.
func BuildGraph(rs []Resource, notes []string) model.Graph {
	b := &builder{byAddr: map[string]*Resource{}, things: map[string]*model.Thing{}, links: map[model.Link]bool{}, members: map[string][]string{}}
	for i := range rs {
		b.byAddr[rs[i].Address] = &rs[i]
		b.order = append(b.order, rs[i].Address)
	}
	for _, a := range b.order {
		b.things[a] = b.thing(b.byAddr[a])
	}
	b.tiers()
	for _, a := range b.order {
		if r := b.byAddr[a]; r.Type == "aws_subnet" { // before what they contain
			if v := b.refs(r.Attrs["vpc_id"], "aws_vpc"); len(v) == 1 {
				b.things[a].Parent = v[0]
			}
		}
	}
	for _, a := range b.order {
		b.place(b.byAddr[a])
	}
	b.owners()
	b.traffic()
	b.access()

	g := model.Graph{Resources: len(rs), Things: []model.Thing{}, Links: []model.Link{}, Notes: append([]string{}, notes...), ReadAt: time.Now().UTC()}
	touched := false
	for l := range b.links {
		touched = touched || l.From == InternetID || l.To == InternetID
		g.Links = append(g.Links, l)
	}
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

func (b *builder) link(from, to, kind, label string) {
	if from != "" && to != "" && from != to {
		b.links[model.Link{From: from, To: to, Kind: kind, Label: label, Provenance: model.Declared}] = true
	}
}

// text renders a value for display. ok is false when any part is unknown.
func (b *builder) text(v any, depth int) (string, bool) {
	switch x := v.(type) {
	case string:
		ok := true
		s := refPattern.ReplaceAllStringFunc(x, func(m string) string {
			g := refPattern.FindStringSubmatch(m)
			if r := b.byAddr[g[1]]; r != nil && depth < 10 {
				if s, known := b.text(r.Attrs[g[2]], depth+1); known {
					return s
				}
			}
			ok = false
			return ""
		})
		return s, ok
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
	provider, _, _ := strings.Cut(r.Type, "_")
	t := &model.Thing{ID: r.Address, Address: r.Address, Kind: e.kind, Provider: provider, Type: r.Type, Label: e.label,
		Name: b.name(r), DataClass: e.data, Lifecycle: "declared", Prominence: e.prominence, Provenance: model.Declared,
		File: r.File, Line: r.Line, Facts: []model.Fact{}}
	if r.Lifecycle != "" {
		t.Lifecycle = r.Lifecycle
	}
	switch r.Lifecycle {
	case "create":
		t.Provenance = model.Planned
	case "present", "update", "replace", "delete":
		t.Provenance = model.Delayed // it was there when the tool last looked
	}
	for _, n := range shownOrder {
		if v, has := r.Attrs[n]; has {
			if s, ok := b.text(v, 0); ok && s != "" {
				t.Facts = append(t.Facts, model.Fact{Name: shown[n], Value: s, Provenance: r.factProvenance(n), ObservedAt: r.observed(n)})
			} else if _, unknown := v.(Unknown); unknown {
				t.Facts = append(t.Facts, model.Fact{Name: shown[n], Value: "Known when it runs", Provenance: model.Declared})
			}
		}
	}
	if z, ok := b.text(r.Attrs["availability_zone"], 0); ok {
		t.Zone = z
	} else {
		t.Zone = r.ZoneHint
	}
	return t
}

func (b *builder) name(r *Resource) string {
	for _, tags := range []string{"tags", "tags_all"} {
		if m, ok := r.Attrs[tags].(map[string]any); ok {
			if s, known := b.text(m["Name"], 0); known && s != "" {
				return s
			}
		}
	}
	for _, n := range []string{"name", "identifier", "bucket", "function_name", "cluster_identifier"} {
		if s, known := b.text(r.Attrs[n], 0); known && s != "" {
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
	if l, ok := v.([]any); ok {
		return l
	}
	if v == nil {
		return nil
	}
	return []any{v}
}

// tiers decides which subnets reach the internet, from the routes alone.
func (b *builder) tiers() {
	tableTier := map[string]string{}
	consider := func(table string, route map[string]any) {
		dest, _ := b.text(first(route, "destination_cidr_block", "cidr_block"), 0)
		if dest != "0.0.0.0/0" {
			return
		}
		switch {
		case len(b.refs(route["gateway_id"], "aws_internet_gateway")) > 0:
			tableTier[table] = "public"
		case len(b.refs(route["nat_gateway_id"], "aws_nat_gateway")) > 0 && tableTier[table] != "public":
			tableTier[table] = "private"
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_route_table":
			if tableTier[a] == "" {
				tableTier[a] = "isolated"
			}
			for _, x := range list(r.Attrs["route"]) {
				if m, ok := x.(map[string]any); ok {
					consider(a, m)
				} else {
					tableTier[a] = "unknown"
				}
			}
		case "aws_route":
			for _, t := range b.refs(r.Attrs["route_table_id"], "aws_route_table") {
				consider(t, r.Attrs)
			}
		}
	}
	for _, a := range b.order {
		if b.byAddr[a].Type == "aws_subnet" {
			b.things[a].Tier = "unknown"
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		if r.Type != "aws_route_table_association" {
			continue
		}
		for _, s := range b.refs(r.Attrs["subnet_id"], "aws_subnet") {
			for _, t := range b.refs(r.Attrs["route_table_id"], "aws_route_table") {
				b.things[s].Tier = tableTier[t]
			}
		}
	}
	names := map[string]string{"public": "Public subnet", "private": "Private subnet", "isolated": "Isolated subnet"}
	for _, a := range b.order {
		if t := b.things[a]; t.Type == "aws_subnet" && names[t.Tier] != "" {
			t.Label = names[t.Tier]
		}
	}
}

func first(m map[string]any, keys ...string) any {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil && v != "" {
			return v
		}
	}
	return nil
}

// place finds the zone that contains a resource.
func (b *builder) place(r *Resource) {
	t := b.things[r.Address]
	for _, u := range r.Uses {
		if b.byAddr[u] != nil {
			b.link(r.Address, u, "depends_on", "")
		}
	}
	if t.Prominence != block_ {
		return
	}
	subnets := map[string]bool{}
	for _, v := range r.Attrs {
		for _, s := range b.refs(v, "aws_subnet") {
			subnets[s] = true
		}
		for _, g := range b.refs(v, "aws_db_subnet_group", "aws_elasticache_subnet_group") {
			for _, s := range b.refs(b.byAddr[g].Attrs["subnet_ids"], "aws_subnet") {
				subnets[s] = true
			}
		}
	}
	keys := slices.Sorted(maps.Keys(subnets))
	switch {
	case len(keys) == 1:
		t.Parent = keys[0]
	case len(keys) > 1:
		vpcs := map[string]bool{}
		for _, s := range keys {
			b.link(r.Address, s, "attached_to", "")
			if p := b.things[s].Parent; p != "" {
				vpcs[p] = true
			}
		}
		if len(vpcs) == 1 {
			t.Parent = slices.Collect(maps.Keys(vpcs))[0]
		}
	default:
		if v := b.refs(r.Attrs["vpc_id"], "aws_vpc"); len(v) == 1 {
			t.Parent = v[0]
		}
	}
	if t.Parent != "" {
		b.link(t.Parent, r.Address, "contains", "")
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
			// No fixed owner: the visible thing that uses it, else what it uses.
			for _, c := range append(slices.Clone(usedBy[a]), r.Uses...) {
				if x := b.things[c]; x != nil && x.Prominence != detail {
					parentOf[a] = c
					break
				}
			}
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

func isFalse(v any) bool { x, ok := v.(bool); return v == nil || (ok && !x) }

// traffic follows load balancers to what they serve.
func (b *builder) traffic() {
	targets := map[string][]string{}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_lb_target_group_attachment":
			for _, g := range b.refs(r.Attrs["target_group_arn"], "aws_lb_target_group") {
				targets[g] = append(targets[g], b.refs(r.Attrs["target_id"])...)
			}
		case "aws_autoscaling_group", "aws_ecs_service":
			v := []any{r.Attrs["target_group_arns"], r.Attrs["load_balancer"]}
			for _, g := range b.refs(v, "aws_lb_target_group") {
				targets[g] = append(targets[g], a)
			}
		case "aws_autoscaling_attachment":
			for _, g := range b.refs(r.Attrs["lb_target_group_arn"], "aws_lb_target_group") {
				targets[g] = append(targets[g], b.refs(r.Attrs["autoscaling_group_name"], "aws_autoscaling_group")...)
			}
		}
	}
	balancers := []string{"aws_lb", "aws_alb", "aws_elb"}
	send := func(lb string, actions any) {
		for _, g := range b.refs(actions, "aws_lb_target_group") {
			for _, t := range targets[g] {
				port, _ := b.text(b.byAddr[g].Attrs["port"], 0)
				b.link(lb, t, "routes_to", port)
			}
		}
	}
	listenerLB := map[string]string{}
	for _, a := range b.order {
		r := b.byAddr[a]
		if slices.Contains(balancers, r.Type) && isFalse(r.Attrs["internal"]) {
			b.link(InternetID, a, "routes_to", "")
		}
		if r.Type == "aws_elb" {
			for _, t := range b.refs(r.Attrs["instances"]) {
				b.link(a, t, "routes_to", "")
			}
		}
		if r.Type == "aws_lb_listener" {
			for _, lb := range b.refs(r.Attrs["load_balancer_arn"], balancers...) {
				listenerLB[a] = lb
				send(lb, r.Attrs["default_action"])
			}
		}
	}
	for _, a := range b.order {
		if r := b.byAddr[a]; r.Type == "aws_lb_listener_rule" {
			for _, l := range b.refs(r.Attrs["listener_arn"], "aws_lb_listener") {
				if listenerLB[l] != "" {
					send(listenerLB[l], r.Attrs["action"])
				}
			}
		}
	}
}

func (b *builder) ports(m map[string]any) string {
	proto, _ := b.text(first(m, "protocol", "ip_protocol"), 0)
	if proto == "-1" || proto == "all" {
		return "every port"
	}
	from, ok1 := b.text(m["from_port"], 0)
	to, ok2 := b.text(m["to_port"], 0)
	switch {
	case !ok1 || !ok2:
		return "port not known"
	case from == to:
		return from
	}
	return from + "-" + to
}

// access reads security groups to say who may reach what.
func (b *builder) access() {
	for _, a := range b.order {
		r := b.byAddr[a]
		if b.things[a].Prominence != block_ || r.Type == "aws_security_group" {
			continue
		}
		for _, sg := range b.refs(r.Attrs, "aws_security_group") {
			b.members[sg] = append(b.members[sg], a)
		}
	}
	allow := func(to string, rule map[string]any) {
		port := b.ports(rule)
		var from []string
		for _, k := range []string{"security_groups", "source_security_group_id", "referenced_security_group_id"} {
			for _, sg := range b.refs(rule[k], "aws_security_group") {
				from = append(from, b.members[sg]...)
			}
		}
		if self, _ := rule["self"].(bool); self {
			from = append(from, b.members[to]...)
		}
		for _, k := range []string{"cidr_blocks", "ipv6_cidr_blocks", "cidr_ipv4", "cidr_ipv6"} {
			for _, c := range list(rule[k]) {
				if s, _ := b.text(c, 0); s == "0.0.0.0/0" || s == "::/0" {
					from = append(from, InternetID)
				}
			}
		}
		for _, f := range from {
			for _, t := range b.members[to] {
				b.link(f, t, "allows", port)
			}
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_security_group":
			for _, x := range list(r.Attrs["ingress"]) {
				if m, ok := x.(map[string]any); ok {
					allow(a, m)
				}
			}
		case "aws_security_group_rule", "aws_vpc_security_group_ingress_rule":
			if typ, _ := r.Attrs["type"].(string); r.Type == "aws_security_group_rule" && typ != "ingress" {
				continue
			}
			for _, to := range b.refs(r.Attrs["security_group_id"], "aws_security_group") {
				allow(to, r.Attrs)
			}
		}
	}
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
