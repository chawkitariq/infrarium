package world

import (
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

func TestAccessIsNeitherPromisedNorDeniedTooSoon(t *testing.T) {
	thing := func(id string, facts ...model.Fact) Thing {
		return Thing{Thing: model.Thing{ID: id, Facts: facts}, Origin: "code"}
	}
	link := func(kind, from, to string) Link {
		return Link{Link: model.Link{From: from, To: to, Kind: kind}, Origin: "code"}
	}
	private := thing("inner")
	private.Parent = "net"
	net := thing("net")
	net.Tier = "private"
	w := World{Things: []Thing{thing(Internet), thing("web"), thing("other"), thing("lone"), thing("lb"), thing("app"), thing("far"),
		thing("ranged", model.Fact{Name: model.AlsoOpenTo, Value: "10.0.0.0/16 on port 22"}),
		thing("db", model.Fact{Name: model.OpenToInternet, Value: "No"}), net, private},
		Links: []Link{
			link("allows", Internet, "web"), link("allows", "web", "app"), link("allows", "app", "lone"), link("allows", "far", "ranged"),
			link("routes_to", Internet, "lb"), link("routes_to", "lb", "other"), link("allows", "far", "other"), link("allows", "far", "closed"),
			link("allows", Internet, "db"), link("allows", Internet, "inner"),
		}}
	w.Things = append(w.Things, thing("closed"))
	for _, c := range []struct{ from, to, want, why string }{
		{Internet, "web", "direct", ""},
		{"other", "web", "direct", ""}, // open to everyone, so to it too
		{Internet, "lone", "through", ""},
		{"other", "ranged", "unknown", WhyRanges},
		{Internet, "ranged", "unknown", WhyRanges},
		{Internet, "other", "unknown", WhySent},
		{Internet, "db", "through", ""}, // by way of the web server
		{"other", "db", "direct", ""},
		{"other", "closed", "none_found", ""},
		{"web", "lb", "unknown", ""},
	} {
		a := w.Access(c.from, c.to)
		why := ""
		if len(a.Why) > 0 {
			why = a.Why[0]
		}
		if a.Result != c.want || why != c.why {
			t.Errorf("%s to %s: %+v", c.from, c.to, a)
		}
	}
	w.Links = w.Links[len(w.Links)-2:]
	for _, x := range []string{"db", "inner"} {
		if a := w.Access(Internet, x); a.Result != "unknown" || a.Why[0] != WhyClosed {
			t.Errorf("%s: %+v", x, a)
		}
	}
}
