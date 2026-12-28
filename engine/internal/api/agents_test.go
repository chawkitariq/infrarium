package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/chawkitariq/infrarium/engine/internal/policy"
)

// connect gives an agent its access, and returns the key its program would read.
func (r *rig) connect(name string, places ...string) (Agent, string) {
	r.t.Helper()
	code, out := r.do(r.human, "POST", "/v1/agents", NewAgent{Name: name, Places: &places})
	var a Agent
	if code != 200 || json.Unmarshal([]byte(out), &a) != nil {
		r.t.Fatal(code, out)
	}
	key, err := os.ReadFile(filepath.Join(r.dir, "agents", a.ID+".token"))
	if err != nil {
		r.t.Fatal(err)
	}
	if strings.Contains(out, string(key)) {
		r.t.Error("the key left the engine")
	}
	return a, string(key)
}

func TestAnAgentKeepsToItsPlaces(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	paris := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris office")})
	room := r.add(r.human, NewItem{Sort: "place", Kind: p("group"), Name: p("Server room"), Parent: &paris.ID})
	lyon := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Lyon secret office")})
	nas := r.add(r.human, NewItem{Sort: "thing", Kind: p("storage"), Name: p("Archive"), Parent: &room.ID})
	r.add(r.human, NewItem{Sort: "link", Kind: p("connects"), From: &paris.ID, To: &lyon.ID})
	a, key := r.connect("Office helper", paris.ID)
	if !slices.Equal(a.Args, []string{"mcp", a.ID}) || a.SeenAt != nil {
		t.Errorf("%+v", a)
	}
	see := func() World {
		t.Helper()
		code, out := r.do(key, "GET", "/v1/world", nil)
		var w World
		if code != 200 || json.Unmarshal([]byte(out), &w) != nil {
			t.Fatal(code, out)
		}
		if strings.Contains(out, "Lyon") || strings.Contains(out, "aws") {
			t.Error("it sees further than its places")
		}
		return w
	}
	if w := see(); len(w.Places) != 2 || len(w.Things) != 1 || w.Crossing != 1 || len(w.Sources) != 0 {
		t.Errorf("%+v", w)
	}
	// Whatever is not known to keep to the places is refused.
	for _, x := range [][2]string{{"GET", "/v1/projects"}, {"GET", "/v1/projects/" + shop.ID + "/scene"}, {"GET", "/v1/discover"}, {"POST", "/v1/projects/" + shop.ID + "/refresh"},
		{"POST", "/v1/projects/" + shop.ID + "/compare"}, {"GET", "/v1/agents"}, {"GET", "/v1/shown"}, {"GET", "/v1/events"}} {
		if code, out := r.do(key, x[0], x[1], map[string]string{}); code != 403 {
			t.Error(x, code, out)
		}
	}
	for _, x := range []struct {
		method, path string
		body         any
		want         int
	}{
		{"GET", "/v1/world?within=" + lyon.ID, nil, 404},
		{"GET", "/v1/world?within=" + room.ID, nil, 200},
		{"GET", "/v1/access?to=" + shop.ID + ":aws_db_instance.main", nil, 404},
		{"POST", "/v1/shown", Showing{Ids: []string{lyon.ID}}, 404},
		{"POST", "/v1/shown", Showing{Ids: []string{nas.ID}}, 200},
		{"POST", "/v1/requests", Question{Text: "Which one?", About: &[]string{lyon.ID}}, 404},
		{"POST", "/v1/world/items", NewItem{Sort: "thing", Kind: p("compute"), Name: p("x")}, 403},
		{"POST", "/v1/world/items", NewItem{Sort: "thing", Kind: p("compute"), Name: p("x"), Parent: &lyon.ID}, 400},
		{"POST", "/v1/world/items", NewItem{Sort: "link", Kind: p("connects"), From: &nas.ID, To: &lyon.ID}, 400},
		{"POST", "/v1/world/items", NewItem{Sort: "thing", Kind: p("compute"), Name: p("Printer"), Parent: &room.ID}, 200},
		{"PATCH", "/v1/world/items/" + nas.ID, ItemChange{Name: p("Old files")}, 200},
		{"PATCH", "/v1/world/items/" + nas.ID, ItemChange{Parent: &lyon.ID}, 403},
		{"PATCH", "/v1/world/items/" + nas.ID, ItemChange{Parent: p("")}, 403},
		{"PATCH", "/v1/world/items/" + paris.ID, ItemChange{Name: p("Mine")}, 403},
		{"DELETE", "/v1/world/items/" + paris.ID, nil, 403},
		{"DELETE", "/v1/world/items/" + lyon.ID, nil, 403},
		{"POST", "/v1/activity/1/undo", nil, 403},
		{"DELETE", "/v1/projects/" + shop.ID, nil, 403},
		{"POST", "/v1/work", NewWork{Title: "Reading", About: &lyon.ID}, 404},
		{"POST", "/v1/work", NewWork{Title: "Reading", About: &nas.ID}, 200},
	} {
		if code, out := r.do(key, x.method, x.path, x.body); code != x.want {
			t.Errorf("%s %s %+v: %d %s", x.method, x.path, x.body, code, out)
		}
	}
	r.do(r.human, "PUT", "/v1/view", View{Place: &lyon.ID, Selected: &nas.ID})
	if _, out := r.do(key, "GET", "/v1/view", nil); strings.Contains(out, lyon.ID) || !strings.Contains(out, nas.ID) {
		t.Error("it learns where the person is outside its places:", out)
	}
	if _, out := r.do(r.human, "GET", "/v1/work", nil); !strings.Contains(out, "Reading") || !strings.Contains(out, a.ID) {
		t.Error(out)
	}
	// A place that goes away leaves nothing to see, and never everything.
	r.do(r.human, "DELETE", "/v1/world/items/"+paris.ID, nil)
	if w := see(); len(w.Places)+len(w.Things)+len(w.Links)+w.Summary.Things != 0 {
		t.Errorf("%+v", w)
	}
}

