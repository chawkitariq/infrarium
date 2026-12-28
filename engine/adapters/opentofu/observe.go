package opentofu

import (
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
	// Implied is how things are by default, such as the main route table of a
	// subnet. It helps to understand the rest and is not drawn.
	Implied bool
}

// Observe draws what exists in an account.
func Observe(account string, found []Found, notes []string, now time.Time) model.Graph {
	ids, answers, real := map[string]Linked{}, map[string][]string{}, map[string]string{}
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
			ids[f.Region+" "+x] = Linked{To: []string{address(f)}, Value: Unknown{}}
			if strings.HasPrefix(x, "arn:") || public(x) || f.Region == "" {
				ids[" "+x] = ids[f.Region+" "+x]
			}
			if public(x) {
				answers[address(f)] = append(answers[address(f)], strings.ToLower(x))
			}
		}
	}
	var rs []Resource
	implied := map[string]bool{}
	for _, f := range found {
		r := Resource{Address: address(f), Type: f.Type, Name: f.ID, Region: f.Region, Account: account, Attrs: map[string]any{}, Lifecycle: "present", Observed: &now}
		for k, v := range f.Values {
			if k == "name" || k == "tags" || k == "function_name" || k == "bucket" || k == "identifier" { // what it is called, not what it uses
				r.Attrs[k] = v
			} else if v != nil {
				r.Attrs[k] = connect(v, f.Region, ids)
			}
		}
		uses := map[string]bool{}
		collectRefs(r.Attrs, uses)
		delete(uses, r.Address)
		for u := range uses {
			r.Uses = append(r.Uses, u)
		}
		slices.Sort(r.Uses)
		implied[r.Address], real[r.Address] = f.Implied, realID(f.Type, f.ID, arn(f.Also))
		rs = append(rs, r)
	}
	g := BuildGraph(rs, notes)
	g.ReadAt = now.UTC()
	g.Things = slices.DeleteFunc(g.Things, func(t model.Thing) bool { return implied[t.ID] })
	g.Links = slices.DeleteFunc(g.Links, func(l model.Link) bool { return implied[l.From] || implied[l.To] })
	for i := range g.Things {
		t := &g.Things[i]
		t.Address, t.Real, t.Answers = "", real[t.ID], answers[t.ID]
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

// realID names one real resource, whoever read it. Two regions may use the
// same name, so an ARN is better than a name.
func realID(typ, id, arn string) string {
	if arn != "" && !unique.MatchString(id) {
		id = arn
	}
	if id == "" {
		return ""
	}
	return typ + "/" + id
}

// public says whether a name is an address of the internet.
func public(x string) bool {
	if a, err := netip.ParseAddr(x); err == nil {
		return a.IsGlobalUnicast() && !a.IsPrivate()
	}
	return strings.Contains(x, ".") && !strings.ContainsAny(x, " /:@")
}

// connect replaces the identifiers of other things by references to them.
func connect(v any, region string, ids map[string]Linked) any {
	switch x := v.(type) {
	case string:
		for _, k := range []string{region + " " + x, " " + x, " " + strings.ToLower(strings.TrimSuffix(x, "."))} {
			if l, ok := ids[k]; ok {
				l.Value = x
				return l
			}
		}
	case []string:
		out := []any{}
		for _, e := range x {
			out = append(out, connect(e, region, ids))
		}
		return out
	case []any:
		out := []any{}
		for _, e := range x {
			out = append(out, connect(e, region, ids))
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for k, e := range x {
			if e != nil {
				out[k] = connect(e, region, ids)
			}
		}
		return out
	case int:
		return float64(x)
	}
	return v
}
