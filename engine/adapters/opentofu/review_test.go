package opentofu

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"

	tfjson "github.com/hashicorp/terraform-json"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Each test below repeats a problem found by the review of Milestone 1.

func one(t *testing.T, code string) (StaticResult, model.Graph) {
	t.Helper()
	dir := write(t, map[string]string{"main.tf": code})
	return read(t, dir, dir, "")
}

func noted(g model.Graph, part string) bool {
	return strings.Contains(strings.Join(g.Notes, "\n"), part)
}

func TestLongChainsOfLocals(t *testing.T) {
	res, g := one(t, `
locals {
  c  = 2
  b  = local.c
  a  = local.b
  s4 = aws_subnet.s.id
  s3 = local.s4
  s2 = local.s3
  s1 = local.s2
}
resource "aws_vpc" "v" {}
resource "aws_subnet" "s" { vpc_id = aws_vpc.v.id }
resource "aws_instance" "x" {
  count     = local.a
  subnet_id = local.s1
}`)
	if len(res.Resources) != 4 || thing(t, g, "aws_instance.x[1]").Parent != "aws_subnet.s" || len(g.Notes) != 0 {
		t.Errorf("%d resources, notes %v", len(res.Resources), g.Notes)
	}
}

func TestCyclesEnd(t *testing.T) {
	if res, _ := one(t, "locals {\n a = [local.b, local.b]\n b = [local.a, local.a]\n}\nresource \"aws_instance\" \"x\" { instance_type = local.a }"); len(res.Resources) != 1 {
		t.Error("lost the resource")
	}
	if _, g := one(t, "module \"a\" { source = \"./\" }\nmodule \"b\" { source = \"./\" }\nprovider \"aws\" {}"); !noted(g, "contains itself") {
		t.Errorf("notes %v", g.Notes)
	}
}

const routed = `
resource "aws_vpc" "v" {}
resource "aws_subnet" "s" { vpc_id = aws_vpc.v.id }
resource "aws_route_table" "r" { vpc_id = aws_vpc.v.id }
resource "aws_route_table_association" "a" {
  subnet_id      = aws_subnet.s.id
  route_table_id = aws_route_table.r.id
}
resource "aws_route" "out" {
  route_table_id = aws_route_table.r.id
  %s
}`

func TestSubnetIsOnlyIsolatedWhenThatIsCertain(t *testing.T) {
	for route, want := range map[string]string{
		"destination_cidr_block = \"0.0.0.0/0\"\n gateway_id = data.aws_internet_gateway.x.id\n":                                          "unknown",
		"destination_cidr_block = \"0.0.0.0/0\"\n transit_gateway_id = \"tgw-1\"\n":                                                       "unknown",
		"destination_cidr_block = \"10.9.0.0/16\"\n transit_gateway_id = \"tgw-1\"\n":                                                     "isolated",
		"destination_ipv6_cidr_block = \"::/0\"\n gateway_id = aws_internet_gateway.g.id\n}\nresource \"aws_internet_gateway\" \"g\" {\n": "public",
	} {
		_, g := one(t, "data \"aws_internet_gateway\" \"x\" {}\n"+fmt.Sprintf(routed, route))
		if got := thing(t, g, "aws_subnet.s").Tier; got != want {
			t.Errorf("%s: %s, want %s", route, got, want)
		}
	}
}

func TestUnknownPlacementAndRulesAreNoted(t *testing.T) {
	_, g := one(t, `
data "aws_subnet" "s" {}
variable "cidrs" {}
resource "aws_security_group" "g" {
  ingress {
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = var.cidrs
  }
  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/1", "128.0.0.0/1", "10.0.0.0/8"]
  }
}
resource "aws_instance" "x" {
  subnet_id              = data.aws_subnet.s.id
  vpc_security_group_ids = [aws_security_group.g.id]
}`)
	x := thing(t, g, "aws_instance.x")
	if x.Tier != "unknown" || !noted(g, "network it is in is not known") || !noted(g, "who may use port 5432") {
		t.Errorf("%+v %v", x, g.Notes)
	}
	if !has(g, "internet", "aws_instance.x", "allows", "22") {
		t.Error("two halves of the internet are the internet")
	}
	if f, _ := json.Marshal(x.Facts); !strings.Contains(string(f), "10.0.0.0/8 on port 22") {
		t.Errorf("facts %s", f)
	}
}

func TestLaunchTemplateRulesReachTheGroup(t *testing.T) {
	_, g := one(t, `
resource "aws_security_group" "g" {
  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_launch_template" "t" { vpc_security_group_ids = [aws_security_group.g.id] }
resource "aws_autoscaling_group" "a" {
  launch_template { id = aws_launch_template.t.id }
}`)
	if !has(g, "internet", "aws_autoscaling_group.a", "allows", "22") {
		t.Errorf("links %v", g.Links)
	}
}

