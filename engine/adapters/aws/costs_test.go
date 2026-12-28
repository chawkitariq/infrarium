package aws

import (
	"math"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/cost"
	"github.com/chawkitariq/infrarium/engine/internal/model"
)

func asked(typ, region string, facts ...string) cost.Asked {
	t := model.Thing{Type: typ}
	for i := 0; i < len(facts); i += 2 {
		t.Facts = append(t.Facts, model.Fact{Name: facts[i], Value: facts[i+1]})
	}
	return cost.Asked{Thing: t, Region: region}
}

// The expected prices were read on the public price files of 2026-12-24.
func TestCostsFollowThePublicPrices(t *testing.T) {
	lb := asked("aws_lb", "eu-west-3", "Type", "application", "Internal only", "No")
	lb.Zones, lb.Traffic = 2, 300
	for name, c := range map[string]struct {
		ask  cost.Asked
		want float64
	}{
		"server in Paris":        {asked("aws_instance", "eu-west-3", "Size", "t3.small"), 0.0236 * 730},
		"server in Virginia":     {asked("aws_instance", "us-east-1", "Size", "t3.small"), 0.0208 * 730},
		"database with a copy":   {asked("aws_db_instance", "eu-west-3", "Engine", "postgres", "Size", "db.t3.micro", "Standby copy", "Yes", "Storage (GB)", "20"), 0.041*730 + 20*0.266},
		"database without":       {asked("aws_db_instance", "eu-west-3", "Engine", "postgres", "Size", "db.t3.micro", "Standby copy", "No", "Storage (GB)", "20"), 0.021*730 + 20*0.133},
		"address":                {asked("aws_eip", "eu-west-3"), 0.005 * 730},
		"domain without region":  {asked("aws_route53_zone", ""), 0.5},
		"container group itself": {asked("aws_ecs_cluster", ""), 0},
	} {
		got := Cost(c.ask)
		if got.Monthly == nil || math.Abs(*got.Monthly-c.want) > 0.005 {
			t.Errorf("%s: %+v, wanted %.2f", name, got, c.want)
		}
	}
	second := lb
	second.Sent = 300 // another one already used the free part
	if a, b := Cost(lb), Cost(second); math.Abs(*b.Monthly-*a.Monthly-100*prices().prices["eu-west-3 out gb"]) > 0.005 {
		t.Errorf("the free part is given once: %v and %v", *a.Monthly, *b.Monthly)
	}
	quiet := lb
	quiet.Traffic = 0
	p := prices().prices
	more := 300*p["eu-west-3 elb application unit"] + 200*p["eu-west-3 out gb"]
	if a, b := Cost(lb), Cost(quiet); math.Abs(*a.Monthly-*b.Monthly-more) > 0.005 || more == 0 {
		t.Errorf("traffic: %v and %v", *a.Monthly, *b.Monthly)
	}
}

func TestAPriceIsNeverInvented(t *testing.T) {
	for why, a := range map[string]cost.Asked{
		"size":       asked("aws_instance", "eu-west-3"),
		"region":     asked("aws_instance", "", "Size", "t3.small"),
		"not_listed": asked("aws_instance", "eu-west-3", "Size", "z99.huge"),
		"usage":      asked("aws_s3_bucket", "eu-west-3"),
		"no_price":   asked("aws_quantum", "eu-west-3"),
	} {
		if c := Cost(a); c.Monthly != nil || c.Why != why || c.Source != "none" {
			t.Errorf("%s: %+v", why, c)
		}
	}
	if c := Cost(asked("aws_db_instance", "eu-west-3", "Engine", "postgres", "Size", "db.t3.micro")); c.Why != "size" {
		t.Errorf("a database without its storage: %+v", c)
	}
	if c := Cost(asked("aws_instance", "eu-west-3", "Size", "Known when it runs")); c.Why != "size" {
		t.Errorf("a size not known yet: %+v", c)
	}
}
