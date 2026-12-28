package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
	"github.com/chawkitariq/infrarium/engine/internal/store"
)

func TestMain(m *testing.M) {
	opentofu.RunChild()
	standIn()
	os.Exit(m.Run())
}

type rig struct {
	t            *testing.T
	url, dir     string
	human, agent string
	server       *Server
}

func start(t *testing.T) *rig {
	t.Helper()
	dir := t.TempDir()
	st, _, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	o, err := st.Owner("Sara")
	if err != nil {
		t.Fatal(err)
	}
	s := NewServer(st, filepath.Join(dir, "work"))
	s.AgentKeys, s.Command = filepath.Join(dir, "agents"), []string{"infrarium", "mcp"}
	r := &rig{t: t, dir: dir, server: s,
		human: s.Issue(policy.Caller{Person: o.ID, Role: o.Role, Actor: "human"}),
		agent: s.Issue(policy.Caller{Person: o.ID, Role: o.Role, Actor: "agent"})}
	srv := httptest.NewUnstartedServer(nil)
	srv.Config.Handler = s.Handler(srv.Listener.Addr().String())
	srv.Start()
	t.Cleanup(srv.Close)
	r.url = srv.URL
	return r
}

func (r *rig) do(token, method, path string, body any, change ...func(*http.Request)) (int, string) {
	r.t.Helper()
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, r.url+path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for _, c := range change {
		c(req)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		r.t.Fatal(err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(out)
}

// copyOf gives a test its own project, so that changes to it can be detected.
func copyOf(t *testing.T, name string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), name)
	if err := os.CopyFS(dir, os.DirFS("../../../fixtures/"+name)); err != nil {
		t.Fatal(err)
	}
	return dir
}

