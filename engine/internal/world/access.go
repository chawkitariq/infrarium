package world

import (
	"slices"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Access says how something could reach something else.
type Access struct {
	Result string   // direct, through, none_found or unknown
	Steps  []Link   // the shortest way. When the result is unknown, a way that is not proven
	Direct []Link   // all that reaches the target directly
	Why    []string // what keeps a way from being certain
}

const (
	WhyClosed = "Its rules are open to everyone outside, but the code gives it no public way in."
	WhySent   = "The code sends traffic along this way, but the rules read do not show that it is let in at every step."
	WhyRanges = "Some rules on the way let in ranges of addresses. Whether they include this one is not known."
)

// Access follows the rules read from code. Only a rule proves a way: sending
// traffic somewhere does not mean that it is let in. Suggestions and links
// declared by hand prove nothing.
func (w World) Access(from, to string) Access {
	var a Access
	things, tier := map[string]Thing{}, map[string]string{}
	for _, t := range w.Things {
		things[t.ID], tier[t.ID] = t, t.Tier
	}
	fact := func(x, name, value string) bool {
		return slices.ContainsFunc(things[x].Facts, func(f model.Fact) bool { return f.Name == name && (value == "" || f.Value == value) })
	}
	hidden := func(x string) bool { // no address that the internet can use
		at := tier[things[x].Parent]
		return fact(x, model.OpenToInternet, "No") || at == "private" || at == "isolated"
	}
	type way struct {
		from string
		link Link
		why  string // empty when a rule proves it
	}
	next := map[string][]way{}
	var anyone []way // open to every address, so to every thing too
	for _, l := range w.Links {
		if l.Origin != "code" || (l.Kind != "allows" && l.Kind != "routes_to") {
			continue
		}
		if l.To == to {
			a.Direct = append(a.Direct, l)
		}
		x := way{from: l.From, link: l}
		if l.Kind == "routes_to" {
			x.why = WhySent
		} else if l.From == Internet {
			anyone = append(anyone, x)
			if hidden(l.To) {
				x.why = WhyClosed
			}
		}
		next[l.From] = append(next[l.From], x)
	}
	for _, t := range w.Things {
		if fact(t.ID, model.AlsoOpenTo, "") {
			anyone = append(anyone, way{link: Link{Link: model.Link{To: t.ID, Kind: "allows", Provenance: t.Provenance}, Origin: "code"}, why: WhyRanges})
		}
	}
	search := func(proven bool) []way {
		came, list := map[string]way{}, []string{from}
		for ; len(list) > 0; list = list[1:] {
			ways := next[list[0]]
			if list[0] == from {
				for _, x := range anyone {
					if x.why != "" || from != Internet {
						ways = append(slices.Clip(ways), x)
					}
				}
			} else {
				for _, x := range anyone { // what is reached can go on to what is open to all
					ways = append(slices.Clip(ways), x)
				}
			}
			for _, x := range ways {
				if _, seen := came[x.link.To]; seen || x.link.To == from || (proven && x.why != "") {
					continue
				}
				x.from = list[0]
				if x.link.From == "" {
					x.link.From = x.from
				}
				came[x.link.To] = x
				list = append(list, x.link.To)
			}
		}
		var steps []way
		for x := to; x != from; x = came[x].from {
			if _, there := came[x]; !there {
				return nil
			}
			steps = append(steps, came[x])
		}
		slices.Reverse(steps)
		return steps
	}
	steps := search(true)
	if a.Result = "through"; len(steps) == 1 {
		a.Result = "direct"
	}
	if steps == nil {
		if steps = search(false); steps != nil {
			a.Result = "unknown"
		} else if a.Result = "none_found"; !slices.ContainsFunc(a.Direct, func(l Link) bool { return l.Kind == "allows" }) {
			// "Nothing allows it" needs proof that the rules of the target were read:
			// at least one of them lets something in.
			a.Result = "unknown"
		}
	}
	for _, x := range steps {
		a.Steps = append(a.Steps, x.link)
		if x.why != "" && !slices.Contains(a.Why, x.why) {
			a.Why = append(a.Why, x.why)
		}
	}
	return a
}
