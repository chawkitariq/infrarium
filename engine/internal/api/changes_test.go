package api

import (
	"encoding/json"
	"fmt"
	"math"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/change"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

func get[T any](r *rig, token, method, path string, body any) T {
	r.t.Helper()
	code, out := r.do(token, method, path, body)
	var x T
	if code != 200 || json.Unmarshal([]byte(out), &x) != nil {
		r.t.Fatalf("%s %s: %d %s", method, path, code, out)
	}
	if strings.Contains(out, ":null,") || strings.Contains(out, ":null}") {
		r.t.Errorf("%s contains null", path)
	}
	return x
}

func ops(o ...Operation) NewChange {
	return NewChange{Title: "Second database", Why: p("One is not enough"), Operations: o}
}

func adding(sort OperationSort, o Operation) Operation {
	o.Do, o.Sort = OperationDoAdd, &sort
	return o
}

func effectOf(t *testing.T, p ChangePreview, id string) Effect {
	t.Helper()
	i := slices.IndexFunc(p.Effects, func(e Effect) bool { return e.ID == id })
	if i < 0 {
		t.Fatalf("nothing is said of %s: %+v", id, p.Effects)
	}
	return p.Effects[i]
}

// A proposal is seen with its cost and consequences, and changes nothing.
func TestAProposalShowsBeforeAndAfter(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	before := r.world("")
	db, web, lb := shop.ID+":aws_db_instance.main", shop.ID+":aws_instance.web[0]", shop.ID+":aws_lb.main"
	region := place(t, before, "eu-west-3")

	got := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(
		adding(OperationSortThing, Operation{Ref: p("cache"), Type: p("aws_elasticache_cluster"), Name: p("Shop cache"), Parent: &region.ID,
			Facts: &[]NamedValue{{Name: "Size", Value: "cache.t3.micro"}, {Name: "Engine", Value: "redis"}, {Name: "Nodes", Value: "1"}}}),
		adding(OperationSortLink, Operation{Kind: p("connects"), From: &web, To: p("cache")}),
		Operation{Do: OperationDoChange, ID: &db, Facts: &[]NamedValue{{Name: "Size", Value: "db.t4g.medium"}}},
	))
	cache := got.Effects[0]
	if cache.Does != EffectDoesCreate || cache.Certainty != EffectCertaintyEstimated || effectOf(t, got, db).Does != EffectDoesUpdate {
		t.Errorf("effects: %+v", got.Effects)
	}
	if !slices.ContainsFunc(got.Hits, func(h Hit) bool { return h.ID == db && h.What == MayStop }) ||
		!slices.ContainsFunc(got.Hits, func(h Hit) bool { return h.ID == web && h.What == Waits && val(h.About) == db }) {
		t.Errorf("who is affected: %+v", got.Hits)
	}
	// Paris: cache.t3.micro, then the database from small to medium with its copy.
	if len(got.Costs) != 1 || got.Costs[0].Before == nil || got.CostUnknown != 0 || !(got.Costs[0].Monthly > *got.Costs[0].Before && *got.Costs[0].Before > 50) {
		t.Errorf("cost: %+v, %d unknown", got.Costs, got.CostUnknown)
	}
	i := slices.IndexFunc(got.World.Things, func(x WorldThing) bool { return x.ID == db })
	if x := got.World.Things[i]; x.Lifecycle != WorldThingLifecycleUpdate || x.Was == nil || (*x.Was)[0].Value != "db.t4g.small" {
		t.Errorf("the database in the preview: %+v", x)
	}
	if len(got.Lost) != 0 || len(got.Opens) != 0 {
		t.Errorf("lost %v, opens %v", got.Lost, got.Opens)
	}

	a, _ := json.Marshal(before.Things)
	b, _ := json.Marshal(r.world("").Things)
	if string(a) != string(b) {
		t.Error("a proposal changed the described world")
	}
	if list := get[[]Change](r, r.human, "GET", "/v1/changes", nil); len(list) != 1 || list[0].ID != got.Change.ID || *list[0].Actor != ChangeActorAgent {
		t.Errorf("waiting: %+v", list)
	}

	// Asking for something else replaces it.
	other := ops(Operation{Do: OperationDoRemove, ID: &db}, Operation{Do: OperationDoRemove, From: p("internet"), To: &lb})
	other.Replaces = &got.Change.ID
	gone := get[ChangePreview](r, r.agent, "POST", "/v1/changes", other)
	if !slices.Contains(gone.Lost, db) || !slices.ContainsFunc(gone.Hits, func(h Hit) bool { return h.ID == web && h.What == Loses }) {
		t.Errorf("removing the database: lost %v, %+v", gone.Lost, gone.Hits)
	}
	if gone.Costs[0].Monthly != 0 || *gone.Costs[0].Before == 0 {
		t.Errorf("removing it: %+v", gone.Costs)
	}
	if list := get[[]Change](r, r.human, "GET", "/v1/changes", nil); len(list) != 1 || list[0].ID != gone.Change.ID {
		t.Errorf("after the replacement: %+v", list)
	}
	if list := get[[]Change](r, r.human, "DELETE", "/v1/changes/"+gone.Change.ID, nil); len(list) != 0 {
		t.Errorf("after the refusal: %+v", list)
	}
	if code, _ := r.do(r.human, "DELETE", "/v1/changes/"+gone.Change.ID, nil); code != 409 {
		t.Error("refused twice", code)
	}
	if x := get[ChangePreview](r, r.human, "GET", "/v1/changes/"+gone.Change.ID, nil); x.Change.State != Refused {
		t.Errorf("state: %s", x.Change.State)
	}
}

