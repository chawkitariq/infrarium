package world

import "slices"

// Access says how something could reach something else.
type Access struct {
	Result string // direct, through, none_found or unknown
	Steps  []Link // the shortest way
	Direct []Link // all that reaches the target directly
}

// Access follows the rules read from code: what a rule allows, and where
// traffic is sent. Suggestions and links declared by hand prove nothing.
func (w World) Access(from, to string) Access {
	next := map[string][]Link{}
	var a Access
	for _, l := range w.Links {
		if l.Origin != "code" || (l.Kind != "allows" && l.Kind != "routes_to") {
			continue
		}
		next[l.From] = append(next[l.From], l)
		if l.To == to {
			a.Direct = append(a.Direct, l)
		}
	}
	came := map[string]Link{}
	for list := []string{from}; len(list) > 0; list = list[1:] {
		for _, l := range next[list[0]] {
			if _, seen := came[l.To]; !seen && l.To != from {
				came[l.To] = l
				list = append(list, l.To)
			}
		}
	}
	if _, there := came[to]; there {
		for x := to; x != from; x = came[x].From {
			a.Steps = append(a.Steps, came[x])
		}
		slices.Reverse(a.Steps)
		a.Result = "through"
		if len(a.Steps) == 1 {
			a.Result = "direct"
		}
		return a
	}
	a.Result = "none_found"
	// "Nothing allows it" needs proof that the rules of the target were read:
	// at least one of them lets something in.
	if !slices.ContainsFunc(a.Direct, func(l Link) bool { return l.Kind == "allows" }) {
		a.Result = "unknown"
	}
	return a
}