func TestMentionIsNotPlacement(t *testing.T) {
	_, g := one(t, `
resource "aws_vpc" "v" {}
resource "aws_subnet" "s" { vpc_id = aws_vpc.v.id }
resource "aws_lambda_function" "f" {
  environment {
    variables = { SUBNET = aws_subnet.s.id }
  }
}`)
	if f := thing(t, g, "aws_lambda_function.f"); f.Parent != "" {
		t.Errorf("placed in %s", f.Parent)
	}
	if !has(g, "aws_lambda_function.f", "aws_subnet.s", "depends_on", "") {
		t.Error("it still depends on the subnet")
	}
}

func TestSensitiveValuesStayHidden(t *testing.T) {
	_, g := one(t, `
variable "pw" {
  default   = "HUNTER2"
  sensitive = true
}
variable "l" {
  default   = ["HUNTER2"]
  sensitive = true
}
module "m" { source = "./m" }
resource "aws_strange" "x" {
  for_each = { a = var.pw }
  name     = each.value
}
resource "aws_strange" "y" { for_each = toset(var.l) }
resource "aws_strange" "z" { name = "x-${upper(var.pw)}" }
resource "aws_db_instance" "d" { password = "HUNTER2" }
resource "aws_strange" "w" { name = aws_db_instance.d.password }
resource "aws_strange" "o" { name = [for v in var.l : v][0] }`)
	if b, _ := json.Marshal(g); strings.Contains(string(b), "HUNTER2") {
		t.Errorf("leaked: %s", b)
	}
	thing(t, g, `aws_strange.x["a"]`)
}

func TestValuesReadThroughOtherResources(t *testing.T) {
	res, g := one(t, `
resource "aws_lb" "m" { name = "production" }
resource "aws_lb" "n" { name = substr(aws_lb.m.name, 0, 4) }
resource "aws_lb" "u" { name = upper(aws_lb.m.arn) }
resource "aws_instance" "c" { count = aws_lb.m.name == "production" ? 2 : 1 }`)
	if thing(t, g, "aws_lb.n").Name != "prod" || strings.ContainsAny(thing(t, g, "aws_lb.u").Name, "⟦|") || len(res.Resources) != 5 {
		t.Errorf("%+v", g.Things)
	}
}

func TestFilesTheToolReads(t *testing.T) {
	const code = "variable \"n\" { default = 1 }\nresource \"aws_instance\" \"x\" { count = var.n }"
	for name, files := range map[string]map[string]string{
		"json values":     {"main.tf": code, "terraform.tfvars.json": `{"n": 4}`},
		"json auto":       {"main.tf": code, "a.auto.tfvars.json": `{"n": 4}`},
		"brackets in dir": {"main.tf": code, "a.auto.tfvars": "n = 4"},
		"workspace":       {"main.tf": "resource \"aws_instance\" \"x\" { count = terraform.workspace == \"prod\" ? 4 : 1 }", ".terraform/environment": "prod"},
	} {
		nested := map[string]string{}
		for n, c := range files {
			nested["p[1]/"+n] = c
		}
		dir := filepath.Join(write(t, nested), "p[1]")
		if res, _ := read(t, dir, dir, ""); len(res.Resources) != 4 {
			t.Errorf("%s: %d servers", name, len(res.Resources))
		}
	}
	dir := write(t, map[string]string{"main.tf": code, "override.tofu": code})
	if res, g := read(t, dir, dir, ""); len(res.Resources) != 1 || !noted(g, "override.tofu") {
		t.Errorf("override: %d, %v", len(res.Resources), g.Notes)
	}
	if d, err := Detect(write(t, map[string]string{"main.tf.json": "{}"})); err != nil || len(d.Environments) != 1 {
		t.Errorf("a project in JSON was not found: %v %v", d, err)
	}
}

func TestLargeGroupsStaySmall(t *testing.T) {
	_, g := one(t, `
resource "aws_security_group" "g" {
  ingress {
    from_port = 1
    to_port   = 1
    protocol  = "tcp"
    self      = true
  }
}
resource "aws_instance" "x" {
  count                  = 1500
  vpc_security_group_ids = [aws_security_group.g.id]
}`)
	if len(g.Links) > 2500 || !noted(g, "Only the first are drawn") {
		t.Errorf("%d links", len(g.Links))
	}
}

func TestPlanActions(t *testing.T) {
	change := func(address, deposed string, a tfjson.Action) *tfjson.ResourceChange {
		return &tfjson.ResourceChange{Address: address, Mode: tfjson.ManagedResourceMode, Type: "aws_instance", Name: "x", DeposedKey: deposed,
			Change: &tfjson.Change{Actions: tfjson.Actions{a}, Before: map[string]any{"id": "i-12345678"}}}
	}
	rs, notes := merge(nil, &tfjson.Plan{ResourceChanges: []*tfjson.ResourceChange{
		change("aws_instance.x", "", tfjson.ActionNoop), change("aws_instance.x", "abcd", tfjson.ActionDelete), change("aws_instance.y", "", tfjson.ActionForget),
	}}, time.Now())
	if len(rs) != 2 || rs[0].Lifecycle != "present" || rs[1].Lifecycle != "delete" || len(notes) != 2 {
		t.Errorf("%+v %v", rs, notes)
	}
}