func TestAProposalSaysWhatIsWrongWithIt(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	vpc := shop.ID + ":module.network.aws_vpc.main"
	got := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(
		adding(OperationSortThing, Operation{Ref: p("net"), Type: p("aws_subnet"), Name: p("New subnet"), Parent: &vpc,
			Facts: &[]NamedValue{{Name: "Zone", Value: "eu-west-3a"}, {Name: "Addresses", Value: "10.0.0.0/16"}}}),
		adding(OperationSortThing, Operation{Ref: p("lb"), Type: p("aws_lb"), Name: p("Admin"), Parent: p("net")}),
		adding(OperationSortThing, Operation{Ref: p("db"), Type: p("aws_db_instance"), Name: p("Reports"), Parent: p("net")}),
		adding(OperationSortThing, Operation{Type: p("aws_quantum"), Name: p("Odd"), Parent: p("net")}),
		adding(OperationSortLink, Operation{Kind: p("allows"), From: p("internet"), To: p("db"), Name: p("5432")}),
	))
	for _, w := range []FindingWhat{OneZone, PublicDatabase, SameAddresses} {
		if !slices.ContainsFunc(got.Findings, func(f Finding) bool { return f.What == w }) {
			t.Errorf("%s was not found: %+v", w, got.Findings)
		}
	}
	if len(got.Opens) != 1 || val(got.Opens[0].Label) != "5432" || got.CostUnknown != 2 {
		t.Errorf("opens %+v, %d unknown prices", got.Opens, got.CostUnknown)
	}
	if !slices.ContainsFunc(got.Effects, func(e Effect) bool { return e.Certainty == EffectCertaintyUnknown }) {
		t.Error("a type nobody knows has an unknown effect")
	}

	for name, bad := range map[string]NewChange{
		"nothing":           ops(),
		"an unknown id":     ops(Operation{Do: OperationDoRemove, ID: p("thg_nothing")}),
		"an unknown place":  ops(adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("x"), Parent: p("plc_no")})),
		"an unknown kind":   ops(adding(OperationSortThing, Operation{Kind: p("magic"), Name: p("x")})),
		"an unknown action": ops(Operation{Do: "explode", ID: &vpc}),
		"the internet":      ops(Operation{Do: OperationDoRemove, ID: p("internet")}),
		"no title":          {Operations: []Operation{{Do: OperationDoRemove, ID: &vpc}}},
	} {
		if code, out := r.do(r.agent, "POST", "/v1/changes", bad); code != 400 {
			t.Errorf("%s: %d %s", name, code, out)
		}
	}
}

