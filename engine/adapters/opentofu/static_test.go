package opentofu

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

func TestMain(m *testing.M) {
	RunChild()
	os.Exit(m.Run())
}

const shop = "../../../fixtures/shop-website"

func read(t *testing.T, root, dir, vars string) (StaticResult, model.Graph) {
	t.Helper()
	res, err := ReadStatic(root, dir, vars)
	if err != nil {
		t.Fatal(err)
	}
	return res, BuildGraph(res.Resources, res.Notes)
}

func thing(t *testing.T, g model.Graph, id string) model.Thing {
	t.Helper()
	for _, x := range g.Things {
		if x.ID == id {
			return x
		}
	}
	t.Fatalf("%s is missing", id)
	return model.Thing{}
}

func has(g model.Graph, from, to, kind, label string) bool {
	return slices.ContainsFunc(g.Links, func(l model.Link) bool {
		return l.From == from && l.To == to && l.Kind == kind && l.Label == label
	})
}

// The list below was written by hand from the fixture, not produced by the reader.
func TestSceneMatchesCode(t *testing.T) {
	res, g := read(t, shop, shop, "env/production.tfvars")
	want := []string{
		"aws_db_instance.main", "aws_db_subnet_group.main", "aws_instance.web[0]", "aws_instance.web[1]", "aws_lb.main",
		"aws_lb_listener.http", "aws_lb_target_group.web", "aws_lb_target_group_attachment.web[0]", "aws_lb_target_group_attachment.web[1]",
		"aws_route53_record.www", "aws_route53_zone.main", "aws_s3_bucket.images", "aws_security_group.db", "aws_security_group.lb",
		"aws_security_group.web", "aws_vpc_security_group_ingress_rule.web_from_lb",
		"module.network.aws_eip.nat", "module.network.aws_internet_gateway.main", "module.network.aws_nat_gateway.main",
		"module.network.aws_route.private_out", "module.network.aws_route_table.private", "module.network.aws_route_table.public",
		"module.network.aws_route_table_association.private[0]", "module.network.aws_route_table_association.private[1]",
		"module.network.aws_route_table_association.public[0]", "module.network.aws_route_table_association.public[1]",
		`module.network.aws_subnet.data["eu-west-3a"]`, `module.network.aws_subnet.data["eu-west-3b"]`,
		"module.network.aws_subnet.private[0]", "module.network.aws_subnet.private[1]",
		"module.network.aws_subnet.public[0]", "module.network.aws_subnet.public[1]", "module.network.aws_vpc.main",
	}
	var got []string
	for _, r := range res.Resources {
		got = append(got, r.Address)
	}
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("resources differ\ngot  %v\nwant %v", got, want)
	}
	if g.Resources != len(want) || len(g.Things) != len(want)+1 {
		t.Fatalf("%d resources became %d things", g.Resources, len(g.Things))
	}
	if len(g.Notes) != 0 {
		t.Errorf("unexpected notes: %v", g.Notes)
	}
	for _, x := range g.Things {
		if x.Prominence == "detail" && x.Owner == "" {
			t.Errorf("%s belongs to nothing", x.ID)
		}
	}
}

func TestPlacementAndLinks(t *testing.T) {
	_, g := read(t, shop, shop, "env/production.tfvars")
	for id, parent := range map[string]string{
		"aws_instance.web[0]": "module.network.aws_subnet.private[0]", "aws_instance.web[1]": "module.network.aws_subnet.private[1]",
		"aws_lb.main": "module.network.aws_vpc.main", "aws_db_instance.main": "module.network.aws_vpc.main",
		"module.network.aws_nat_gateway.main": "module.network.aws_subnet.public[0]", "aws_s3_bucket.images": "",
	} {
		if got := thing(t, g, id).Parent; got != parent {
			t.Errorf("%s is in %q, want %q", id, got, parent)
		}
	}
	for id, tier := range map[string]string{"public[0]": "public", "private[1]": "private", `data["eu-west-3a"]`: "unknown"} {
		if got := thing(t, g, "module.network.aws_subnet."+id).Tier; got != tier {
			t.Errorf("subnet %s is %s, want %s", id, got, tier)
		}
	}
	for _, l := range [][4]string{
		{"internet", "aws_lb.main", "routes_to", ""}, {"aws_lb.main", "aws_instance.web[1]", "routes_to", "3000"},
		{"internet", "aws_lb.main", "allows", "80"}, {"aws_lb.main", "aws_instance.web[0]", "allows", "3000"},
		{"aws_instance.web[0]", "aws_db_instance.main", "allows", "5432"},
	} {
		if !has(g, l[0], l[1], l[2], l[3]) {
			t.Errorf("missing link %v", l)
		}
	}
	if has(g, "internet", "aws_db_instance.main", "allows", "5432") {
		t.Error("the database is not open to the internet")
	}
	web := thing(t, g, "aws_instance.web[0]")
	if web.Name != "Web server 1" || web.Label != "Server" {
		t.Errorf("got %q, %q", web.Name, web.Label)
	}
	if z := thing(t, g, "module.network.aws_subnet.private[1]"); z.Zone != "eu-west-3b" || z.Facts[0].Value != "10.0.11.0/24" {
		t.Errorf("subnet read as %+v", z)
	}
	if g := thing(t, g, "aws_db_subnet_group.main"); g.Owner != "aws_db_instance.main" {
		t.Errorf("subnet group belongs to %q", g.Owner)
	}
}