func fingerprint(t *testing.T, dir string) string {
	t.Helper()
	h := sha256.New()
	err := filepath.WalkDir(dir, func(p string, e fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(dir, p)
		io.WriteString(h, rel+"\x00")
		if !e.IsDir() {
			b, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			h.Write(b)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return string(h.Sum(nil))
}

func (r *rig) importProject(dir, vars string) Project {
	r.t.Helper()
	body := ImportRequest{Path: dir, Directory: "."}
	if vars != "" {
		body.VarFile = &vars
	}
	code, out := r.do(r.agent, "POST", "/v1/projects", body)
	if code != 200 {
		r.t.Fatalf("import: %d %s", code, out)
	}
	var p Project
	_ = json.Unmarshal([]byte(out), &p)
	return p
}

func TestOnlyKnownCallersFromKnownPlaces(t *testing.T) {
	r := start(t)
	for name, c := range map[string]struct {
		token  string
		change func(*http.Request)
		want   int
	}{
		"right":        {r.agent, func(*http.Request) {}, 200},
		"app":          {r.human, func(q *http.Request) { q.Header.Set("Origin", AppOrigin) }, 200},
		"no token":     {"", func(*http.Request) {}, 401},
		"wrong token":  {"nope", func(*http.Request) {}, 401},
		"web page":     {r.human, func(q *http.Request) { q.Header.Set("Origin", "https://evil.example") }, 403},
		"null origin":  {r.human, func(q *http.Request) { q.Header.Set("Origin", "null") }, 403},
		"rebound name": {r.human, func(q *http.Request) { q.Host = "evil.example" }, 403},
	} {
		if code, out := r.do(c.token, "GET", "/v1/projects", nil, c.change); code != c.want {
			t.Errorf("%s: got %d %s, want %d", name, code, out, c.want)
		}
	}
}

func TestImportIsReadOnlyAndRepeatable(t *testing.T) {
	r := start(t)
	dir := copyOf(t, "shop-website")
	before := fingerprint(t, dir)
	a := r.importProject(dir, "env/production.tfvars")
	b := r.importProject(dir, "env/production.tfvars")
	if a.ID != b.ID || a.Trusted {
		t.Errorf("importing twice gave %v and %v", a, b)
	}
	if other := r.importProject(dir, "env/staging.tfvars"); other.ID == a.ID {
		t.Error("two environments became one project")
	}
	code, out := r.do(r.agent, "GET", "/v1/projects/"+a.ID+"/scene", nil)
	var s Scene
	if err := json.Unmarshal([]byte(out), &s); err != nil || code != 200 || s.Resources != 33 || len(s.Things) != 34 {
		t.Errorf("scene: %d %v, %d resources, %d things", code, err, s.Resources, len(s.Things))
	}
	if strings.Contains(out, "null") {
		t.Error("the contract promises lists, not null")
	}
	if fingerprint(t, dir) != before {
		t.Error("importing changed the project folder")
	}
	r.noSecrets(out)
}

// noSecrets looks for the value planted in the fixture, everywhere the engine writes.
func (r *rig) noSecrets(outputs ...string) {
	r.t.Helper()
	const secret = "SEEDED-SECRET"
	for _, o := range outputs {
		if strings.Contains(o, secret) {
			r.t.Error("a secret was sent to a client")
		}
	}
	_ = filepath.WalkDir(r.dir, func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			if b, _ := os.ReadFile(p); bytes.Contains(b, []byte(secret)) {
				r.t.Errorf("a secret was written to %s", filepath.Base(p))
			}
		}
		return nil
	})
}

func TestTrustIsHumanOnlyAndRequired(t *testing.T) {
	r := start(t)
	p := r.importProject(copyOf(t, "shop-website"), "env/production.tfvars")
	path := "/v1/projects/" + p.ID
	if code, _ := r.do(r.human, "POST", path+"/compare", nil); code != 403 {
		t.Errorf("an untrusted project was run: %d", code)
	}
	if code, _ := r.do(r.agent, "POST", path+"/trust", nil); code != 403 {
		t.Errorf("an agent could trust a project: %d", code)
	}
	code, out := r.do(r.human, "POST", path+"/trust", nil)
	if code != 200 || !strings.Contains(out, `"trusted":true`) {
		t.Errorf("trust: %d %s", code, out)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, strings.Replace(r.url, "http", "ws", 1)+"/v1/events?after=0",
		&websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + r.agent}, "Origin": {AppOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var got []string
	for range 3 {
		var e Event
		if err := wsjson.Read(ctx, c, &e); err != nil {
			t.Fatal(err)
		}
		if e.Person == nil || *e.Person == "" {
			t.Errorf("%s names nobody", e.Type)
		}
		got = append(got, e.Type+" by "+string(e.Actor))
	}
	want := []string{"project.imported by agent", "refused.trustProject by agent", "project.trusted by human"}
	if !slices.Equal(got, want) {
		t.Errorf("events %v, want %v", got, want)
	}
}

func TestContractAndPolicyAgreeOnHumanOnly(t *testing.T) {
	b, err := os.ReadFile("../../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var marked []string
	for _, m := range regexp.MustCompile(`operationId: (\w+)\r?\n\s+x-human-only: true`).FindAllStringSubmatch(string(b), -1) {
		marked = append(marked, m[1])
	}
	if !slices.Equal(marked, policy.HumanOnly) {
		t.Errorf("contract %v, policy %v", marked, policy.HumanOnly)
	}
}

func need(t *testing.T, tool string) string {
	t.Helper()
	p, err := exec.LookPath(tool)
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatalf("%s is required in CI", tool)
		}
		t.Skipf("%s is not installed", tool)
	}
	return p
}

func tofu(t *testing.T, bin, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command(bin, args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("tofu %s: %v\n%s", args[0], err, out)
	}
	return string(out)
}

// A project with real state, using only resources built into OpenTofu.
func TestCompareLeavesProjectStateAndPlanUnchanged(t *testing.T) {
	bin := need(t, "tofu")
	r := start(t)
	dir := t.TempDir()
	code := `
variable "password" { default = "SEEDED-SECRET" }
resource "terraform_data" "kept" { input = "same" }
resource "terraform_data" "edited" { input = "one" }
resource "terraform_data" "removed" { input = var.password }
`
	file := filepath.Join(dir, "main.tf")
	if err := os.WriteFile(file, []byte(code), 0o644); err != nil {
		t.Fatal(err)
	}
	tofu(t, bin, dir, "init", "-no-color")
	tofu(t, bin, dir, "apply", "-auto-approve", "-no-color")
	code = strings.Replace(code, `"one"`, `"two"`, 1)
	code = code[:strings.Index(code, `resource "terraform_data" "removed"`)] + `resource "terraform_data" "added" { input = var.password }`
	if err := os.WriteFile(file, []byte(code), 0o644); err != nil {
		t.Fatal(err)
	}

	// Progress lines come in any order, because OpenTofu reads in parallel.
	plan := func() string {
		out := tofu(t, bin, dir, "plan", "-no-color", "-lock=false")
		return regexp.MustCompile(`(?m)^.*: Refreshing state\.\.\. .*\n`).ReplaceAllString(out, "")
	}
	planBefore, before := plan(), fingerprint(t, dir)
	p := r.importProject(dir, "")
	r.do(r.human, "POST", "/v1/projects/"+p.ID+"/trust", nil)
	status, out := r.do(r.agent, "POST", "/v1/projects/"+p.ID+"/compare", nil)
	if status != 200 {
		t.Fatalf("compare: %d %s", status, out)
	}
	if fingerprint(t, dir) != before {
		t.Error("comparing changed the project folder or its state")
	}
	if plan() != planBefore {
		t.Error("the plan changed")
	}
	var s Scene
	_ = json.Unmarshal([]byte(out), &s)
	got := map[string]string{}
	for _, x := range s.Things {
		got[strings.TrimPrefix(x.Address, "terraform_data.")] = string(x.Lifecycle) + "/" + string(x.Provenance)
	}
	for n, want := range map[string]string{"kept": "present/delayed", "edited": "update/delayed", "removed": "delete/delayed", "added": "create/planned"} {
		if got[n] != want {
			t.Errorf("%s is %q, want %q", n, got[n], want)
		}
	}
	r.noSecrets(out)
	if left, _ := filepath.Glob(filepath.Join(r.dir, "work", "compare-*")); len(left) != 0 {
		t.Error("the private copy was not deleted")
	}
}

func TestCompareErrorsDoNotLeak(t *testing.T) {
	need(t, "tofu")
	r := start(t)
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte(`
variable "password" { default = "SEEDED-SECRET" }
resource "terraform_data" "x" {
  input = var.password
  lifecycle {
    precondition {
      condition     = var.password == "other"
      error_message = "wrong ${var.password}"
    }
  }
}`), 0o644)
	p := r.importProject(dir, "")
	r.do(r.human, "POST", "/v1/projects/"+p.ID+"/trust", nil)
	code, out := r.do(r.agent, "POST", "/v1/projects/"+p.ID+"/compare", nil)
	if code != 422 || !strings.Contains(out, "Resource precondition failed") {
		t.Errorf("got %d %s", code, out)
	}
	r.noSecrets(out)
}