func TestAProposalBecomesOutdated(t *testing.T) {
	r := start(t)
	nas := r.add(r.human, NewItem{Sort: "thing", Kind: p("storage"), Name: p("File server")})
	got := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(Operation{Do: OperationDoRemove, ID: &nas.ID}))
	if !slices.Contains(got.Lost, nas.ID) {
		t.Errorf("a file server holds data: %+v", got.Lost)
	}
	r.do(r.human, "DELETE", "/v1/world/items/"+nas.ID, nil)
	if list := get[[]Change](r, r.human, "GET", "/v1/changes", nil); len(list) != 1 || list[0].State != Outdated {
		t.Errorf("%+v", list)
	}
	if x := get[ChangePreview](r, r.human, "GET", "/v1/changes/"+got.Change.ID, nil); x.Change.State != Outdated || len(x.Effects) != 0 {
		t.Errorf("%+v", x)
	}
}

// A limited agent proposes inside its places, sees only its own proposals, and
// nobody but a human refuses for others.
func TestProposalsKeepToTheirPlaces(t *testing.T) {
	r := start(t)
	paris := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	lyon := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Lyon")})
	there := r.add(r.human, NewItem{Sort: "thing", Kind: p("compute"), Name: p("Lyon server"), Parent: &lyon.ID})
	others := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(Operation{Do: OperationDoRemove, ID: &there.ID}))
	_, key := r.connect("Limited", paris.ID)
	server := func(parent *string) NewChange {
		return ops(adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("x"), Parent: parent}))
	}
	mine := get[ChangePreview](r, key, "POST", "/v1/changes", server(&paris.ID))
	for name, c := range map[string]struct {
		body NewChange
		want int
	}{
		"elsewhere": {server(&lyon.ID), 400}, "at the top": {server(nil), 403},
		"what it does not see": {ops(Operation{Do: OperationDoRemove, ID: &there.ID}), 400},
		"its own place":        {ops(Operation{Do: OperationDoRemove, ID: &paris.ID}), 403},
	} {
		if code, out := r.do(key, "POST", "/v1/changes", c.body); code != c.want || strings.Contains(out, "Lyon") {
			t.Errorf("%s: %d %s", name, code, out)
		}
	}
	if list := get[[]Change](r, key, "GET", "/v1/changes", nil); len(list) != 1 || list[0].ID != mine.Change.ID {
		t.Errorf("it sees %+v", list)
	}
	if code, _ := r.do(key, "GET", "/v1/changes/"+others.Change.ID, nil); code != 404 {
		t.Error("it read the proposal of another", code)
	}
	if code, _ := r.do(r.agent, "DELETE", "/v1/changes/"+mine.Change.ID, nil); code != 403 {
		t.Error("an agent refused the proposal of another", code)
	}
	if list := get[[]Change](r, key, "DELETE", "/v1/changes/"+mine.Change.ID, nil); len(list) != 0 {
		t.Errorf("after withdrawing: %+v", list)
	}
}

func TestCosts(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	office := r.importProject(copyOf(t, "back-office"), "")
	c := get[Costs](r, r.agent, "GET", "/v1/costs", nil)
	of := func(c Costs, id string) ThingCost {
		i := slices.IndexFunc(c.Items, func(x ThingCost) bool { return x.ID == id })
		if i < 0 {
			t.Fatalf("no cost for %s", id)
		}
		return c.Items[i]
	}
	web, vm := shop.ID+":aws_instance.web[0]", office.ID+":azurerm_linux_virtual_machine.app"
	if x := of(c, web); x.Monthly == nil || *x.Monthly != 17.23 || *x.Currency != "USD" || x.Source != Official {
		t.Errorf("a t3.small in Paris: %+v", x)
	}
	if x := of(c, vm); x.Monthly != nil || *x.Why != ThingCostWhyNoPrice {
		t.Errorf("Azure has no price here: %+v", x)
	}
	if len(c.Totals) != 1 || c.Unknown == 0 {
		t.Errorf("totals %+v, %d unknown", c.Totals, c.Unknown)
	}
	sum := 0.0
	for _, x := range c.Items {
		if x.Monthly != nil {
			sum += *x.Monthly
		}
	}
	if math.Abs(sum-c.Totals[0].Monthly) > 0.1 {
		t.Errorf("the total is %v and its parts %v", c.Totals[0].Monthly, sum)
	}
	if more := get[Costs](r, r.agent, "GET", "/v1/costs?traffic=1000", nil); more.Totals[0].Monthly <= c.Totals[0].Monthly {
		t.Error("ten times the traffic costs nothing more")
	}
	net := get[Costs](r, r.agent, "GET", "/v1/costs?within="+shop.ID+":module.network.aws_vpc.main", nil)
	if x := of(net, web); x.Monthly == nil {
		t.Errorf("seen from inside, the region is lost: %+v", x)
	}

	path := "/v1/costs/" + vm
	if code, _ := r.do(r.agent, "PUT", path, OwnPrice{Monthly: 1, Currency: "EUR"}); code != 403 {
		t.Error("an agent gave a price", code)
	}
	for _, bad := range []OwnPrice{{Monthly: -1, Currency: "EUR"}, {Monthly: 1, Currency: "euros"}} {
		if code, _ := r.do(r.human, "PUT", path, bad); code != 400 {
			t.Error("accepted", bad)
		}
	}
	if x := get[ThingCost](r, r.human, "PUT", path, OwnPrice{Monthly: 31.5, Currency: "eur"}); *x.Monthly != 31.5 || x.Source != Own {
		t.Errorf("own price: %+v", x)
	}
	c2 := get[Costs](r, r.agent, "GET", "/v1/costs", nil)
	if len(c2.Totals) != 2 || c2.Totals[0].Currency != "EUR" || c2.Totals[0].Monthly != 31.5 || c2.Totals[1].Monthly != c.Totals[0].Monthly || c2.Unknown != c.Unknown-1 {
		t.Errorf("two currencies are never added: %+v", c2.Totals)
	}
	if x := get[ThingCost](r, r.human, "DELETE", path, nil); x.Monthly != nil {
		t.Errorf("after removing it: %+v", x)
	}
}

