package tools

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

type (
	costsIn struct {
		Within  string   `json:"within,omitempty" jsonschema:"id of a place or network, to see only what it holds"`
		Traffic *float64 `json:"traffic,omitempty" jsonschema:"GB that each public load balancer sends out in a month. 100 without it"`
	}
	changeID struct {
		Change string `json:"change" jsonschema:"id of the change, from change_list"`
	}
	operation struct {
		Do       string `json:"do" jsonschema:"add, change or remove"`
		Ref      string `json:"ref,omitempty" jsonschema:"a short name for what is added. Later operations can use it as id, parent, from or to"`
		ID       string `json:"id,omitempty" jsonschema:"id of what is changed or removed. A place or a network is removed with all it holds"`
		Sort     string `json:"sort,omitempty" jsonschema:"for add: place, thing or link"`
		Kind     string `json:"kind,omitempty" jsonschema:"for add: the same words as in item_add. For a link, also allows (an access) and routes_to (traffic)"`
		Type     string `json:"type,omitempty" jsonschema:"for a thing: its resource type in OpenTofu, such as aws_instance, aws_subnet or cloudflare_r2_bucket. Give it when there is one: the price and the consequences come from it"`
		Name     string `json:"name,omitempty" jsonschema:"its name, or its new name"`
		Provider string `json:"provider,omitempty" jsonschema:"short name of the provider, when there is no type"`
		Parent   string `json:"parent,omitempty" jsonschema:"id or ref of the place or network that holds it. For a cloud resource: its region or subnet, which gives the price"`
		From     string `json:"from,omitempty" jsonschema:"for a link: id or ref of one end, or internet"`
		To       string `json:"to,omitempty" jsonschema:"for a link: id or ref of the other end"`
		Facts    []fact `json:"facts,omitempty" jsonschema:"settings, with the names seen in thing_get: Size (t3.small), Engine, Storage (GB), Standby copy (Yes or No), Zone, Addresses, Type"`
	}
	proposeIn struct {
		Title      string      `json:"title" jsonschema:"the change in a few words, in the person's language"`
		Why        string      `json:"why,omitempty" jsonschema:"why, in one or two sentences, in the person's language"`
		Replaces   string      `json:"replaces,omitempty" jsonschema:"id of your own earlier proposal that it takes the place of, when the person asked for something else"`
		Operations []operation `json:"operations" jsonschema:"what changes, in the order it would happen. 100 at most"`
	}
)

var changeTools = []Tool{
	tool(Tool{Name: "change_propose", Title: "Propose a change", Covers: []string{"proposeChange"},
		Description: "Propose to create, change or remove something in the real infrastructure. The person sees it in the 3D world, before and after, with its cost and consequences. Answers what it would do: read it, and correct your proposal with replaces when it shows a mistake. Nothing real changes, and nothing can be applied yet. To describe what already exists, use item_add instead."}, propose),
	tool(Tool{Name: "change_list", Title: "List the changes that wait", ReadOnly: true, Covers: []string{"listChanges"},
		Description: "Changes that wait for the person: proposals, and what the code of a compared project would do."}, changes),
	tool(Tool{Name: "change_get", Title: "See what a change would do", ReadOnly: true, Covers: []string{"getChange"},
		Description: "What a change creates, changes and removes, who it affects, its cost, new accesses, data that would be lost, and design mistakes it brings."}, getChange),
	tool(Tool{Name: "change_withdraw", Title: "Withdraw a proposal", Covers: []string{"closeChange"},
		Description: "Take back a change that you proposed yourself. Only the person can refuse the others."}, withdraw),
	tool(Tool{Name: "costs_get", Title: "See the costs", ReadOnly: true, Covers: []string{"getCosts"},
		Description: "What things cost each month, the largest first, what is assumed, and what has no known price. Never complete it with a price of your own: say that it is not known."}, costs),
	tool(Tool{Name: "design_check", Title: "Check the design", ReadOnly: true, Covers: []string{"checkDesign"},
		Description: "Known mistakes in how things are laid out, such as a load balancer in one zone or a database open to the internet."}, checks),
}

func init() { All = append(All, changeTools...) }

func namesOf(w api.World) map[string]string {
	name := map[string]string{}
	for _, p := range w.Places {
		name[p.ID] = line(p.Name)
	}
	for _, t := range w.Things {
		name[t.ID] = line(t.Name)
	}
	name[world.Internet] = "the internet"
	for _, l := range w.Links {
		if l.ID != nil {
			name[*l.ID] = "the link from " + name[l.From] + " to " + name[l.To]
		}
	}
	return name
}