// With the real AWS provider, but no account: everything is still to be created,
// so OpenTofu has nothing to ask AWS. Needs the network, so it runs in CI.
func TestCompareWithAWSProvider(t *testing.T) {
	if os.Getenv("INFRARIUM_TEST_PROVIDER") == "" {
		t.Skip("set INFRARIUM_TEST_PROVIDER=1 to download the AWS provider")
	}
	need(t, "tofu")
	fake := filepath.Join(t.TempDir(), "credentials")
	_ = os.WriteFile(fake, []byte("[default]\naws_access_key_id = fake\naws_secret_access_key = fake\n"), 0o600)
	t.Setenv("AWS_SHARED_CREDENTIALS_FILE", fake)
	r := start(t)
	dir := copyOf(t, "shop-website")
	// The provider must not check the fake sign-in.
	_ = os.WriteFile(filepath.Join(dir, "versions.tofu"), []byte(`
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
provider "aws" {
  region                      = var.region
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_metadata_api_check     = true
}`), 0o644)
	before := fingerprint(t, dir)
	p := r.importProject(dir, "env/production.tfvars")
	r.do(r.human, "POST", "/v1/projects/"+p.ID+"/trust", nil)
	code, out := r.do(r.agent, "POST", "/v1/projects/"+p.ID+"/compare", nil)
	if code != 200 {
		t.Fatalf("compare: %d %s", code, out)
	}
	var s Scene
	_ = json.Unmarshal([]byte(out), &s)
	if s.Resources != 33 {
		t.Errorf("the plan has %d resources, the static reading 33", s.Resources)
	}
	for _, x := range s.Things {
		if x.ID != "internet" && x.Lifecycle != "create" {
			t.Errorf("%s is %s", x.ID, x.Lifecycle)
		}
	}
	if fingerprint(t, dir) != before {
		t.Error("comparing changed the project folder")
	}
	r.noSecrets(out)
}

// Without this, a project on another workspace would look entirely new.
func TestCompareUsesTheSelectedWorkspace(t *testing.T) {
	bin := need(t, "tofu")
	r := start(t)
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte(`resource "terraform_data" "x" { input = "same" }`), 0o644)
	tofu(t, bin, dir, "init", "-no-color")
	tofu(t, bin, dir, "workspace", "new", "blue")
	tofu(t, bin, dir, "apply", "-auto-approve", "-no-color")
	p := r.importProject(dir, "")
	r.do(r.human, "POST", "/v1/projects/"+p.ID+"/trust", nil)
	code, out := r.do(r.agent, "POST", "/v1/projects/"+p.ID+"/compare", nil)
	if code != 200 || !strings.Contains(out, `"lifecycle":"present"`) {
		t.Errorf("got %d %s", code, out)
	}
}

func (r *rig) compared(dir string) (int, Scene, string) {
	r.t.Helper()
	p := r.importProject(dir, "")
	r.do(r.human, "POST", "/v1/projects/"+p.ID+"/trust", nil)
	code, out := r.do(r.agent, "POST", "/v1/projects/"+p.ID+"/compare", nil)
	var s Scene
	_ = json.Unmarshal([]byte(out), &s)
	return code, s, out
}