// The limit follows a place read from code when its project moves.
func TestALimitFollowsItsPlace(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	region := place(t, r.world(""), "eu-west-3")
	_, key := r.connect("Shop", region.ID)
	home := r.add(r.human, NewItem{Sort: "place", Kind: p("group"), Name: p("Company")})
	if code, out := r.do(r.human, "PUT", "/v1/projects/"+shop.ID+"/place", MoveRequest{Place: &home.ID}); code != 200 {
		t.Fatal(out)
	}
	code, out := r.do(key, "GET", "/v1/world", nil)
	var w World
	_ = json.Unmarshal([]byte(out), &w)
	if code != 200 || w.Summary.Things == 0 || slices.ContainsFunc(w.Places, func(x Place) bool { return x.Name == "Company" }) {
		t.Error(code, w.Summary)
	}
}

func TestAnAccessIsTakenBackAtOnce(t *testing.T) {
	r := start(t)
	a, key := r.connect("Codex")
	c, _, err := websocket.Dial(t.Context(), strings.Replace(r.url, "http", "ws", 1)+"/v1/events", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + key}}})
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	_, out := r.do(r.human, "GET", "/v1/agents", nil)
	if !strings.Contains(out, "seenAt") {
		t.Error("a real call did not count as connected", out)
	}
	// Every operation that only a human may do is refused, and written down with the agent's name.
	for op, x := range map[string][2]string{"trustProject": {"POST", "/v1/projects/x/trust"}, "connectAccount": {"POST", "/v1/accounts"}, "keepCode": {"POST", "/v1/projects/x/keep-code"}, "forgetKey": {"POST", "/v1/projects/x/forget-key"},
		"confirmItem": {"POST", "/v1/world/items/x/confirm"}, "askItem": {"POST", "/v1/world/items/x/ask"},
		"answerRequest": {"POST", "/v1/requests/x/answer"}, "addAgent": {"POST", "/v1/agents"}, "changeAgent": {"PATCH", "/v1/agents/" + a.ID}, "removeAgent": {"DELETE", "/v1/agents/" + a.ID},
		"renewKey": {"POST", "/v1/agents/" + a.ID + "/key"}, "chooseAI": {"PUT", "/v1/ai"}, "setView": {"PUT", "/v1/view"},
		"setPrice": {"PUT", "/v1/costs/x"}, "removePrice": {"DELETE", "/v1/costs/x"}} {
		if !slices.Contains(policy.HumanOnly, op) {
			t.Error("not reserved:", op)
		}
		if code, _ := r.do(key, x[0], x[1], map[string]any{"name": "x", "text": "x"}); code != 403 {
			t.Error(op, "was not refused:", code)
		}
		events, _ := r.server.Store.Events(t.Context(), 0)
		if e := events[len(events)-1]; e.Type != "refused."+op || e.Agent != a.ID {
			t.Errorf("%+v", e)
		}
	}
	if len(policy.HumanOnly) != 15 {
		t.Error("add the new operation above")
	}
	if code, out := r.do(r.human, "DELETE", "/v1/agents/"+a.ID, nil); code != 200 || out != "[]\n" {
		t.Error(code, out)
	}
	if code, _ := r.do(key, "GET", "/v1/status", nil); code != 401 {
		t.Error("the key still works")
	}
	if _, err := os.Stat(filepath.Join(r.dir, "agents", a.ID+".token")); !os.IsNotExist(err) {
		t.Error("the key is still on the disk")
	}
	end := time.Now().Add(5 * time.Second)
	for {
		var e Event
		if wsjson.Read(t.Context(), c, &e) != nil {
			break
		}
		if e.Type == "agent.removed" || time.Now().After(end) {
			t.Fatal("it still hears what happens")
		}
	}
}