// A person only says "a server, here": the place says which provider makes it.
func TestAPlainWishHasAPrice(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	net := shop.ID + ":module.network.aws_vpc.main"
	wish := adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("Web server 3"), Parent: &net, Facts: &[]NamedValue{{Name: "Size", Value: "t3.small"}}})
	got := get[ChangePreview](r, r.human, "POST", "/v1/changes", ops(wish))
	if len(got.Costs) != 1 || got.Costs[0].Monthly != 17.23 || got.CostUnknown != 0 {
		t.Errorf("cost: %+v, %d unknown", got.Costs, got.CostUnknown)
	}
	if e := got.Effects[0]; e.Certainty != EffectCertaintyEstimated {
		t.Errorf("effect: %+v", e)
	}
	// Where no provider is known, nothing is guessed.
	wish.Parent = nil
	if got := get[ChangePreview](r, r.human, "POST", "/v1/changes", ops(wish)); got.CostUnknown != 1 {
		t.Errorf("a price from nowhere: %+v", got.Costs)
	}
}

// What the code of a compared project would do is a change too, worked out by
// the tool.
func TestTheCodeOfAComparedProjectIsAChange(t *testing.T) {
	r := start(t)
	status, scene, _ := r.compared(copyOf(t, "built-in"))
	if status != 200 {
		t.Fatal(status)
	}
	id := scene.Project.ID
	list := get[[]Change](r, r.human, "GET", "/v1/changes", nil)
	if len(list) != 1 || list[0].ID != id || val(list[0].Project) != id || list[0].Actor != nil {
		t.Fatalf("%+v", list)
	}
	x := get[ChangePreview](r, r.human, "GET", "/v1/changes/"+id, nil)
	if len(x.Effects) != 2 || x.Effects[0].Certainty != EffectCertaintyCalculated || x.Effects[0].Does != EffectDoesCreate {
		t.Errorf("%+v", x.Effects)
	}
	if code, _ := r.do(r.human, "DELETE", "/v1/changes/"+id, nil); code != 400 {
		t.Error("the code itself cannot be refused here", code)
	}
}

// New tables come beside the data that is already there.
func TestProposalsStayAfterARestart(t *testing.T) {
	r := start(t)
	r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("x")})))
	again, aside, err := store.Open(filepath.Join(r.dir))
	if err != nil || aside != "" {
		t.Fatal(err, aside)
	}
	defer again.Close()
	if list, err := again.Waiting(); err != nil || len(list) != 1 || len(list[0].Operations) != 1 {
		t.Errorf("%v %+v", err, list)
	}
}