func TestErrorTitlesFromProvidersAreNotRepeated(t *testing.T) {
	got := summary([]byte("│ Error: expected engine to be one of [\"a\"], got HUNTER2\n│ \n│ said Error: HUNTER2\n│ Error: Invalid index\n"))
	if strings.Contains(got, "HUNTER2") || !strings.HasPrefix(got, "Invalid index. ") {
		t.Error(got)
	}
}

func TestPackKeepsEverything(t *testing.T) {
	in := map[string]any{"a": Unknown{}, "b": Linked{To: []string{"x.y"}, Value: []any{Unknown{}, "s", 2.0, nil}}, "u": true, "m": map[string]any{"to": []any{"no"}}}
	b, _ := json.Marshal(pack(in))
	var out any
	_ = json.Unmarshal(b, &out)
	if out = unpack(out); !reflect.DeepEqual(in, out) {
		t.Errorf("%#v", out)
	}
}

func TestHostileFoldersCannotHurtTheEngine(t *testing.T) {
	readTime = 6 * time.Second
	for name, code := range map[string]string{
		"nesting": "locals {\n a = " + strings.Repeat("(", 4_000_000) + "1\n}",
		"memory":  `locals { a = [for x in range(1000) : [for y in range(1000) : [for z in range(1000) : "${x}${y}${z}"]]] }`,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			dir := write(t, map[string]string{"main.tf": code})
			start := time.Now()
			_, err := ReadSafely(context.Background(), dir, dir, "")
			if err == nil || time.Since(start) > readTime+5*time.Second {
				t.Errorf("%v after %v", err, time.Since(start))
			}
		})
	}
	t.Run("caller leaves", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := DetectSafely(ctx, t.TempDir()); !errors.Is(err, ErrTooComplex) {
			t.Error(err)
		}
	})
}

func TestCopyIsCompleteAndKeepsOut(t *testing.T) {
	root := write(t, map[string]string{"p/dist/a.zip": "z", "p/vendor/m/main.tf": "", "p/.git/x": "", "p/.terraform/y": "", "p/run.sh": "", "shared.tf": "shared"})
	project, data := filepath.Join(root, "p"), t.TempDir()
	_ = os.Chmod(filepath.Join(project, "run.sh"), 0o755)
	links := os.Symlink(filepath.Join("..", "shared.tf"), filepath.Join(project, "shared.tf")) == nil // needs a right on Windows
	to := filepath.Join(t.TempDir(), "copy")
	if err := (&copier{root: project, to: to, data: data}).copy(); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"dist/a.zip", "vendor/m/main.tf"} {
		if _, err := os.Stat(filepath.Join(to, n)); err != nil {
			t.Error(err)
		}
	}
	for _, n := range []string{".git", ".terraform"} {
		if _, err := os.Stat(filepath.Join(to, n)); err == nil {
			t.Errorf("%s was copied", n)
		}
	}
	if b, _ := os.ReadFile(filepath.Join(to, "shared.tf")); links && string(b) != "shared" {
		t.Error("a linked file was lost")
	}
	if info, err := os.Stat(filepath.Join(to, "run.sh")); err != nil || (runtime.GOOS != "windows" && info.Mode().Perm() != 0o700) {
		t.Error("a program can no longer run")
	}
	if err := (&copier{root: root, to: filepath.Join(project, "work", "c"), data: filepath.Join(project, "vendor")}).copy(); err == nil {
		t.Error("the engine's own data was copied")
	}
}

func TestStateThatCannotBeFoundIsRefused(t *testing.T) {
	for code, want := range map[string]string{
		`backend "local" { path = "../state/t.tfstate" }`: "outside the chosen folder",
		"cloud {}":            "remote service",
		`backend "remote" {}`: "remote service",
		`backend "s3" {}`:     "",
	} {
		dir, to := write(t, map[string]string{"main.tf": "terraform {\n" + code + "\n}"}), t.TempDir()
		_, err := adoptBackend(dir, to, to)
		if (err == nil) != (want == "") || (err != nil && !strings.Contains(err.Error(), want)) {
			t.Errorf("%s: %v", code, err)
		}
		// The same through a link, as temporary folders are on macOS.
		link := filepath.Join(t.TempDir(), "link")
		if os.Symlink(dir, link) != nil {
			continue // needs a right on Windows
		}
		if _, linked := adoptBackend(link, to, to); (linked == nil) != (want == "") {
			t.Errorf("%s through a link: %v", code, linked)
		}
	}
}
