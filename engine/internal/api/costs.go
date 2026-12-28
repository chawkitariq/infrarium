package api

import (
	"cmp"
	"context"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/aws"
	"github.com/chawkitariq/infrarium/engine/internal/change"
	"github.com/chawkitariq/infrarium/engine/internal/cost"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

// catalogues give the public prices of each provider that has some here. The
// things of the others have the price that a human gives, or none.
var catalogues = map[string]func(cost.Asked) cost.Cost{"aws": aws.Cost}

const usualTraffic = 100 // GB each month

type bill struct {
	things  []world.Thing // that have a cost, or whose cost is not known
	costs   map[string]cost.Cost
	totals  map[string]float64
	unknown int
}

// price works out what each thing of a world costs. Own prices win.
func price(w world.World, own map[string]store.Price, traffic float64) bill {
	b := bill{costs: map[string]cost.Cost{}, totals: map[string]float64{}}
	region, up, zones := map[string]string{}, map[string]string{}, map[string]int{}
	for _, p := range w.Places {
		up[p.ID] = p.Parent
		if p.Kind == "region" {
			region[p.ID] = strings.ToLower(p.Name)
		}
	}
	for _, t := range w.Things {
		up[t.ID] = t.Parent
	}
	for _, l := range w.Links {
		if l.Kind == "attached_to" {
			zones[l.From]++
		}
	}
	for _, t := range w.Things {
		if t.ID == world.Internet || t.Prominence == "zone" {
			continue
		}
		c := cost.Unknown("no_price")
		if p, ok := own[t.ID]; ok {
			c = cost.Cost{Monthly: &p.Monthly, Currency: p.Currency, Source: "own", Date: p.At.Format(time.DateOnly), Assumes: []string{}}
		} else if of := catalogues[t.Provider]; of != nil {
			in := ""
			for x, n := t.Parent, 0; x != "" && in == "" && n < 100; x, n = up[x], n+1 {
				in = region[x]
			}
			c = of(cost.Asked{Thing: t.Thing, Region: in, Zones: max(zones[t.ID], 1), Traffic: traffic})
		}
		if t.Prominence == "detail" && c.Monthly == nil {
			continue // a rule or a route has no price of its own
		}
		b.things, b.costs[t.ID] = append(b.things, t), c
		if c.Monthly == nil {
			b.unknown++
		} else if *c.Monthly != 0 {
			b.totals[c.Currency] += *c.Monthly
		}
	}
	return b
}

func cents(v float64) float64 { return math.Round(v*100) / 100 }

func thingCost(id string, c cost.Cost) ThingCost {
	out := ThingCost{ID: id, Source: ThingCostSource(c.Source), Assumes: []ThingCostAssumes{}}
	for _, a := range c.Assumes {
		out.Assumes = append(out.Assumes, ThingCostAssumes(a))
	}
	if c.Monthly != nil {
		v := cents(*c.Monthly)
		out.Monthly, out.Currency = &v, &c.Currency
	}
	if c.Date != "" {
		out.Date = &c.Date
	}
	if c.Why != "" {
		why := ThingCostWhy(c.Why)
		out.Why = &why
	}
	return out
}

func totals(now map[string]float64) []Total {
	out := []Total{}
	for c, v := range now {
		out = append(out, Total{Currency: c, Monthly: cents(v)})
	}
	slices.SortFunc(out, func(a, b Total) int { return strings.Compare(a.Currency, b.Currency) })
	return out
}

func (s *Server) part(ctx context.Context, within *string) (world.World, error) {
	w, sources, _, err := s.visible(ctx)
	if err != nil {
		return w, err
	}
	if x := text(within); x != "" {
		// What is above says the region, which a part alone would lose.
		part, there := w.Within([]string{x}, sources)
		if !there {
			return w, problem{404, "not_found", "That place was not found."}
		}
		return part, nil
	}
	return w, nil
}

func (s *Server) GetCosts(ctx context.Context, r GetCostsRequestObject) (GetCostsResponseObject, error) {
	traffic := float64(usualTraffic)
	if r.Params.Traffic != nil {
		traffic = *r.Params.Traffic
	}
	if traffic < 0 || traffic > 1e8 || math.IsNaN(traffic) {
		return nil, problem{400, "invalid", "Give the traffic in GB each month."}
	}
	whole, _, _, err := s.everything() // for the regions above what an agent may see
	if err != nil {
		return nil, err
	}
	part, err := s.part(ctx, r.Params.Within)
	if err != nil {
		return nil, err
	}
	own, err := s.Store.Prices()
	if err != nil {
		return nil, err
	}
	kept := map[string]bool{}
	for _, t := range part.Things {
		kept[t.ID] = true
	}
	b := price(change.Side(whole, false), own, traffic)
	out := Costs{Traffic: traffic, Items: []ThingCost{}, Savings: []Saving{}}
	sum := map[string]float64{}
	for _, t := range b.things {
		if !kept[t.ID] {
			continue
		}
		c := b.costs[t.ID]
		out.Items = append(out.Items, thingCost(t.ID, c))
		if c.Monthly == nil {
			out.Unknown++
			continue
		}
		if *c.Monthly != 0 {
			sum[c.Currency] += *c.Monthly
		}
		// The newer disk does the same for less, and changes without a stop.
		if t.Type == "aws_ebs_volume" && cost.Fact(t.Thing, "Type") == "gp2" && c.Source == "official" {
			newer := t
			newer.Facts = append(slices.DeleteFunc(slices.Clone(t.Facts), func(f model.Fact) bool { return f.Name == "Type" }), model.Fact{Name: "Type", Value: "gp3"})
			alone := change.Side(whole, false)
			for i := range alone.Things {
				if alone.Things[i].ID == t.ID {
					alone.Things[i] = newer
				}
			}
			if n := price(alone, own, traffic).costs[t.ID]; n.Monthly != nil && *n.Monthly < *c.Monthly {
				less := cents(*c.Monthly - *n.Monthly)
				out.Savings = append(out.Savings, Saving{ID: t.ID, What: NewerDisk, Monthly: &less, Currency: &c.Currency})
			}
		}
	}
	out.Totals = totals(sum)
	slices.SortStableFunc(out.Items, func(a, b ThingCost) int {
		v := func(c ThingCost) float64 {
			if c.Monthly == nil {
				return -1
			}
			return *c.Monthly
		}
		return cmp.Compare(v(b), v(a))
	})
	return GetCosts200JSONResponse(out), nil
}

var currency = regexp.MustCompile(`^[A-Z]{3}$`)

// costOf gives the cost of one thing, and its name.
func (s *Server) costOf(ctx context.Context, id string) (ThingCost, string, error) {
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return ThingCost{}, "", err
	}
	i := slices.IndexFunc(w.Things, func(t world.Thing) bool { return t.ID == id && id != world.Internet && t.Prominence == "block" })
	if i < 0 {
		return ThingCost{}, "", problem{404, "not_found", "Nothing has this id."}
	}
	own, err := s.Store.Prices()
	if err != nil {
		return ThingCost{}, "", err
	}
	return thingCost(id, price(w, own, usualTraffic).costs[id]), w.Things[i].Name, nil
}