func TestQuestionsWaitForAHuman(t *testing.T) {
	r := start(t)
	_, one := r.connect("One")
	_, two := r.connect("Two")
	ask := func(key, text string) (int, Request) {
		code, out := r.do(key, "POST", "/v1/requests", Question{Text: text})
		var q Request
		_ = json.Unmarshal([]byte(out), &q)
		return code, q
	}
	_, q := ask(one, "May I read the billing project?")
	if _, again := ask(one, "May I read the billing project?"); again.ID != q.ID || *q.Agent != "One" {
		t.Error("asked twice", again)
	}
	if _, out := r.do(two, "GET", "/v1/requests", nil); out != "[]\n" {
		t.Error("an agent reads what another asked", out)
	}
	if code, out := r.do(r.human, "POST", "/v1/requests/"+q.ID+"/answer", Answer{Text: "Not this week."}); code != 200 {
		t.Error(code, out)
	}
	if code, _ := r.do(r.human, "POST", "/v1/requests/"+q.ID+"/answer", Answer{Text: "Yes"}); code != 409 {
		t.Error("an answer was changed")
	}
	if _, out := r.do(one, "GET", "/v1/requests", nil); !strings.Contains(out, "Not this week.") {
		t.Error(out)
	}
	for i := range maxWaiting + 1 {
		code, _ := ask(two, strings.Repeat("x", i+1))
		if (code == 200) != (i < maxWaiting) {
			t.Error(i, code)
		}
	}
	if code, _ := ask(one, "a\x00b"); code != 400 {
		t.Error("control characters")
	}
}

func TestExplainAccess(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	hand := r.add(r.human, NewItem{Sort: "thing", Kind: p("compute"), Name: p("VPS")})
	id := func(x string) string { return shop.ID + ":" + x }
	get := func(to, from string) (Access, int) {
		q := "/v1/access?to=" + to
		if from != "" {
			q += "&from=" + from
		}
		code, out := r.do(r.agent, "GET", q, nil)
		var a Access
		_ = json.Unmarshal([]byte(out), &a)
		return a, code
	}
	lb, _ := get(id("aws_lb.main"), "")
	db, _ := get(id("aws_db_instance.main"), "")
	if lb.Result != "direct" || db.Result != "through" || len(db.Steps) < 2 || db.Steps[0].From != "internet" || db.Steps[len(db.Steps)-1].To != id("aws_db_instance.main") {
		t.Errorf("%+v\n%+v", lb, db)
	}
	if a, _ := get(hand.ID, ""); a.Result != "unknown" {
		t.Error("something declared by hand was called safe")
	}
	// Like anyone outside, it can use what is open to everyone.
	if a, _ := get(id("aws_db_instance.main"), hand.ID); a.Result != "through" {
		t.Error(a.Result, a.Notes)
	}
	if _, code := get("nothing", ""); code != 404 {
		t.Error(code)
	}
}

