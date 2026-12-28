package api

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// Writing itself needs a real tool and an emulator: TestWriteEmulator.
func TestCodeIsKeptByAPersonOnly(t *testing.T) {
	computer(t)
	r := start(t)
	p := r.openAccount("aws", "lea", "")[0]
	at := "/v1/projects/" + p.ID
	if code, body := r.do(r.human, "GET", at+"/code", nil); code != 200 || !strings.Contains(body, `"things":[]`) {
		t.Fatal(code, body)
	}
	id := "aws_vpc.vpc-0aaaaaaaa@eu-west-3"
	r.server.drafts[p.ID] = opentofu.Draft{At: time.Now(), IDs: []string{id}, Imports: 1,
		Files: []opentofu.File{{Name: "main.tf", Text: "resource \"aws_vpc\" \"boutique\" {\n  cidr_block = \"10.0.0.0/16\"\n}\n"}, {Name: ".gitignore", Text: "*.tfstate\n"}},
		Left:  []opentofu.Left{{ID: "x", Name: "front", Why: opentofu.WhyNoImport}},
		Graph: model.Graph{Resources: 1, Things: []model.Thing{{ID: "aws_vpc.boutique", Type: "aws_vpc", Kind: "network", Provider: "aws", Name: "boutique", Prominence: "zone", Lifecycle: "exists", Real: "aws_vpc/vpc-0aaaaaaaa", Facts: []model.Fact{}}}}}
	if code, body := r.do(r.agent, "GET", at+"/code", nil); code != 200 || !strings.Contains(body, p.ID+":"+id) {
		t.Error(code, body)
	}
	// Read again, what was proven before says nothing any more.
	was := r.server.drafts[p.ID]
	if code, body := r.do(r.human, "POST", at+"/refresh", nil); code != 200 {
		t.Fatal(code, body)
	}
	if code, body := r.do(r.agent, "GET", at+"/code", nil); code != 200 || strings.Contains(body, id) {
		t.Error("an old proof is still shown", code, body)
	}
	r.server.drafts[p.ID] = was
	dir := filepath.Join(t.TempDir(), "company")
	// An earlier try that stopped after writing the files does not get in the way.
	if ok, err := opentofu.Save(t.Context(), was.Files, dir); !ok || err != nil {
		t.Fatal(ok, err)
	}
	keep := map[string]string{"folder": dir}
	if code, _ := r.do(r.agent, "POST", at+"/keep-code", keep); code != 403 {
		t.Error("an agent kept it")
	}
	full := t.TempDir()
	_ = os.WriteFile(filepath.Join(full, "mine"), nil, 0o600)
	if code, body := r.do(r.human, "POST", at+"/keep-code", map[string]string{"folder": full}); code != 400 {
		t.Error(code, body)
	}
	if code, body := r.do(r.human, "POST", at+"/keep-code", keep); code != 200 || !strings.Contains(body, `"trusted":true`) || !strings.Contains(body, "lea") || !strings.Contains(body, `"history":true`) {
		t.Fatal(code, body)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "main.tf")); err != nil || !strings.Contains(string(b), "boutique") {
		t.Error(err)
	}
	if _, err := os.Stat(filepath.Join(dir, ".git", "refs")); err != nil {
		t.Error("no history of the code")
	}
	n := 0
	for _, x := range r.whole().Things {
		if x.Name == "boutique" {
			n++
			if x.Source == nil || *x.Source == p.ID {
				t.Error("it still looks as if it had no code")
			}
		}
	}
	if n != 1 {
		t.Error("drawn", n, "times")
	}
	if code, _ := r.do(r.human, "POST", at+"/keep-code", map[string]string{"folder": dir + "2"}); code != 404 {
		t.Error("it could be kept twice")
	}
}