func propose(ctx context.Context, call Call, in proposeIn) (string, error) {
	body := api.NewChange{Title: in.Title, Why: optional(in.Why), Replaces: optional(in.Replaces), Operations: []api.Operation{}}
	for _, o := range in.Operations {
		x := api.Operation{Do: api.OperationDo(o.Do), Ref: optional(o.Ref), ID: optional(o.ID), Kind: optional(o.Kind), Type: optional(o.Type), Name: optional(o.Name),
			Provider: optional(o.Provider), Parent: optional(o.Parent), From: optional(o.From), To: optional(o.To), Facts: facts(o.Facts)}
		if o.Sort != "" {
			s := api.OperationSort(o.Sort)
			x.Sort = &s
		}
		body.Operations = append(body.Operations, x)
	}
	var p api.ChangePreview
	if err := call(ctx, "POST", "/v1/changes", body, &p); err != nil {
		return "", err
	}
	return "Proposed. The person can see it under Changes. Estimated by Infrarium, until its code is written and planned.\n" + previewed(p), nil
}

func getChange(ctx context.Context, call Call, in changeID) (string, error) {
	var p api.ChangePreview
	if err := call(ctx, "GET", "/v1/changes/"+url.PathEscape(in.Change), nil, &p); err != nil {
		return "", err
	}
	return previewed(p), nil
}

func money(v float64, currency string) string { return fmt.Sprintf("%.2f %s", v, currency) }

var (
	hitSays = map[string]string{"loses": "loses %s", "stops": "stops while it is replaced", "unreached": "is no longer reached through %s", "unprotected": "loses its backup, %s",
		"waits": "may have to wait for %s", "may_stop": "may stop for a moment"}
	findingSays = map[string]string{"one_zone": "is in a single zone, so one failure stops it", "public_database": "is a database open to the internet",
		"no_way_out": "has no way out to the internet, for updates for example", "same_addresses": "uses the same addresses as %s"}
	assumeSays = map[string]string{"all_month": "running all month", "linux": "Linux", "without_disk": "without its disk", "without_speed": "without paid disk speed", "without_backups": "without backups beyond the free part",
		"traffic": "with the given traffic", "without_traffic": "without its traffic", "without_servers": "without its servers", "without_requests": "without requests", "free": "free by itself"}
	whySays = map[string]string{"no_price": "no price list for it", "usage": "depends on how much it is used", "size": "its size is not known", "region": "its region is not known", "not_listed": "not in the price list for this region"}
)

func said(pattern string, about string) string {
	if strings.Contains(pattern, "%s") {
		return fmt.Sprintf(pattern, about)
	}
	return pattern
}

func previewed(p api.ChangePreview) string {
	name := namesOf(p.World)
	c := p.Change
	out := []string{fmt.Sprintf("%s (id %s, %s)", line(c.Title), c.ID, c.State)}
	if c.Project != nil {
		out[0] += ", worked out by the tool from the code of this project"
	}
	if c.State == api.Outdated {
		return dataNote + out[0] + "\nWhat it needs is no longer there. Propose it again."
	}
	part := func(title string, lines []string) {
		if len(lines) > maxFound {
			lines = append(lines[:maxFound:maxFound], fmt.Sprintf("- ... and %d more", len(lines)-maxFound))
		}
		if len(lines) > 0 {
			out = append(append(out, "", title), lines...)
		}
	}
	var lines []string
	for _, e := range p.Effects {
		lines = append(lines, fmt.Sprintf("- %s %s (id %s, %s)", e.Does, name[e.ID], e.ID, e.Certainty))
	}
	part("What changes:", lines)
	lines = nil
	for _, h := range p.Hits {
		say := said(hitSays[string(h.What)], name[val(h.About)])
		if h.What == api.Unprotected && h.About == nil {
			say = "is no longer backed up"
		}
		lines = append(lines, "- "+name[h.ID]+" "+say)
	}
	part("Consequences, estimated from the known links:", lines)
	lines = nil
	for _, f := range p.Findings {
		lines = append(lines, "- "+name[f.ID]+" "+said(findingSays[string(f.What)], name[val(f.About)]))
	}
	part("Design mistakes it would bring:", lines)
	lines = nil
	for _, t := range p.Costs {
		was := 0.0
		if t.Before != nil {
			was = *t.Before
		}
		lines = append(lines, fmt.Sprintf("- %s each month for what changes, now %s", money(t.Monthly, t.Currency), money(was, t.Currency)))
	}
	if p.CostUnknown > 0 {
		lines = append(lines, "- Price not known for "+plural(p.CostUnknown, "thing")+", not counted")
	}
	part("Cost:", lines)
	lines = nil
	for _, l := range p.Opens {
		lines = append(lines, "- The internet reaches "+name[l.To]+" "+line(val(l.Label)))
	}
	if p.AccessUnclear {
		lines = append(lines, "- What access changes was not compared, or is not known. Check it.")
	}
	part("New accesses:", lines)
	lines = nil
	for _, x := range p.Lost {
		lines = append(lines, "- The data of "+name[x]+" would be lost")
	}
	if p.DataUnclear {
		lines = append(lines, "- Data may be at risk: something goes away, moves, or changes in a way that Infrarium cannot judge. Check it.")
	}
	part("Data:", lines)
	return dataNote + strings.Join(out, "\n")
}