func val(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// What cannot be judged is said, never told as harmless.
func TestAProposalHidesNoDanger(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	db, web, vpc := shop.ID+":aws_db_instance.main", shop.ID+":aws_instance.web[0]", shop.ID+":module.network.aws_vpc.main"
	set := func(name, value string) Operation {
		return Operation{Do: OperationDoChange, ID: &db, Facts: &[]NamedValue{{Name: name, Value: value}}}
	}
	look := func(o ...Operation) ChangePreview {
		t.Helper()
		x := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(o...))
		r.do(r.agent, "DELETE", "/v1/changes/"+x.Change.ID, nil)
		return x
	}
	for name, o := range map[string]Operation{"another engine": set("Engine", "mysql"), "encryption": set("Encrypted", "No"), "a smaller disk": set("Storage (GB)", "5"),
		"another place": {Do: OperationDoChange, ID: &db, Parent: p("top")}, "the place that holds it": {Do: OperationDoChange, ID: &vpc, Parent: p("top")}} {
		if x := look(o); !x.DataUnclear {
			t.Errorf("%s: nothing is said of the data", name)
		}
	}
	if x := look(set("Storage (GB)", "5000")); x.DataUnclear || x.AccessUnclear {
		t.Error("a larger disk keeps its data")
	}
	if x := look(set("Backups kept (days)", "0")); !slices.ContainsFunc(x.Hits, func(h Hit) bool { return h.ID == db && h.What == Unprotected }) {
		t.Errorf("no more backups: %+v", x.Hits)
	}
	if x := look(adding(OperationSortThing, Operation{Type: p("aws_security_group_rule"), Name: p("All"), Parent: &vpc})); !x.AccessUnclear {
		t.Error("a new access rule is not told")
	}
	if x := look(adding(OperationSortLink, Operation{Kind: p("connects"), From: p("internet"), To: &db})); len(x.Opens) != 1 || len(x.Effects) != 1 {
		t.Errorf("a link from the internet: %+v %+v", x.Opens, x.Effects)
	}
	subnet := adding(OperationSortThing, Operation{Ref: p("n"), Type: p("aws_eip"), Name: p("Address"), Parent: p("top")})
	if x := look(subnet); x.CostUnknown != 1 {
		t.Errorf("an address without a region: %+v, %d unknown", x.Costs, x.CostUnknown)
	}
	for name, o := range map[string][]Operation{
		"changed after its removal": {{Do: OperationDoRemove, ID: &db}, set("Size", "db.t4g.large")},
		"inside itself":             {{Do: OperationDoChange, ID: &vpc, Parent: &vpc}},
		"in what it holds":          {adding(OperationSortThing, Operation{Ref: p("in"), Type: p("aws_subnet"), Name: p("x"), Parent: &vpc}), {Do: OperationDoChange, ID: &vpc, Parent: p("in")}},
		"added then removed":        {subnet, {Do: OperationDoRemove, ID: p("n")}},
		"linked after its removal":  {{Do: OperationDoRemove, ID: &db}, adding(OperationSortLink, Operation{Kind: p("connects"), From: &web, To: &db})},
	} {
		if code, out := r.do(r.agent, "POST", "/v1/changes", ops(o...)); code != 400 {
			t.Errorf("%s: %d %s", name, code, out)
		}
	}
	for _, v := range []string{"NaN", "Inf", "1e300", "-1"} {
		if x := look(adding(OperationSortThing, Operation{Type: p("aws_ebs_volume"), Name: p("Disk"), Parent: &vpc, Facts: &[]NamedValue{{Name: "Size", Value: v}}})); x.CostUnknown != 1 {
			t.Errorf("a disk of %s: %+v", v, x.Costs)
		}
	}
}

// The code of a project that opens an existing database says that access changes.
func TestANewRuleOnWhatExistsIsToCheck(t *testing.T) {
	thing := func(id, kind, prominence, lifecycle string) world.Thing {
		return world.Thing{Source: "prj_1", Thing: model.Thing{ID: id, Kind: kind, Prominence: prominence, Lifecycle: lifecycle, DataClass: "stateless"}}
	}
	w := world.World{Things: []world.Thing{thing("db", "database", "block", "present"), thing("rule", "policy", "detail", "create")}}
	if !change.Compared(w, "prj_1").AccessUnclear {
		t.Error("nothing is said of the new rule")
	}
	w.Things[0].Lifecycle = "create"
	if change.Compared(w, "prj_1").AccessUnclear {
		t.Error("when all is new, its links say all that opens")
	}
}

