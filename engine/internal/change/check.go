package change

import (
	"net/netip"
	"slices"

	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

// Finding is a mistake in how things are laid out, seen before it costs.
type Finding struct {
	ID    string `json:"id"`
	What  string `json:"what"`
	About string `json:"about,omitempty"`
}

func fact(t model.Thing, name string) string {
	for _, f := range t.Facts {
		if f.Name == name {
			return f.Value
		}
	}
	return ""
}

// Check looks for known mistakes. It only speaks of what it can see: nothing
// found does not mean that all is well.
func Check(w world.World) []Finding {
	out := []Finding{}
	things := map[string]world.Thing{}
	for _, t := range w.Things {
		things[t.ID] = t
	}
	subnets := map[string][]world.Thing{}
	exposed := map[string]bool{}
	for _, l := range w.Links {
		if l.Kind == "attached_to" && things[l.To].Kind == "zone" {
			subnets[l.From] = append(subnets[l.From], things[l.To])
		}
		if l.From == world.Internet && l.Kind == "allows" {
			exposed[l.To] = true
		}
	}
	for _, t := range w.Things {
		in := subnets[t.ID]
		if p, ok := things[t.Parent]; ok && len(in) == 0 && p.Kind == "zone" && things[p.Parent].Kind == "zone" {
			in = []world.Thing{p}
		}
		zones, unknown := map[string]bool{}, false
		for _, s := range in {
			zones[s.Zone] = true
			unknown = unknown || s.Zone == ""
		}
		switch t.Kind {
		case "balancer":
			if len(in) > 0 && !unknown && len(zones) < 2 {
				out = append(out, Finding{ID: t.ID, What: "one_zone"})
			}
		case "database":
			if len(in) > 0 && !unknown && len(zones) < 2 && fact(t.Thing, "Standby copy") == "Yes" {
				out = append(out, Finding{ID: t.ID, What: "one_zone"})
			}
			// Without a public address, a rule that lets everyone in lets nobody in from outside.
			if exposed[t.ID] && fact(t.Thing, model.OpenToInternet) != "No" || open(t.Thing) {
				out = append(out, Finding{ID: t.ID, What: "public_database"})
			}
		case "compute":
			if len(in) > 0 && !slices.ContainsFunc(in, func(s world.Thing) bool { return s.Tier != "isolated" }) {
				out = append(out, Finding{ID: t.ID, What: "no_way_out"})
			}
		}
	}
	// Two networks side by side in the same one cannot use the same addresses.
	type network struct {
		t world.Thing
		p netip.Prefix
	}
	var known []network
	for _, t := range w.Things {
		if t.Kind != "zone" || things[t.Parent].Kind != "zone" {
			continue
		}
		p, err := netip.ParsePrefix(fact(t.Thing, "Addresses"))
		if err != nil {
			continue
		}
		for _, k := range known {
			if k.t.Parent == t.Parent && k.p.Overlaps(p) {
				out = append(out, Finding{ID: t.ID, What: "same_addresses", About: k.t.ID})
				break
			}
		}
		known = append(known, network{t, p})
	}
	return out
}

// New keeps the findings that a change brings.
func New(before, after []Finding) []Finding {
	return slices.DeleteFunc(slices.Clone(after), func(f Finding) bool { return slices.Contains(before, f) })
}
