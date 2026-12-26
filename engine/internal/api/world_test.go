package api

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func (r *rig) world(within string) World {
	r.t.Helper()
	if within != "" {
		within = "?within=" + within
	}
	code, out := r.do(r.agent, "GET", "/v1/world"+within, nil)
	var w World
	if code != 200 || json.Unmarshal([]byte(out), &w) != nil {
		r.t.Fatalf("%d %s", code, out)
	}
	if strings.Contains(out, "null") {
		r.t.Error("the world contains null")
	}
	return w
}

func (r *rig) add(token string, n NewItem) Item {
	r.t.Helper()
	code, out := r.do(token, "POST", "/v1/world/items", n)
	var i Item
	if code != 200 || json.Unmarshal([]byte(out), &i) != nil {
		r.t.Fatalf("%d %s", code, out)
	}
	return i
}

func p(s string) *string { return &s }

func place(t *testing.T, w World, name string) Place {
	t.Helper()
	for _, x := range w.Places {
		if x.Name == name {
			return x
		}
	}
	t.Fatalf("%s is missing", name)
	return Place{}
}

func path(w World, x string) string {
	up, names := map[string]string{}, map[string]string{}
	for _, q := range w.Places {
		names[q.ID] = q.Name
		if q.Parent != nil {
			up[q.ID] = *q.Parent
		}
	}
	for _, q := range w.Things {
		names[q.ID] = q.Name
		if q.Parent != nil {
			up[q.ID] = *q.Parent
		}
	}
	var out []string
	for x = up[x]; x != ""; x = up[x] {
		out = append(out, names[x])
	}
	slices.Reverse(out)
	return strings.Join(out, " > ")
}

// An office, a rented server and two clouds: the example of the specification.
func TestOneWorldFromFourPlaces(t *testing.T) {
	r := start(t)
	shopDir, officeDir := copyOf(t, "shop-website"), copyOf(t, "back-office")
	before := fingerprint(t, shopDir) + fingerprint(t, officeDir)
	shop, office := r.importProject(shopDir, "env/production.tfvars"), r.importProject(officeDir, "")
	paris := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris office")})
	room := r.add(r.human, NewItem{Sort: "place", Kind: p("group"), Name: p("Server room"), Parent: &paris.ID})
	nas := r.add(r.human, NewItem{Sort: "thing", Kind: p("storage"), Name: p("File server"), Parent: &room.ID})
	host := r.add(r.human, NewItem{Sort: "place", Kind: p("host"), Name: p("Rented servers")})
	vps := r.add(r.human, NewItem{Sort: "thing", Kind: p("compute"), Name: p("VPS"), Parent: &host.ID})
	w := r.world("")
	cloud := place(t, w, "francecentral")
	vpn := r.add(r.human, NewItem{Sort: "link", Kind: p("connects"), Name: p("VPN"), From: &paris.ID, To: &cloud.ID})

	w = r.world("")
	for x, want := range map[string]string{
		nas.ID: "Paris office > Server room", vps.ID: "Rented servers",
		shop.ID + ":aws_s3_bucket.images": "AWS > eu-west-3", shop.ID + ":aws_route53_zone.main": "AWS",
		office.ID + ":azurerm_linux_virtual_machine.app": "Azure > francecentral > back-office > app",
	} {
		if got := path(w, x); got != want {
			t.Errorf("%s is in %q, want %q", x, got, want)
		}
	}
	if len(w.Sources) != 2 || w.Summary.Resources != 33+12 {
		t.Errorf("%d sources, %+v", len(w.Sources), w.Summary)
	}
	if !slices.ContainsFunc(w.Links, func(l WorldLink) bool { return l.ID != nil && *l.ID == vpn.ID && !l.Suggested }) {
		t.Error("the VPN is missing")
	}
	// Any level can be seen alone, also a network read from code.
	for _, c := range []struct {
		x      string
		things int
	}{{paris.ID, 1}, {room.ID, 1}, {place(t, w, "Azure").ID, 3}, {office.ID + ":azurerm_subnet.app", 1}} {
		if part := r.world(c.x); part.Summary.Things != c.things {
			t.Errorf("%s holds %d things, want %d", c.x, part.Summary.Things, c.things)
		}
	}
	if part := r.world(paris.ID); part.Crossing != 1 || len(part.Sources) != 0 {
		t.Errorf("%+v", part)
	}
	if fingerprint(t, shopDir)+fingerprint(t, officeDir) != before {
		t.Error("the folders changed")
	}

	// The same office project, now filed inside an account, takes its links along.
	azure := r.add(r.human, NewItem{Sort: "place", Kind: p("cloud"), Name: p("Our Azure"), Provider: p("azure")})
	account := r.add(r.human, NewItem{Sort: "place", Kind: p("account"), Name: p("Internal tools"), Provider: p("azure"), Parent: &azure.ID})
	if code, out := r.do(r.human, "PUT", "/v1/projects/"+office.ID+"/place", MoveRequest{Place: &account.ID}); code != 200 {
		t.Fatal(code, out)
	}
	w = r.world("")
	if got := path(w, office.ID+":azurerm_subnet.app"); got != "Our Azure > Internal tools > francecentral > back-office" {
		t.Error(got)
	}
	if !slices.ContainsFunc(w.Links, func(l WorldLink) bool { return l.ID != nil && *l.ID == vpn.ID }) {
		t.Error("the VPN was lost in the move")
	}
	// Removing a level keeps what it held.
	if code, out := r.do(r.human, "DELETE", "/v1/world/items/"+account.ID, nil); code != 200 {
		t.Fatal(code, out)
	}
	if w = r.world(""); path(w, office.ID+":azurerm_subnet.app") != "Our Azure > francecentral > back-office" || len(w.Sources) != 2 {
		t.Error(path(w, office.ID+":azurerm_subnet.app"))
	}
	if !slices.ContainsFunc(w.Links, func(l WorldLink) bool { return l.ID != nil && *l.ID == vpn.ID }) {
		t.Error("the VPN was lost with the level")
	}
	// Forgetting a project touches nothing else.
	if code, out := r.do(r.human, "DELETE", "/v1/projects/"+shop.ID, nil); code != 200 {
		t.Fatal(code, out)
	}
	if w = r.world(""); len(w.Sources) != 1 || fingerprint(t, shopDir)+fingerprint(t, officeDir) != before {
		t.Error("forgetting a project did more, or less")
	}
}