func TestABuiltInAgentOnlyKeepsAReferenceAndALimit(t *testing.T) {
	r := start(t)
	ai := func(change func(*AI)) (int, string) {
		x := AI{Format: "chat", Address: "https://ai.example/v1", Model: "m-1", Key: "system", MonthlyTokens: new(int64(1000))}
		change(&x)
		return r.do(r.human, "POST", "/v1/agents", NewAgent{Name: "Helper", Ai: &x})
	}
	for name, f := range map[string]func(*AI){
		"clear":  func(x *AI) { x.Address = "http://ai.example/v1" },
		"like":   func(x *AI) { x.Address = "http://localhost.ai.example" },
		"user":   func(x *AI) { x.Address = "https://me:pw@ai.example" },
		"query":  func(x *AI) { x.Address = "https://ai.example?key=x" },
		"file":   func(x *AI) { x.Address = "file:///etc" },
		"key":    func(x *AI) { x.Key = "sk-a-real-key" },
		"format": func(x *AI) { x.Format = "other" },
		"model":  func(x *AI) { x.Model = "a b" },
		"limit":  func(x *AI) { x.MonthlyTokens = new(int64(-1)) },
	} {
		if code, out := ai(f); code != 400 {
			t.Error(name, code, out)
		}
	}
	code, out := ai(func(*AI) {})
	var a Agent
	if code != 200 || json.Unmarshal([]byte(out), &a) != nil || a.Ai == nil || len(a.Args) > 0 {
		t.Fatal(code, out)
	}
	b, _ := os.ReadFile(filepath.Join(r.dir, "agents", a.ID+".token"))
	key := string(b)
	for _, x := range []struct {
		who, method, path string
		body              any
		want              int
	}{
		{key, "GET", "/v1/self", nil, 200},
		{r.human, "GET", "/v1/self", nil, 404},
		{key, "POST", "/v1/self/usage", Used{Tokens: 999}, 200},
		{key, "POST", "/v1/self/usage", Used{}, 200},
		{key, "POST", "/v1/self/usage", Used{Tokens: -999}, 400},
		{key, "POST", "/v1/self/usage", Used{Tokens: 50}, 200}, // already spent, so counted
		{key, "POST", "/v1/self/usage", Used{}, 409},
		{key, "PATCH", "/v1/agents/" + a.ID, map[string]int{"monthlyTokens": 5000}, 403},
		{r.human, "PATCH", "/v1/agents/" + a.ID, map[string]int{"monthlyTokens": 5000}, 200},
		{key, "POST", "/v1/self/usage", Used{}, 200},
	} {
		if code, out := r.do(x.who, x.method, x.path, x.body); code != x.want {
			t.Errorf("%s %s %v: %d %s", x.method, x.path, x.body, code, out)
		}
	}
	// Another program has no use to count.
	_, other := r.connect("Codex")
	if code, _ := r.do(other, "POST", "/v1/self/usage", Used{Tokens: 1}); code != 400 {
		t.Error(code)
	}
}