func changes(ctx context.Context, call Call, _ noneIn) (string, error) {
	var list []api.Change
	if err := call(ctx, "GET", "/v1/changes", nil, &list); err != nil {
		return "", err
	}
	if len(list) == 0 {
		return "No change waits.", nil
	}
	var out []string
	for _, c := range list {
		by := "proposed by the person"
		if c.Project != nil {
			by = "from the code of this project"
		} else if c.Actor != nil && *c.Actor == api.ChangeActorAgent {
			by = "proposed from the command line"
			if c.AgentName != nil {
				by = "proposed by agent " + line(*c.AgentName)
			}
		}
		x := fmt.Sprintf("- %s (id %s), %s, %s", line(c.Title), c.ID, by, ago(c.At))
		if c.State == api.Outdated {
			x += ", outdated: what it needs is no longer there"
		}
		out = append(out, x)
	}
	return dataNote + strings.Join(out, "\n"), nil
}

func withdraw(ctx context.Context, call Call, in changeID) (string, error) {
	return "Withdrawn.", call(ctx, "DELETE", "/v1/changes/"+url.PathEscape(in.Change), nil, &[]api.Change{})
}

func costs(ctx context.Context, call Call, in costsIn) (string, error) {
	q := url.Values{}
	if in.Within != "" {
		q.Set("within", in.Within)
	}
	if in.Traffic != nil {
		q.Set("traffic", fmt.Sprint(*in.Traffic))
	}
	var c api.Costs
	if err := call(ctx, "GET", "/v1/costs?"+q.Encode(), nil, &c); err != nil {
		return "", err
	}
	w, err := getWorld(ctx, call, "")
	if err != nil {
		return "", err
	}
	name := namesOf(w)
	var out []string
	for _, t := range c.Totals {
		out = append(out, money(t.Monthly, t.Currency)+" each month, estimated.")
	}
	if c.Unknown > 0 {
		out = append(out, "Not counted: "+plural(c.Unknown, "thing")+" whose price is not known.")
	}
	if len(c.Items) == 0 {
		return "Nothing here has a cost.", nil
	}
	out = append(out, "")
	for i, x := range c.Items {
		if i == maxLines {
			out = append(out, fmt.Sprintf("... and %d more.", len(c.Items)-maxLines))
			break
		}
		s := fmt.Sprintf("- %s (id %s): ", name[x.ID], x.ID)
		if x.Monthly == nil {
			s += "not known"
			if x.Why != nil {
				s += ", " + whySays[string(*x.Why)]
			}
		} else {
			s += money(*x.Monthly, val(x.Currency)) + map[string]string{"own": ", price given by the person", "official": ", public price"}[string(x.Source)] + " of " + val(x.Date)
			for _, a := range x.Assumes {
				s += ", " + assumeSays[string(a)]
			}
		}
		out = append(out, s)
	}
	for _, s := range c.Savings {
		out = append(out, fmt.Sprintf("Saving: %s could use a gp3 disk instead of gp2, %s less each month.", name[s.ID], money(*s.Monthly, val(s.Currency))))
	}
	return dataNote + strings.Join(out, "\n"), nil
}

func checks(ctx context.Context, call Call, in overviewIn) (string, error) {
	path := "/v1/checks"
	if in.Within != "" {
		path += "?within=" + url.QueryEscape(in.Within)
	}
	var list []api.Finding
	if err := call(ctx, "GET", path, nil, &list); err != nil {
		return "", err
	}
	if len(list) == 0 {
		return "None of the known mistakes was found. That does not prove that all is well.", nil
	}
	w, err := getWorld(ctx, call, "")
	if err != nil {
		return "", err
	}
	name := namesOf(w)
	var out []string
	for _, f := range list {
		out = append(out, fmt.Sprintf("- %s (id %s) %s", name[f.ID], f.ID, said(findingSays[string(f.What)], name[val(f.About)])))
	}
	return dataNote + strings.Join(out, "\n"), nil
}
