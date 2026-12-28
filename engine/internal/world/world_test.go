package world

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

func in(cloud, region string) []model.Step {
	steps := []model.Step{{Kind: "cloud", Name: cloud, Provider: cloud}}
	if region != "" {
		steps = append(steps, model.Step{Kind: "region", Name: region, Provider: cloud})
	}
	return steps
}

func block(id, parent string, at []model.Step) model.Thing {
	return model.Thing{ID: id, Parent: parent, Prominence: "block", Kind: "compute", Location: at, Name: id}
}

func source(id, place string, things ...model.Thing) Source {
	return Source{ID: id, Place: place, Graph: model.Graph{Things: things, ReadAt: time.Unix(int64(len(id)), 0)}}
}

func (w World) path(x string) string {
	names := map[string]string{}
	for _, p := range w.Places {
		names[p.ID] = p.Name
	}
	var out []string
	for _, a := range w.Above(x) {
		n := names[a]
		if n == "" {
			n = a
		}
		out = append(out, n)
	}
	slices.Reverse(out)
	return strings.Join(out, " > ")
}

func (w World) place(name string) Place {
	for _, p := range w.Places {
		if p.Name == name {
			return p
		}
	}
	return Place{}
}

func TestInfrastructuresInsideInfrastructures(t *testing.T) {
	places := []model.Place{
		{ID: "p1", Kind: "site", Name: "Office"}, {ID: "p2", Parent: "p1", Kind: "group", Name: "Room"}, {ID: "p3", Parent: "p2", Kind: "group", Name: "Rack"},
	}
	network := block("net", "", in("A", "north"))
	network.Prominence = "zone"
	w := Compose(places, []Item{
		{Thing: &model.Thing{ID: "nas", Parent: "p3", Prominence: "block", Name: "NAS"}},
		{ID: "l", Link: &model.Link{From: "p1", To: "shop:web", Kind: "connects"}},
		{ID: "gone", Link: &model.Link{From: "p1", To: "nothing", Kind: "connects"}},
	}, []Source{
		source("shop", "", network, block("web", "net", in("A", "north")), block("far", "", in("A", "south")), block("names", "", in("A", ""))),
		source("tool", "", block("web", "", in("B", "west"))),
	})
	for x, want := range map[string]string{
		"nas": "Office > Room > Rack", "shop:web": "A > north > shop:net", "shop:far": "A > south", "shop:names": "A", "tool:web": "B > west",
	} {
		if got := w.path(x); got != want {
			t.Errorf("%s is in %q, want %q", x, got, want)
		}
	}
	for name, want := range map[string][3]int{"Office": {2, 1, 0}, "A": {2, 3, 4}, "north": {0, 1, 2}} {
		if s := w.place(name).Summary; [3]int{s.Places, s.Things, s.Resources} != want {
			t.Errorf("%s holds %+v, want %v", name, s, want)
		}
	}
	if s := w.Summary; s.Places != 8 || s.Things != 5 || s.Resources != 5 {
		t.Errorf("the whole is %+v", s)
	}
	if len(w.Links) != 1 {
		t.Errorf("links: %+v", w.Links)
	}
}

func TestEveryLevelCanBeSeenAlone(t *testing.T) {
	src := []Source{source("shop", "", block("web", "", in("A", "north")), block("db", "", in("A", "south")))}
	src[0].Graph.Links = []model.Link{{From: "web", To: "db", Kind: "allows"}, {From: Internet, To: "web", Kind: "allows"}}
	src[0].Graph.Things = append(src[0].Graph.Things, model.Thing{ID: Internet})
	w := Compose(nil, nil, src)
	part, ok := w.Within([]string{w.place("north").ID}, src)
	if !ok || len(part.Places) != 1 || len(part.Things) != 2 || len(part.Links) != 1 || part.Crossing != 1 {
		t.Fatalf("%+v", part)
	}
	if strings.Contains(fmt.Sprint(part), "db") {
		t.Error("it names what is outside")
	}
	if part.Summary.Things != 1 || !slices.Equal(part.Sources, []string{"shop"}) {
		t.Errorf("%+v", part)
	}
	whole, _ := w.Within([]string{w.place("A").ID}, src)
	if whole.Crossing != 0 || len(whole.Links) != 2 {
		t.Errorf("%+v", whole)
	}
	if _, ok := w.Within([]string{"nowhere"}, src); ok {
		t.Error("found a place that does not exist")
	}
}