// Two regions in one project, and an agent that sees only one of them.
func TestALimitedAgentHearsNothingOfTheRest(t *testing.T) {
	r := start(t)
	code := func(region string) string {
		return `provider "aws" { region = "` + region + `" }
			provider "aws" {
				alias  = "far"
				region = "us-east-1"
			}
			resource "aws_vpc" "v" {}
			resource "aws_security_group" "g" { vpc_id = aws_vpc.v.id }
			resource "aws_instance" "web" { vpc_security_group_ids = [aws_security_group.g.id] }
			variable "x" {}
			resource "aws_instance" "secret_payroll" {
				provider = aws.far
				vpc_security_group_ids = var.x
			}`
	}
	dir := t.TempDir()
	put := func(region string) {
		if err := os.WriteFile(filepath.Join(dir, "main.tf"), []byte(code(region)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	put("eu-west-3")
	company := r.add(r.human, NewItem{Sort: "place", Kind: p("group"), Name: p("Company")})
	x := r.importProject(dir, "")
	if code, out := r.do(r.human, "PUT", "/v1/projects/"+x.ID+"/place", MoveRequest{Place: &company.ID}); code != 200 {
		t.Fatal(out)
	}
	paris := place(t, r.world(""), "eu-west-3")
	a, key := r.connect("Limited", paris.ID)
	code2, out := r.do(key, "GET", "/v1/access?to="+x.ID+":aws_instance.web", nil)
	if code2 != 200 || strings.Contains(out, "payroll") || !strings.Contains(out, "outside what you see") {
		t.Error(code2, out)
	}
	if _, out := r.do(key, "GET", "/v1/world", nil); strings.Contains(out, company.ID) || strings.Contains(out, "payroll") {
		t.Error("the place above was named")
	}
	// What was filed by hand stays where it was when the code names another region.
	nas := r.add(r.human, NewItem{Sort: "thing", Kind: p("storage"), Name: p("NAS"), Parent: &paris.ID})
	put("eu-north-1")
	if code, out := r.do(r.human, "POST", "/v1/projects/"+x.ID+"/refresh", nil); code != 200 {
		t.Fatal(out)
	}
	w := r.world("")
	i := slices.IndexFunc(w.Things, func(t WorldThing) bool { return t.ID == nas.ID })
	if w.Things[i].Parent == nil || *w.Things[i].Parent != paris.ID || place(t, w, "eu-west-3").ID != paris.ID {
		t.Errorf("%+v", w.Things[i])
	}
	// Moving onto a place that already holds something else never widens what the agent sees.
	other := t.TempDir()
	if err := os.WriteFile(filepath.Join(other, "main.tf"), []byte(`provider "aws" { region = "eu-north-1" }
		resource "aws_instance" "private_other" {}`), 0o600); err != nil {
		t.Fatal(err)
	}
	r.importProject(other, "")
	var north string
	for _, q := range r.world("").Places {
		if q.Name == "eu-north-1" && slices.ContainsFunc(r.world(q.ID).Things, func(t WorldThing) bool { return t.ID == x.ID+":aws_instance.web" }) {
			north = q.ID
		}
	}
	if code, out := r.do(r.human, "PATCH", "/v1/agents/"+a.ID, map[string][]string{"places": {north}}); code != 200 {
		t.Fatal(out)
	}
	top := ""
	r.do(r.human, "PUT", "/v1/projects/"+x.ID+"/place", MoveRequest{Place: &top})
	if _, out := r.do(key, "GET", "/v1/world", nil); strings.Contains(out, "private_other") {
		t.Error("the agent sees more than before")
	}
}

func TestAnOpenStreamEndsWhenTheAgentIsLimited(t *testing.T) {
	r := start(t)
	paris := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	a, key := r.connect("Codex")
	c, _, err := websocket.Dial(t.Context(), strings.Replace(r.url, "http", "ws", 1)+"/v1/events", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + key}}})
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	r.do(r.human, "PATCH", "/v1/agents/"+a.ID, map[string][]string{"places": {paris.ID}})
	for {
		var e Event
		if err := wsjson.Read(t.Context(), c, &e); err != nil {
			break
		}
		if e.Type == "agent.changed" {
			t.Error("it still hears")
			break
		}
	}
}

func TestAnAgentCannotReachAnotherComputerByItsPath(t *testing.T) {
	r := start(t)
	for _, x := range []string{`\\server\share`, "//server/share"} {
		if code, out := r.do(r.agent, "POST", "/v1/detect", DetectRequest{Path: x}); code != 403 {
			t.Error(x, code, out)
		}
	}
}

