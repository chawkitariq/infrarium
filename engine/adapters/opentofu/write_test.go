package opentofu

import (
	"strings"
	"testing"

	"github.com/hashicorp/hcl/v2"
	"github.com/hashicorp/hcl/v2/hclsyntax"
	tfjson "github.com/hashicorp/terraform-json"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

const generated = `resource "aws_instance" "web" {
  region                 = "eu-west-3"
  instance_type          = "t3.small"
  hibernation            = false
  key_name               = ""
  user_data              = "SECRET-SCRIPT"
  host_id                = null
  subnet_id              = "subnet-0aaaaaaaa"
  vpc_security_group_ids = ["sg-0aaaaaaaa", "sg-0bbbbbbbb"]
  tags = {
    Name = "web"
  }
}
resource "aws_subnet" "one" {
  vpc_id = "vpc-0aaaaaaaa"
}
resource "aws_security_group" "web" {
  ingress = [{
    from_port       = 0
    description     = ""
    security_groups = ["sg-0bbbbbbbb"]
  }]
}
`

func workOn(t *testing.T) []*piece {
	t.Helper()
	list, left := pieces(WriteOptions{Things: []model.Thing{
		{ID: "aws_instance.i-0aaaaaaaa@eu-west-3", Type: "aws_instance", Name: "web", Import: "i-0aaaaaaaa"},
		{ID: "aws_subnet.subnet-0aaaaaaaa@eu-west-3", Type: "aws_subnet", Name: "One", Import: "subnet-0aaaaaaaa"},
		{ID: "aws_security_group.sg-0aaaaaaaa@eu-west-3", Type: "aws_security_group", Name: "web", Import: "sg-0aaaaaaaa"},
		{ID: "aws_iam_role.x", Type: "aws_iam_role", Name: "x", Import: "x"},
		{ID: "aws_vpc.old", Type: "aws_vpc", Name: "old"},
	}})
	if len(list) != 3 || len(left) != 2 || left[0].Why != WhyNoImport || left[1].Why != WhyAgain {
		t.Fatal(len(list), left)
	}
	f, d := hclsyntax.ParseConfig([]byte(generated), "g.tf", hcl.InitialPos)
	if d.HasErrors() {
		t.Fatal(d)
	}
	for _, b := range f.Body.(*hclsyntax.Body).Blocks {
		for _, p := range list {
			if p.address() == b.Labels[0]+"."+b.Labels[1] {
				p.body, p.src = b.Body, []byte(generated)
			}
		}
	}
	return list
}

func all(files []File) string {
	s := ""
	for _, f := range files {
		s += f.Text
	}
	return s
}

func TestCodeIsReadable(t *testing.T) {
	list := workOn(t)
	s := all(render(list, "eu-west-3"))
	for _, x := range []string{"subnet_id     = aws_subnet.one.id", `[aws_security_group.web.id, "sg-0bbbbbbbb"]`, "ingress {", "from_port       = 0", `vpc_id = "vpc-0aaaaaaaa"`} {
		if !strings.Contains(s, x) {
			t.Error("not there: " + x + "\n" + s)
		}
	}
	for _, x := range []string{"SECRET", "region", "hibernation", "key_name", "host_id", "description"} {
		if strings.Contains(s, x) {
			t.Error("there: " + x)
		}
	}
	if i := imports(list); !strings.Contains(i, `"i-0aaaaaaaa@eu-west-3"`) || !strings.Contains(i, "aws_instance.web") {
		t.Error(i)
	}
}

func TestAWrongValueIsNotAccepted(t *testing.T) {
	list := workOn(t)
	p := list[len(list)-1]
	change := func(before, after map[string]any) *tfjson.Change { return &tfjson.Change{Before: before, After: after} }
	// Left out because it says "no", while the usual value is "yes": written in full.
	if !p.settle(change(map[string]any{"hibernation": false}, map[string]any{"hibernation": true})) || !strings.Contains(all(render(list, "")), "hibernation   ") {
		t.Error("not corrected")
	}
	// Still different after that: it is not hidden, the thing is left out.
	if p.settle(change(map[string]any{"hibernation": false}, map[string]any{"hibernation": true})) {
		t.Error("a real difference was accepted")
	}
	// A secret stays as it is, and never comes into the code.
	if !p.settle(change(map[string]any{"user_data": "SECRET-SCRIPT"}, map[string]any{"user_data": nil})) {
		t.Error("not kept as it is")
	}
	if s := all(render(list, "")); strings.Contains(s, "SECRET") || !strings.Contains(s, "ignore_changes = [user_data]") {
		t.Error(s)
	}
}

func TestMistakesAreCorrectedWhereTheyAre(t *testing.T) {
	list := workOn(t)
	files := render(list, "")
	line := func(x string) (string, int) {
		for _, f := range files {
			for i, l := range strings.Split(f.Text, "\n") {
				if strings.Contains(l, x) {
					return f.Name, i + 1
				}
			}
		}
		t.Fatal(x)
		return "", 0
	}
	m := mistake{Detail: `"instance_type": conflicts with launch_template`}
	m.Range = &struct {
		Filename string
		Start    struct{ Line int }
	}{}
	m.Range.Filename, m.Range.Start.Line = line("instance_type")
	if !correct(list, files, []mistake{m}, true) || strings.Contains(all(render(list, "")), "instance_type") {
		t.Error("not corrected")
	}
	if correct(list, files, []mistake{{Summary: "something else"}}, true) {
		t.Error("it would try for ever")
	}
	if correct(list, files, []mistake{m}, false); list[len(list)-1].why != WhyRefused {
		t.Error("it is not left out in the end")
	}
}

func alone(t *testing.T, typ, src string) *piece {
	t.Helper()
	f, d := hclsyntax.ParseConfig([]byte(src), "g.tf", hcl.InitialPos)
	if d.HasErrors() {
		t.Fatal(d)
	}
	p := &piece{thing: model.Thing{Type: typ}, label: "x", file: "data", src: []byte(src), body: f.Body.(*hclsyntax.Body).Blocks[0].Body, whole: map[string]bool{}, cut: map[string]bool{}, ignored: map[string]bool{}}
	p.hide()
	return p
}

func TestASecretIsFoundAtAnyDepth(t *testing.T) {
	s := all(render([]*piece{alone(t, "aws_cloudfront_distribution", `resource "a" "x" {
  comment = "shop"
  tags = { db_password = "SECRET1" }
  metadata_options { http_tokens = "required" }
  origin {
    domain_name = "a.example"
    custom_header {
      name  = "X-Origin-Verify"
      value = "SECRET2"
    }
  }
}`)}, ""))
	if strings.Contains(s, "SECRET") || !strings.Contains(s, "ignore_changes = [origin, tags]") || !strings.Contains(s, "http_tokens") || !strings.Contains(s, "shop") {
		t.Error(s)
	}
}

func TestDataIsNotRemovedAndCountsAreNotBroughtBack(t *testing.T) {
	if s := all(render([]*piece{alone(t, "aws_db_instance", `resource "a" "x" { password = null }`)}, "")); !strings.Contains(s, "prevent_destroy = true") || strings.Contains(s, "ignore_changes") {
		t.Error(s)
	}
	if s := all(render([]*piece{alone(t, "aws_ecs_service", `resource "a" "x" { desired_count = 2 }`)}, "")); strings.Contains(s, "= 2") || !strings.Contains(s, "[desired_count]") {
		t.Error(s)
	}
	if list, left := pieces(WriteOptions{Things: []model.Thing{{ID: "a", Type: "aws_instance", Import: "i-0", MadeBy: "workers"}}}); len(list) != 0 || left[0].Why != WhyOwned {
		t.Error("a server of a group is in the code")
	}
}

func TestOnlyWholeValuesBecomeReferences(t *testing.T) {
	vpc := &piece{thing: model.Thing{Type: "aws_vpc"}, label: "v"}
	p := &piece{thing: model.Thing{Type: "aws_subnet"}, label: "s"}
	refs := map[string]*piece{"vpc-0aaaaaaaa": vpc}
	for in, want := range map[string]string{
		`"vpc-0aaaaaaaa"`:                                `aws_vpc.v.id`,
		`["x", "vpc-0aaaaaaaa"]`:                         `["x", aws_vpc.v.id]`,
		`{ Note = "was \"vpc-0aaaaaaaa" }`:               `{ Note = "was \"vpc-0aaaaaaaa" }`,
		`{ "vpc-0aaaaaaaa" = "é", b = "vpc-0aaaaaaaa" }`: `{ "vpc-0aaaaaaaa" = "é", b = aws_vpc.v.id }`,
	} {
		if got := p.refer(in, refs); got != want {
			t.Errorf("%s: %s", in, got)
		}
	}
}

func TestCorrectingEnds(t *testing.T) {
	p := alone(t, "aws_vpc", `resource "a" "x" { bb = "1" }`)
	m := mistake{Address: "aws_vpc.x", Detail: "only one of `aa,bb,cc` can be specified"}
	n := 0
	for ; p.why == "" && n < 20; n++ {
		correct([]*piece{p}, nil, []mistake{m, m}, n < 10)
	}
	if n > 6 || !p.cut["bb"] {
		t.Error(n, p.cut, p.why)
	}
}