func TestOneBadSourceHidesNothing(t *testing.T) {
	broken := Source{ID: "broken", Problem: "line 3"}
	w := Compose(nil, nil, []Source{broken, source("shop", "gone", block("web", "", in("A", "")))})
	if w.path("shop:web") != "A" || w.Summary.Unreadable != 1 || len(w.Sources) != 2 {
		t.Errorf("%+v", w)
	}
}

func TestLoopsEnd(t *testing.T) {
	places := []model.Place{{ID: "a", Parent: "b", Name: "a"}, {ID: "b", Parent: "a", Name: "b"}, {ID: "c", Parent: "c", Name: "c"}}
	w := Compose(places, []Item{{Thing: &model.Thing{ID: "x", Parent: "a", Prominence: "block"}}}, nil)
	if w.Summary.Things != 1 || w.Summary.Places != 3 {
		t.Errorf("%+v", w.Summary)
	}
}

func TestProjectInsideAnAccount(t *testing.T) {
	places := []model.Place{{ID: "p1", Kind: "cloud", Name: "Our cloud", Provider: "A"}, {ID: "p2", Parent: "p1", Kind: "account", Name: "Shop account", Provider: "A"}}
	w := Compose(places, nil, []Source{source("shop", "p2", block("web", "", in("A", "north")))})
	if got := w.path("shop:web"); got != "Our cloud > Shop account > north" {
		t.Error(got)
	}
}

func TestSpeed(t *testing.T) {
	var src []Source
	for i := range 20 {
		var things []model.Thing
		for j := range 500 {
			things = append(things, block(fmt.Sprint("x", j), "", in("A", fmt.Sprint("r", j%9))))
		}
		src = append(src, source(fmt.Sprint("s", i), "", things...))
	}
	start := time.Now()
	Compose(nil, nil, src)
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("10,000 things took %s", d)
	} else {
		t.Log(d)
	}
}

func TestCodeAndAccountAreDrawnOnce(t *testing.T) {
	net := block("vpc", "", in("aws", "Paris"))
	net.Real = "aws_vpc/vpc-1"
	web := block("web", "vpc", nil)
	web.Real = "aws_instance/i-1"
	code := source("code", "", net, web)
	at := []model.Step{{Kind: "cloud", Name: "aws", Provider: "aws"}, {Kind: "account", Name: "work", Provider: "aws"}, {Kind: "region", Name: "Paris", Provider: "aws"}}
	n2, w2, more := block("n", "", at), block("w", "n", nil), block("other", "n", nil)
	n2.Real, w2.Real, w2.Answers = net.Real, web.Real, []string{"web.example"}
	account := source("acc", "", n2, w2, more)
	account.Account = true
	account.Graph.Links = []model.Link{{From: "w", To: "other", Kind: "connects"}}
	dns := source("dns", "", block("zone", "", in("cloudflare", "x")))
	dns.Graph.Toward = []model.Toward{{From: "zone", To: "web.example"}, {From: "zone", To: "nobody.example"}}
	w := Compose(nil, nil, []Source{code, account, dns})
	if len(w.Things) != 4 {
		t.Fatalf("%+v", w.Things)
	}
	if p := w.path("code:web"); !strings.Contains(p, "work") {
		t.Error("the account does not hold it: " + p)
	}
	if up := w.Above("acc:other"); len(up) == 0 || up[0] != "code:vpc" {
		t.Error(up)
	}
	if len(w.Links) != 2 || w.Links[0].From != "code:web" || w.Links[1].To != "code:web" {
		t.Errorf("%+v", w.Links)
	}
	for _, p := range w.Places {
		if p.Provider == "aws" && p.Kind == "region" && p.Summary.Things == 0 {
			t.Error("an empty place is left")
		}
	}

	// What was said of the account's copy counts for the one that is drawn.
	hand := []Item{{Thing: &model.Thing{ID: "mine", Parent: "acc:n"}}, {ID: "l", Link: &model.Link{From: "mine", To: "acc:w"}}}
	w = Compose(nil, hand, []Source{code, account, dns})
	if up := w.Above("mine"); len(up) == 0 || up[0] != "code:vpc" {
		t.Error(up)
	}
	if l := w.Links[len(w.Links)-1]; l.ID != "l" || l.To != "code:web" {
		t.Errorf("%+v", w.Links)
	}
	if _, there := w.Within([]string{"acc:n"}, nil); !there {
		t.Error("an agent lost its place")
	}
	// Nothing leaves the place an agent is limited to.
	alone := Compose(nil, nil, []Source{code})
	place := alone.Above("code:vpc")[0]
	w = Compose(nil, nil, []Source{code, account, dns}, place)
	if up := w.Above("code:vpc"); len(up) == 0 || up[0] != place {
		t.Error(up)
	}
}
