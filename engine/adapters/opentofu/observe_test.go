package opentofu

import (
	"testing"
	"time"
)

func TestOneRealThingHasOneName(t *testing.T) {
	for _, x := range [][8]string{
		{"aws_default_vpc", "vpc-0aaaaaaaa", "arn:aws:ec2:eu-west-3:1:vpc/vpc-0aaaaaaaa", "", "aws_vpc", "vpc-0aaaaaaaa", "", ""},
		{"aws_alb", "arn:x", "arn:x", "", "aws_lb", "front", "arn:x", ""},
		{"aws_sqs_queue", "https://sqs/1/q", "arn:aws:sqs:eu-west-3:1:q", "", "aws_sqs_queue", "https://sqs/1/q", "arn:aws:sqs:eu-west-3:1:q", ""},
		{"cloudflare_r2_bucket", "photos", "", "acc", "cloudflare_r2_bucket", "photos", "", "acc"},
	} {
		a, b := realID(x[0], x[1], x[2], x[3]), realID(x[4], x[5], x[6], x[7])
		if a != b || a == "" {
			t.Error(a, b)
		}
	}
	if realID("cloudflare_r2_bucket", "photos", "", "one") == realID("cloudflare_r2_bucket", "photos", "", "two") || realID("cloudflare_r2_bucket", "photos", "", "") != "" {
		t.Error("two accounts may use the same name")
	}
}

func TestOnlyReferencesLink(t *testing.T) {
	g := Observe("work", Reading{Found: []Found{
		{Type: "aws_lambda_function", ID: "postgres", Region: "eu-west-3", Values: map[string]any{"function_name": "postgres"}},
		{Type: "aws_db_instance", ID: "main", Region: "eu-west-3", Values: map[string]any{"identifier": "main", "engine": "postgres"}},
		{Type: "aws_vpc", ID: "vpc-0aaaaaaaa", Region: "eu-west-3", Values: map[string]any{"cidr_block": "10.0.0.0/16"}},
		{Type: "aws_subnet", ID: "subnet-0aaaaaaaa", Region: "eu-west-3", Values: map[string]any{"vpc_id": "vpc-0aaaaaaaa"}},
	}, Lacks: []string{"Queues"}}, time.Now())
	for _, l := range g.Links {
		if l.From == "aws_db_instance.main@eu-west-3" || l.To == "aws_lambda_function.postgres@eu-west-3" {
			t.Errorf("an engine is not a function: %+v", l)
		}
	}
	if len(g.Lacks) != 1 {
		t.Error(g.Lacks)
	}
	for _, x := range g.Things {
		if x.ID == "aws_subnet.subnet-0aaaaaaaa@eu-west-3" && x.Parent == "" {
			t.Error("the subnet is in no network")
		}
	}
}