func TestOnlyAHumanEndsWhatAHumanProposed(t *testing.T) {
	r := start(t)
	site := r.add(r.human, NewItem{Sort: "place", Kind: p("site"), Name: p("Paris")})
	server := ops(adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("x"), Parent: &site.ID}))
	his := get[ChangePreview](r, r.human, "POST", "/v1/changes", server)
	server.Replaces = &his.Change.ID
	if code, _ := r.do(r.agent, "POST", "/v1/changes", server); code != 403 {
		t.Error("an agent replaced the proposal of a human", code)
	}
	server.Replaces = nil
	var last ChangePreview
	for range maxProposals - 1 {
		last = get[ChangePreview](r, r.agent, "POST", "/v1/changes", server)
	}
	if code, _ := r.do(r.agent, "POST", "/v1/changes", server); code != 409 {
		t.Error("no limit", code)
	}
	server.Replaces = &last.Change.ID
	get[ChangePreview](r, r.agent, "POST", "/v1/changes", server)
}

// The region above its places still gives an agent, and then the human, a price.
func TestALimitedAgentGetsAPrice(t *testing.T) {
	r := start(t)
	shop := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	vpc := shop.ID + ":module.network.aws_vpc.main"
	_, key := r.connect("Limited", vpc)
	x := get[ChangePreview](r, key, "POST", "/v1/changes", ops(adding(OperationSortThing, Operation{Kind: p("compute"), Name: p("x"), Parent: &vpc, Facts: &[]NamedValue{{Name: "Size", Value: "t3.small"}}})))
	if len(x.Costs) != 1 || x.CostUnknown != 0 || x.Costs[0].Monthly < 5 {
		t.Errorf("%+v, %d unknown", x.Costs, x.CostUnknown)
	}
}

// A price given for what a thing was no longer holds once it changes.
func TestAnOwnPriceEndsWithAChange(t *testing.T) {
	r := start(t)
	s := r.add(r.human, NewItem{Sort: "thing", Kind: p("compute"), Name: p("Server")})
	r.do(r.human, "PUT", "/v1/costs/"+s.ID, OwnPrice{Monthly: 30, Currency: "EUR"})
	x := get[ChangePreview](r, r.agent, "POST", "/v1/changes", ops(Operation{Do: OperationDoChange, ID: &s.ID, Facts: &[]NamedValue{{Name: "Size", Value: "64 CPU"}}}))
	if x.CostUnknown != 1 || len(x.Hits) != 1 {
		t.Errorf("%+v, %d unknown, %+v", x.Costs, x.CostUnknown, x.Hits)
	}
}

func TestALargeWorldStaysQuick(t *testing.T) {
	w := world.World{Places: []world.Place{{Place: model.Place{ID: "a"}}}}
	for i := range 5000 {
		w.Things = append(w.Things, world.Thing{Thing: model.Thing{ID: fmt.Sprint("t", i), Parent: "a", Kind: "compute", Prominence: "block"}})
	}
	var all []change.Operation
	for i := range 100 {
		all = append(all, change.Operation{Do: "remove", ID: fmt.Sprint("t", i)})
	}
	from := time.Now()
	if _, err := change.Propose(w, "chg", all, opentofu.About); err != nil {
		t.Fatal(err)
	}
	if d := time.Since(from); d > 2*time.Second {
		t.Errorf("it took %s", d)
	} else {
		t.Log(d)
	}
}

func TestDatabaseWithoutPublicAddressIsNotReachable(t *testing.T) {
	db := world.Thing{Thing: model.Thing{ID: "db", Kind: "database", Prominence: "block", Lifecycle: "found", Facts: []model.Fact{{Name: model.OpenToInternet, Value: "No"}}}}
	w := world.World{Things: []world.Thing{db}, Links: []world.Link{{Link: model.Link{From: world.Internet, To: "db", Kind: "allows"}}}}
	if f := change.Check(w); len(f) != 0 {
		t.Error(f)
	}
	w.Things[0].Facts[0].Value = "Yes"
	if f := change.Check(w); len(f) != 1 {
		t.Error(f)
	}
}