func (s *Server) SetPrice(ctx context.Context, r SetPriceRequestObject) (SetPriceResponseObject, error) {
	_, name, err := s.costOf(ctx, r.ThingID)
	if err != nil {
		return nil, err
	}
	p := store.Price{Monthly: r.Body.Monthly, Currency: strings.ToUpper(strings.TrimSpace(r.Body.Currency)), Person: who(ctx).Person, At: time.Now()}
	if !(p.Monthly >= 0 && p.Monthly <= 1e9) || !currency.MatchString(p.Currency) {
		return nil, problem{400, "invalid_price", "Give an amount for each month, and a currency of three letters."}
	}
	if err := s.Store.SetPrice(r.ThingID, p); err != nil {
		return nil, err
	}
	out, _, err := s.costOf(ctx, r.ThingID)
	if err != nil {
		return nil, err
	}
	return SetPrice200JSONResponse(out), s.record(ctx, "price.set", r.ThingID, name)
}

func (s *Server) RemovePrice(ctx context.Context, r RemovePriceRequestObject) (RemovePriceResponseObject, error) {
	_, name, err := s.costOf(ctx, r.ThingID)
	if err != nil {
		return nil, err
	}
	if err := s.Store.RemovePrice(r.ThingID); err != nil {
		return nil, err
	}
	out, _, err := s.costOf(ctx, r.ThingID)
	if err != nil {
		return nil, err
	}
	return RemovePrice200JSONResponse(out), s.record(ctx, "price.removed", r.ThingID, name)
}

func findings(list []change.Finding) []Finding {
	out := []Finding{}
	for _, f := range list {
		out = append(out, Finding{ID: f.ID, What: FindingWhat(f.What), About: some(f.About)})
	}
	return out
}

func (s *Server) CheckDesign(ctx context.Context, r CheckDesignRequestObject) (CheckDesignResponseObject, error) {
	w, err := s.part(ctx, r.Params.Within)
	if err != nil {
		return nil, err
	}
	return CheckDesign200JSONResponse(findings(change.Check(w))), nil
}
