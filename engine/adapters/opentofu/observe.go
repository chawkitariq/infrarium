package opentofu

import (
	"cmp"
	"net/netip"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Found is something that was read from an account, in the words of its
// resource type, so that it is drawn, priced and later written in code like
// any other. Values only holds what the reader asked for by name.
type Found struct {
	Type, ID string
	Region   string
	// Also lists other names of it that something else may use: its ARN, its
	// address on the internet.
	Also   []string
	Values map[string]any
	Import string // how a tool for code asks for it, when that is not its ID
	Owner  string // what makes and removes it by itself
	// Implied is how things are by default, such as the main route table of a
	// subnet. It helps to understand the rest and is not drawn.
	Implied bool
}

// Reading is what was found in an account. Lacks names what could not be read:
// that something is not in Found says nothing about those.
type Reading struct {
	Found        []Found
	Notes, Lacks []string
}

// Observe draws what exists in an account.
func Observe(account string, got Reading, now time.Time) model.Graph {
	found := got.Found
	ids, answers, real, from, owner := map[string]Linked{}, map[string][]string{}, map[string]string{}, map[string]string{}, map[string]string{}
	address := func(f Found) string {
		a := f.Type + "." + f.ID
		if f.Region != "" { // the same name may exist in two regions
			a += "@" + f.Region
		}
		return a
	}
	for _, f := range found {
		for _, x := range append([]string{f.ID}, f.Also...) {
			if x == "" || f.Implied {
				continue
			}
			l := Linked{To: []string{address(f)}, Value: Unknown{}}
			ids[f.Region+" "+f.Type+" "+x] = l
			if strings.HasPrefix(x, "arn:") {
				ids[" "+f.Type+" "+x] = l
			}
			if public(x) {
				ids["  "+strings.ToLower(x)] = l
				answers[address(f)] = append(answers[address(f)], strings.ToLower(x))
			}
		}
	}
	var rs []Resource
	implied := map[string]bool{}
	for _, f := range found {
		r := Resource{Address: address(f), Type: f.Type, Name: f.ID, Region: f.Region, Account: account, Attrs: map[string]any{}, Lifecycle: "found", Observed: &now}
		for k, v := range f.Values {
			if v != nil {
				r.Attrs[k] = connect(k, v, f.Region, ids)
			}
		}
		uses := map[string]bool{}
		collectRefs(r.Attrs, uses)
		delete(uses, r.Address)
		for u := range uses {
			r.Uses = append(r.Uses, u)
		}
		slices.Sort(r.Uses)
		implied[r.Address], real[r.Address] = f.Implied, realID(f.Type, f.ID, arn(f.Also), word(f.Values["account_id"]))
		from[r.Address], owner[r.Address] = cmp.Or(f.Import, f.ID), f.Owner
		rs = append(rs, r)
	}
	g := BuildGraph(rs, got.Notes)
	g.ReadAt, g.Lacks = now.UTC(), got.Lacks
	g.Things = slices.DeleteFunc(g.Things, func(t model.Thing) bool { return implied[t.ID] })
	g.Links = slices.DeleteFunc(g.Links, func(l model.Link) bool { return implied[l.From] || implied[l.To] })
	for i := range g.Things {
		t := &g.Things[i]
		t.Address, t.Real, t.Answers, t.Import, t.MadeBy = "", real[t.ID], answers[t.ID], from[t.ID], owner[t.ID]
		if t.ID != InternetID {
			t.Provenance = model.Delayed
		}
	}
	for i := range g.Links {
		g.Links[i].Provenance = model.Delayed
	}
	g.Resources = 0
	for _, f := range found {
		if !f.Implied {
			g.Resources++
		}
	}
	return g
}

func arn(names []string) string {
	for _, n := range names {
		if strings.HasPrefix(n, "arn:") {
			return n
		}
	}
	return ""
}

var unique = regexp.MustCompile(`^[a-z]+-[0-9a-f]{8,}$`)

// Names that are only different inside one account.
var perAccount = []string{"cloudflare_workers_script", "cloudflare_r2_bucket", "cloudflare_pages_project"}

// realID names one real resource, whoever read it. Two regions may use the
// same name, so an ARN is better than a name. "" when it is not certain.
func realID(typ, id, arn, account string) string {
	typ = strings.Replace(strings.Replace(typ, "aws_default_", "aws_", 1), "aws_alb", "aws_lb", 1)
	if arn != "" && !unique.MatchString(id) {
		id = arn
	}
	if slices.Contains(perAccount, typ) {
		if account == "" {
			return ""
		}
		id = account + "/" + id
	}
	if id == "" {
		return ""
	}
	return typ + "/" + id
}

func word(v any) string { s, _ := v.(string); return s }

// public says whether a name is an address of the internet.
func public(x string) bool {
	if a, err := netip.ParseAddr(x); err == nil {
		return a.IsGlobalUnicast() && !a.IsPrivate()
	}
	return strings.Contains(x, ".") && !strings.ContainsAny(x, " /:@")
}

// What each value may name. Any other value is only a text, even when it is the
// name of something. "" is an address on the internet, whatever answers there.
var names = map[string][]string{
	"vpc_id": {"aws_vpc"}, "subnet_id": {"aws_subnet"}, "subnet_ids": {"aws_subnet"}, "subnets": {"aws_subnet"}, "vpc_zone_identifier": {"aws_subnet"},
	"security_groups": {"aws_security_group"}, "security_group_ids": {"aws_security_group"}, "vpc_security_group_ids": {"aws_security_group"},
	"route_table_id": {"aws_route_table"}, "gateway_id": {"aws_internet_gateway"}, "nat_gateway_id": {"aws_nat_gateway"},
	"instance": {"aws_instance"}, "instance_id": {"aws_instance"}, "volume_id": {"aws_ebs_volume"},
	"target_group_arn": {"aws_lb_target_group"}, "target_group_arns": {"aws_lb_target_group"}, "load_balancer": {"aws_lb_target_group"}, "default_action": {"aws_lb_target_group"},
	"target_id": {"aws_instance", "aws_lambda_function", "aws_lb"}, "load_balancer_arn": {"aws_lb"}, "cluster": {"aws_ecs_cluster"}, "cluster_identifier": {"aws_rds_cluster"},
	"zone_id": {"cloudflare_zone"}, "service": {"cloudflare_workers_script"}, "origin": {""}, "content": {""},
}

// connect replaces the identifiers of other things by references to them.
func connect(key string, v any, region string, ids map[string]Linked) any {
	switch x := v.(type) {
	case string:
		for _, typ := range names[key] {
			for _, k := range []string{region + " " + typ + " " + x, " " + typ + " " + x, " " + typ + " " + strings.ToLower(strings.TrimSuffix(x, "."))} {
				if l, ok := ids[k]; ok {
					l.Value = x
					return l
				}
			}
		}
	case []string:
		out := []any{}
		for _, e := range x {
			out = append(out, connect(key, e, region, ids))
		}
		return out
	case []any:
		out := []any{}
		for _, e := range x {
			out = append(out, connect(key, e, region, ids))
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for k, e := range x {
			if e != nil {
				out[k] = connect(k, e, region, ids)
			}
		}
		return out
	case int:
		return float64(x)
	}
	return v
}
