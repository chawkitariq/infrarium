package aws

import (
	"cmp"
	_ "embed"
	"encoding/csv"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/chawkitariq/infrarium/engine/internal/cost"
)

// The public prices of AWS, without tax or discount. Written by cmd/prices.
//
//go:embed prices.csv
var priceFile string

type table struct {
	date   string
	prices map[string]float64 // by region, then what it is
}

var prices = sync.OnceValue(func() table {
	rows, err := csv.NewReader(strings.NewReader(priceFile)).ReadAll()
	if err != nil {
		panic(err) // the file is part of the program, and a test reads it
	}
	t := table{date: rows[0][0], prices: map[string]float64{}}
	for _, row := range rows[1:] {
		for i, v := range row[1:] {
			if v == "" {
				continue
			}
			n, err := strconv.ParseFloat(v, 64)
			if err != nil {
				panic(err)
			}
			t.prices[rows[0][i+1]+" "+row[0]] = n
		}
	}
	return t
})

// Free for what is above it, such as a network, or paid by what runs in it.
var free = []string{"aws_ecs_cluster"}

// Paid by how much it is used, which the code does not say.
var used = []string{"aws_lambda_function", "aws_dynamodb_table", "aws_s3_bucket", "aws_efs_file_system", "aws_ecr_repository", "aws_api_gateway_rest_api",
	"aws_apigatewayv2_api", "aws_cloudfront_distribution", "aws_sqs_queue", "aws_sns_topic", "aws_rds_cluster"}

const freeOut = 100 // GB sent to the internet each month, once for the account

// Cost of a thing each month at the public price.
func Cost(a cost.Asked) cost.Cost {
	t, table := a.Thing, prices()
	size := cost.Fact(t, "Size")
	sum, sent, why, assumes := 0.0, 0.0, "", []string{}
	assume := func(x string) {
		if !slices.Contains(assumes, x) {
			assumes = append(assumes, x)
		}
	}
	in := a.Region
	add := func(what string, times float64) {
		p, there := table.prices[in+" "+what]
		if !there && why == "" {
			why = "not_listed"
		}
		sum += p * times
	}
	hourly := func(what string, times float64) { assume("all_month"); add(what, times*cost.Hours) }
	number := func(fact string) float64 {
		n, err := strconv.ParseFloat(cost.Fact(t, fact), 64)
		if err != nil || !(n >= 0 && n <= 1e9) { // not a number, or not a real size
			if why == "" {
				why = "size"
			}
			return 0
		}
		return n
	}
	need := func() {
		if (size == "" || strings.Contains(size, " ")) && why == "" {
			why = "size"
		}
	}
	switch t.Type {
	case "aws_instance":
		need()
		assume("linux")
		assume("without_disk")
		hourly("ec2 "+size, 1)
	case "aws_ebs_volume":
		kind := cost.Fact(t, "Type")
		if kind == "" {
			kind = "gp2" // what AWS gives when nothing is said
		}
		if strings.HasPrefix(kind, "io") || kind == "standard" {
			assume("without_speed")
		}
		add("ebs "+kind, number("Size"))
	case "aws_db_instance":
		need()
		twice := ""
		if cost.Fact(t, "Standby copy") == "Yes" {
			twice = " twice"
		}
		hourly("rds "+cost.Fact(t, "Engine")+" "+size+twice, 1)
		assume("without_backups")
		if kind := cost.Fact(t, "Disk type"); kind != "" && !strings.HasPrefix(kind, "gp") {
			assume("without_speed")
			why = cmp.Or(why, "not_listed") // the list only has the usual disks
		}
		add("rds disk"+twice, number("Storage (GB)"))
	case "aws_rds_cluster_instance":
		need()
		engine := cost.Fact(t, "Engine")
		if engine == "" {
			why = "size"
		}
		hourly("rds "+engine+" "+size, 1)
	case "aws_elasticache_cluster", "aws_elasticache_replication_group":
		need()
		engine := cost.Fact(t, "Engine")
		if engine == "" {
			engine = "redis"
		}
		hourly("cache "+engine+" "+size, number("Nodes"))
	case "aws_lb", "aws_alb", "aws_elb":
		kind := cost.Fact(t, "Type")
		switch {
		case t.Type == "aws_elb":
			kind = "classic"
		case kind == "":
			kind = "application"
		}
		hourly("elb "+kind+" hour", 1)
		if kind == "classic" {
			add("elb classic gb", a.Traffic)
		} else {
			add("elb "+kind+" unit", a.Traffic) // one unit is one GB in an hour
		}
		assume("traffic")
		if cost.Fact(t, "Internal only") != "Yes" {
			hourly("address hour", float64(a.Zones))
			sent = a.Traffic
			add("out gb", max(a.Sent+sent-freeOut, 0)-max(a.Sent-freeOut, 0))
		}
	case "aws_nat_gateway":
		assume("without_traffic")
		hourly("nat hour", 1)
	case "aws_eip":
		hourly("address hour", 1)
	case "aws_eks_cluster":
		assume("without_servers")
		hourly("eks hour", 1)
	case "aws_kms_key":
		assume("without_requests")
		add("key month", 1)
	case "aws_secretsmanager_secret":
		assume("without_requests")
		add("secret month", 1)
	case "aws_route53_zone":
		in = "us-east-1" // one price everywhere
		assume("without_requests")
		add("domain month", 1)
	default:
		switch {
		case slices.Contains(free, t.Type):
			assume("free")
		case slices.Contains(used, t.Type):
			why = "usage"
		case t.Type == "aws_autoscaling_group" || t.Type == "aws_eks_node_group" || t.Type == "aws_ecs_service":
			why = "size"
		default:
			why = "no_price"
		}
	}
	if in == "" && (why == "" || why == "not_listed") && !slices.Contains(free, t.Type) {
		why = "region"
	}
	if why != "" {
		return cost.Unknown(why)
	}
	return cost.Cost{Monthly: &sum, Currency: "USD", Source: "official", Date: table.date, Assumes: assumes, Sent: sent}
}