func TestActivitySaysWhoDidWhatToWhat(t *testing.T) {
	r := start(t)
	list := func(token, query string) []Event {
		t.Helper()
		code, body := r.do(token, "GET", "/v1/activity"+query, nil)
		var es []Event
		if err := json.Unmarshal([]byte(body), &es); code != 200 || err != nil {
			t.Fatal(code, body)
		}
		return es
	}
	shop := r.importProject(copyOf(t, "back-office"), "")
	a, token := r.connect("Helper")
	office := r.add(token, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	if code, body := r.do(r.human, "DELETE", "/v1/world/items/"+office.ID, nil); code != 200 {
		t.Error(code, body)
	}
	if code, _ := r.do(token, "DELETE", "/v1/agents/"+a.ID, nil); code != 403 {
		t.Error(code)
	}
	if code, body := r.do(r.human, "DELETE", "/v1/agents/"+a.ID, nil); code != 200 {
		t.Error(code, body)
	}

	es := list(r.agent, "?target="+office.ID)
	if len(es) != 2 || es[0].Type != "item.removed" || es[1].Type != "item.added" {
		t.Fatalf("%+v", es)
	}
	if e := es[1]; e.Actor != "agent" || e.AgentName == nil || *e.AgentName != "Helper" || e.TargetName == nil || *e.TargetName != "Paris" || e.PersonName == nil || *e.PersonName != "Sara" {
		t.Errorf("%+v", e)
	}
	// A thing has the history of the code it comes from.
	if es := list(r.agent, "?target="+shop.ID+":azurerm_linux_virtual_machine.x"); len(es) != 1 || es[0].Type != "project.imported" || !strings.HasPrefix(*es[0].TargetName, "back-office") {
		t.Errorf("%+v", es)
	}
	all := list(r.agent, "?limit=200")
	if !slices.ContainsFunc(all, func(e Event) bool { return e.Type == "refused.removeAgent" && *e.AgentName == "Helper" }) {
		t.Error("the refusal is missing")
	}
	first := list(r.agent, "?limit=2")
	rest := list(r.agent, fmt.Sprintf("?before=%d", first[1].Seq))
	if len(first) != 2 || len(first)+len(rest) != len(all) || rest[0].Seq >= first[1].Seq {
		t.Errorf("%d and %d make %d", len(first), len(rest), len(all))
	}

	paris := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	_, limited := r.connect("Limited", paris.ID)
	if code, _ := r.do(limited, "GET", "/v1/activity", nil); code != 403 {
		t.Error("a limited agent read what was done elsewhere", code)
	}
}

func TestOneFamilyOfAI(t *testing.T) {
	r := start(t)
	ai := func(address string) *AI {
		return &AI{Format: "chat", Address: address, Model: "m-1", Key: "none", MonthlyTokens: new(int64(1000))}
	}
	add := func(want int, n NewAgent) (a Agent) {
		t.Helper()
		n.Name = "A"
		code, out := r.do(r.human, "POST", "/v1/agents", n)
		if code != want {
			t.Errorf("%+v: %d %s", n, code, out)
		}
		_ = json.Unmarshal([]byte(out), &a)
		return
	}
	is := func(want string) {
		t.Helper()
		var c AIChoice
		_, out := r.do(r.human, "GET", "/v1/ai", nil)
		_ = json.Unmarshal([]byte(out), &c)
		if text(c.Family) != want || len(c.Families) != len(Families) {
			t.Error(want, out)
		}
	}
	choose := func(want int, family string) {
		t.Helper()
		if code, out := r.do(r.human, "PUT", "/v1/ai", NewAIChoice{Family: family}); code != want {
			t.Error(family, code, out)
		}
	}
	is("")
	neutral := add(200, NewAgent{})
	is("") // only the person knows what it uses
	codex := add(200, NewAgent{Program: p("codex")})
	is("gpt")
	add(409, NewAgent{Program: p("claude-code")})
	add(409, NewAgent{Ai: ai("https://api.anthropic.com")})
	add(409, NewAgent{Ai: ai("https://ai.example/v1")})
	inside := add(200, NewAgent{Ai: ai("https://api.openai.com/v1")}) // the same AI, both ways
	if text(codex.Family) != "gpt" || text(inside.Family) != "gpt" || inside.URL != nil || inside.Key != nil {
		t.Errorf("%+v %+v", codex, inside)
	}
	choose(409, "claude")
	choose(400, "nobody")
	for _, a := range []Agent{codex, inside, neutral} {
		choose(409, "claude")
		r.do(r.human, "DELETE", "/v1/agents/"+a.ID, nil)
	}
	choose(200, "claude")
	is("claude")
	add(409, NewAgent{Program: p("codex")})
	add(200, NewAgent{Program: p("claude-code")})
	if code, _ := r.do(r.agent, "PUT", "/v1/ai", NewAIChoice{Family: "claude"}); code != 403 {
		t.Error("an agent chose the AI", code)
	}

	// Another AI is one address.
	r = start(t)
	choose(200, "other")
	add(200, NewAgent{Ai: ai("https://ai.example/v1")})
	add(200, NewAgent{Ai: ai("https://ai.example/v1/")})
	add(409, NewAgent{Ai: ai("https://second.example/v1")})
}

func TestTheListOfAIsFavoursNobody(t *testing.T) {
	names := []string{}
	for _, f := range Families[:len(Families)-1] {
		names = append(names, strings.ToLower(f.Name))
	}
	if !slices.IsSorted(names) || Families[len(Families)-1].ID != "other" {
		t.Error(names)
	}
}