func TestCompareFindsTheStateOfAPartialBackend(t *testing.T) {
	bin := need(t, "tofu")
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte("terraform {\n  backend \"local\" {}\n}\nresource \"terraform_data\" \"x\" {}\n"), 0o644)
	tofu(t, bin, dir, "init", "-backend-config=path=prod.tfstate", "-no-color")
	tofu(t, bin, dir, "apply", "-auto-approve", "-no-color")
	if code, s, out := start(t).compared(dir); code != 200 || s.Things[0].Lifecycle != "present" || len(s.Notes) != 0 {
		t.Errorf("%d %s", code, out)
	}
}

func TestCompareSaysWhenNoStateWasFound(t *testing.T) {
	need(t, "tofu")
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte(`resource "terraform_data" "x" {}`), 0o644)
	if code, s, out := start(t).compared(dir); code != 200 || len(s.Notes) != 1 || !strings.Contains(s.Notes[0], "No record of existing") {
		t.Errorf("%d %s", code, out)
	}
}

func TestCompareNeverCreatesAWorkspace(t *testing.T) {
	need(t, "tofu")
	dir, state := t.TempDir(), filepath.ToSlash(t.TempDir())
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte("terraform {\n  backend \"local\" {\n    path          = \""+state+"/s.tfstate\"\n    workspace_dir = \""+state+"/ws\"\n  }\n}\nresource \"terraform_data\" \"x\" {}\n"), 0o644)
	_ = os.Mkdir(filepath.Join(dir, ".terraform"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, ".terraform", "environment"), []byte("blue"), 0o644)
	code, _, out := start(t).compared(dir)
	if code != 422 || !strings.Contains(out, "does not exist") {
		t.Errorf("%d %s", code, out)
	}
	if left, _ := os.ReadDir(state); len(left) != 0 {
		t.Error("something was written where the state is kept")
	}
}

func TestCompareSeesBuiltFiles(t *testing.T) {
	bin := need(t, "tofu")
	dir := t.TempDir()
	_ = os.Mkdir(filepath.Join(dir, "dist"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "dist", "a.txt"), nil, 0o644)
	_ = os.WriteFile(filepath.Join(dir, "main.tf"), []byte(`resource "terraform_data" "x" { input = fileset("${path.module}/dist", "*") }`), 0o644)
	tofu(t, bin, dir, "init", "-no-color")
	tofu(t, bin, dir, "apply", "-auto-approve", "-no-color")
	if code, s, out := start(t).compared(dir); code != 200 || s.Things[0].Lifecycle != "present" {
		t.Errorf("%d %s", code, out)
	}
}

func connection(name string) TrustRequest {
	return TrustRequest{Connections: &[]Connection{{Provider: "aws", Name: name}}}
}

func TestTrustCoversOnlyWhatWasTrusted(t *testing.T) {
	r := start(t)
	config := filepath.Join(t.TempDir(), "config")
	_ = os.WriteFile(config, []byte("[profile shop]\n"), 0o600)
	t.Setenv("AWS_CONFIG_FILE", config)
	dir := t.TempDir()
	file := filepath.Join(dir, "main.tf")
	_ = os.WriteFile(file, []byte(`resource "terraform_data" "x" {}`), 0o644)
	p := r.importProject(dir, "")
	path := "/v1/projects/" + p.ID
	trusted := func() bool {
		_, out := r.do(r.agent, "GET", "/v1/projects", nil)
		return strings.Contains(out, `"trusted":true`)
	}
	if code, _ := r.do(r.human, "POST", path+"/trust", connection("nobody")); code != 400 || trusted() {
		t.Error("an unknown profile was accepted")
	}
	if _, out := r.do(r.human, "POST", path+"/trust", connection("shop")); !strings.Contains(out, `"connections":[{"name":"shop","provider":"aws"}]`) {
		t.Error(out)
	}
	two := TrustRequest{Connections: &[]Connection{{Provider: "aws", Name: "shop"}, {Provider: "aws", Name: "shop"}}}
	if code, _ := r.do(r.human, "POST", path+"/trust", two); code != 400 {
		t.Error("two connections to one provider were accepted")
	}
	_ = os.WriteFile(config, []byte("[profile other]\n"), 0o600)
	if code, out := r.do(r.agent, "POST", path+"/compare", nil); code != 422 || !strings.Contains(out, "no longer on this computer") {
		t.Errorf("a missing connection was replaced by another: %d %s", code, out)
	}
	_ = os.WriteFile(file, []byte(`resource "terraform_data" "x" { input = 2 }`), 0o644)
	if r.do(r.agent, "POST", path+"/refresh", nil); !trusted() {
		t.Error("an ordinary change ended the trust")
	}
	_ = os.WriteFile(file, []byte("resource \"terraform_data\" \"x\" {\n  provisioner \"local-exec\" { command = \"id\" }\n}"), 0o644)
	if code, _ := r.do(r.agent, "POST", path+"/compare", nil); code != 403 || trusted() {
		t.Errorf("new code ran under the old trust: %d", code)
	}
}