func TestEnvironmentsDiffer(t *testing.T) {
	res, _ := read(t, shop, shop, "env/staging.tfvars")
	n := 0
	for _, r := range res.Resources {
		if r.Type == "aws_instance" {
			n++
		}
	}
	if n != 1 {
		t.Errorf("staging has %d servers, want 1", n)
	}
}

func TestNoSecretInGraph(t *testing.T) {
	_, g := read(t, shop, shop, "env/production.tfvars")
	out, _ := json.Marshal(g)
	if strings.Contains(string(out), "SEEDED-SECRET") {
		t.Fatal("a secret reached the graph")
	}
}

func write(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for n, c := range files {
		p := filepath.Join(dir, n)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(c), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestUnknownsAreSaidNotInvented(t *testing.T) {
	dir := write(t, map[string]string{"main.tf": `
variable "n" {}
data "aws_availability_zones" "z" {}
resource "aws_vpc" "v" { cidr_block = "10.0.0.0/16" }
resource "aws_subnet" "s" {
  count             = 2
  vpc_id            = aws_vpc.v.id
  cidr_block        = "10.0.${count.index}.0/24"
  availability_zone = data.aws_availability_zones.z.names[count.index]
}
resource "aws_instance" "many" {
  count     = var.n
  subnet_id = aws_subnet.s[count.index].id
}
resource "aws_strange_thing" "x" { password = "hunter2" }
module "far" { source = "terraform-aws-modules/vpc/aws" }
`})
	res, g := read(t, dir, dir, "")
	if len(res.Resources) != 5 {
		t.Fatalf("got %d resources", len(res.Resources))
	}
	if len(g.Notes) != 3 {
		t.Errorf("notes: %v", g.Notes)
	}
	if z := thing(t, g, "aws_subnet.s[1]").Zone; z != "Zone 2" {
		t.Errorf("zone %q", z)
	}
	if s := thing(t, g, "aws_strange_thing.x"); s.DataClass != "unknown" || s.Prominence != "block" || len(s.Facts) != 0 {
		t.Errorf("unlisted type read as %+v", s)
	}
}

func TestStaysInsideProject(t *testing.T) {
	outer := write(t, map[string]string{
		"secret/main.tf":  `resource "aws_vpc" "leak" {}`,
		"project/main.tf": "module \"m\" { source = \"../secret\" }\nresource \"aws_vpc\" \"ok\" { cidr_block = file(\"../secret/main.tf\") }",
	})
	p := filepath.Join(outer, "project")
	res, g := read(t, p, p, "")
	if len(res.Resources) != 1 || len(g.Notes) != 1 || !strings.Contains(g.Notes[0], "outside") {
		t.Fatalf("%v %v", res.Resources, g.Notes)
	}
	if _, err := ReadStatic(p, p, "../secret/main.tf"); err == nil {
		t.Fatal("a variable file outside the project was read")
	}
}

func TestErrorsDoNotQuoteTheFile(t *testing.T) {
	dir := write(t, map[string]string{"main.tf": "resource \"aws_vpc\" \"v\" {\n  password = \"hunter2\" oops\n}"})
	_, err := ReadStatic(dir, dir, "")
	if err == nil || strings.Contains(err.Error(), "hunter2") || !strings.Contains(err.Error(), "line 2") {
		t.Fatalf("got %v", err)
	}
}