func TestAgentsSuggestAndHumansDecide(t *testing.T) {
	r := start(t)
	site := NewItem{Sort: "place", Kind: p("site"), Name: p("Lyon")}
	i := r.add(r.agent, site)
	if !i.Suggested || r.add(r.agent, site).ID != i.ID {
		t.Errorf("%+v", i)
	}
	if w := r.world(""); !w.Places[0].Suggested || w.Summary.Suggested != 1 {
		t.Errorf("%+v", w)
	}
	item := "/v1/world/items/" + i.ID
	for _, c := range [][2]string{{"POST", item + "/confirm"}, {"PATCH", item}, {"DELETE", item}, {"DELETE", "/v1/projects/prj_0"}, {"PUT", "/v1/projects/prj_0/place"}} {
		if code, _ := r.do(r.agent, c[0], c[1], map[string]string{}); code != 403 {
			t.Errorf("an agent may %s %s: %d", c[0], c[1], code)
		}
	}
	if code, out := r.do(r.human, "POST", item+"/confirm", nil); code != 200 || strings.Contains(out, `"suggested":true`) {
		t.Error(code, out)
	}
	if w := r.world(""); w.Places[0].Suggested {
		t.Error("still a suggestion")
	}
}

func TestWhatCannotBeDeclared(t *testing.T) {
	r := start(t)
	a := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("A")})
	b := r.add(r.human, NewItem{Sort: "place", Kind: p("group"), Name: p("B"), Parent: &a.ID})
	thing := r.add(r.human, NewItem{Sort: "thing", Kind: p("compute"), Name: p("T"), Parent: &b.ID})
	for name, n := range map[string]NewItem{
		"no name": {Sort: "place", Kind: p("site")}, "a line break": {Sort: "place", Kind: p("site"), Name: p("a\nb")},
		"an unknown kind": {Sort: "thing", Kind: p("spaceship"), Name: p("x")}, "an unknown sort": {Sort: "idea", Name: p("x")},
		"inside a server": {Sort: "place", Kind: p("site"), Name: p("x"), Parent: &thing.ID},
		"nowhere":         {Sort: "place", Kind: p("site"), Name: p("x"), Parent: p("plc_none")},
		"to itself":       {Sort: "link", Kind: p("connects"), From: &a.ID, To: &a.ID}, "to nothing": {Sort: "link", Kind: p("connects"), From: &a.ID, To: p("x")},
	} {
		if code, _ := r.do(r.human, "POST", "/v1/world/items", n); code != 400 {
			t.Errorf("%s was accepted: %d", name, code)
		}
	}
	if code, _ := r.do(r.human, "PATCH", "/v1/world/items/"+a.ID, ItemChange{Parent: &b.ID}); code != 400 {
		t.Error("a place was put inside itself")
	}
	if code, _ := r.do(r.agent, "GET", "/v1/world?within=nowhere", nil); code != 404 {
		t.Error("found nowhere")
	}
}

func TestOneUnreadableProjectHidesNothing(t *testing.T) {
	r := start(t)
	dir := copyOf(t, "back-office")
	office := r.importProject(dir, "")
	r.importProject(copyOf(t, "shop-website"), "env/staging.tfvars")
	main := filepath.Join(dir, "main.tf")
	good, _ := os.ReadFile(main)
	n := len(r.world("").Things)
	_ = os.WriteFile(main, []byte("resource {"), 0o644)
	if code, _ := r.do(r.agent, "POST", "/v1/projects/"+office.ID+"/refresh", nil); code != 422 {
		t.Error(code)
	}
	w := r.world("")
	if len(w.Things) != n || w.Summary.Unreadable != 1 || !slices.ContainsFunc(w.Sources, func(s Project) bool { return s.Problem != nil && strings.Contains(*s.Problem, "line 1") }) {
		t.Errorf("%d things instead of %d, %+v", len(w.Things), n, w.Summary)
	}
	_ = os.WriteFile(main, good, 0o644)
	if code, _ := r.do(r.agent, "POST", "/v1/projects/"+office.ID+"/refresh", nil); code != 200 || r.world("").Summary.Unreadable != 0 {
		t.Error("the problem stayed")
	}
}
