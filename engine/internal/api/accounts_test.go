package api

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// standIn answers as aws and cf would, when this program is run by their name.
func standIn() {
	name := strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe")
	if name != "aws" && name != "cf" {
		return
	}
	line, home := strings.Join(os.Args[1:], " "), os.Getenv("HOME")
	f, _ := os.OpenFile(filepath.Join(home, "asked"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	fmt.Fprintln(f, name, line)
	f.Close()
	if os.Getenv("AWS_ACCESS_KEY_ID")+os.Getenv("CLOUDFLARE_API_TOKEN") != "" {
		fmt.Fprintln(os.Stderr, "a key came in")
		os.Exit(9)
	}
	fail := func(said string) { fmt.Fprintln(os.Stderr, said); os.Exit(254) }
	has := func(x string) bool { return strings.Contains(line+" ", x+" ") }
	key := func(x string) bool { return has("--profile " + x) }
	if _, err := os.Stat(filepath.Join(home, "ended")); err == nil && name == "aws" {
		fail("aws: [ERROR]: Error when retrieving token from sso: Token has expired and refresh failed")
	}
	part := func(x string) bool { _, err := os.Stat(filepath.Join(home, x)); return err == nil }
	answer := "[]"
	switch {
	case has("sts get-caller-identity") && key("perso"):
		answer = `{"Account":"222222222222","Arn":"arn:aws:iam::222222222222:root"}`
	case has("sts get-caller-identity"):
		who := map[bool]string{true: "root", false: "user/lea"}[key("chef")]
		answer = `{"Account":"111111111111","Arn":"arn:aws:iam::111111111111:` + who + `"}`
	case has("iam list-account-aliases") && !key("perso"):
		answer = `["entreprise"]`
	case has("iam list-account-aliases"):
		fail("An error occurred (AccessDenied) when calling the ListAccountAliases operation: User: arn:aws:iam::222222222222:root")
	case has("ec2 describe-regions"):
		answer = `["eu-west-3","us-east-1"]`
	case has("ec2 describe-vpcs") && (part("less-all") || part("less") && key("lea")):
		fail("An error occurred (UnauthorizedOperation) when calling the DescribeVpcs operation: You are not authorized to perform this operation.")
	case has("ec2 describe-vpcs") && has("--region eu-west-3"):
		answer = `[{"ID":"vpc-0aaaaaaaa","CIDR":"10.0.0.0/16","Default":false,"Tags":[{"Key":"Name","Value":"boutique"}]}]`
	case has("ec2 describe-vpcs"):
		answer = `[{"ID":"vpc-0dddddddd","CIDR":"172.31.0.0/16","Default":true,"Tags":[]}]`
	case has("ec2 describe-subnets") && has("--region eu-west-3"):
		answer = `[{"ID":"subnet-0aaaaaaaa","VPC":"vpc-0aaaaaaaa","CIDR":"10.0.1.0/24","Zone":"eu-west-3a","Default":false,"Tags":null}]`
	case has("elbv2 describe-load-balancers") && has("--region eu-west-3") && !key("perso"):
		answer = `[{"ARN":"arn:aws:elasticloadbalancing:eu-west-3:111111111111:loadbalancer/app/front/1","Name":"front","DNS":"Front-1.eu-west-3.elb.amazonaws.com","Scheme":"internet-facing","Type":"application","Subnets":["subnet-0aaaaaaaa"],"Groups":null}]`
	case has("lambda list-functions"):
		fail("An error occurred (AccessDeniedException) when calling the ListFunctions operation: User: arn:aws:iam::111111111111:user/lea is not authorized")
	case line == "auth list":
		answer = `[{"name":"default","boundDirectories":[]}]`
	case has("accounts list"):
		answer = `[{"id":"` + strings.Repeat("a", 32) + `","name":"Studio"}]`
	case has("zones list"):
		answer = `[{"id":"` + strings.Repeat("b", 32) + `","name":"exemple.fr"}]`
	case has("dns records list"):
		answer = `[{"id":"1","type":"CNAME","name":"www.exemple.fr","content":"front-1.eu-west-3.elb.amazonaws.com","proxied":true},{"id":"2","type":"TXT","name":"exemple.fr","content":"SECRET-TEXT"}]`
	}
	fmt.Println(answer)
	os.Exit(0)
}

// computer gives the test its own home, with the two command lines in it.
func computer(t *testing.T) string {
	t.Helper()
	home, self, ext := t.TempDir(), "", ""
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "windows" {
		ext = ".exe"
	}
	bin := filepath.Join(home, "bin")
	_ = os.Mkdir(bin, 0o700)
	b, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"aws", "cf"} {
		if err := os.WriteFile(filepath.Join(bin, n+ext), b, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	file := filepath.Join(home, "config")
	if err := os.WriteFile(file, []byte("[profile lea]\nregion = eu-west-3\n[profile chef]\n[profile perso]\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HOME", home)
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv("AWS_CONFIG_FILE", file)
	t.Setenv("AWS_SHARED_CREDENTIALS_FILE", filepath.Join(home, "none"))
	t.Setenv("AWS_ACCESS_KEY_ID", "AKIAWRONG")
	t.Setenv("CLOUDFLARE_API_TOKEN", "wrong")
	return home
}

func (r *rig) openAccount(provider, name, place string) []Project {
	r.t.Helper()
	code, body := r.do(r.human, "POST", "/v1/accounts", map[string]string{"provider": provider, "name": name, "place": place})
	if code != 200 {
		r.t.Fatal(code, body)
	}
	var out []Project
	_ = json.Unmarshal([]byte(body), &out)
	return out
}

func (r *rig) whole() World {
	r.t.Helper()
	_, body := r.do(r.human, "GET", "/v1/world", nil)
	var w World
	if err := json.Unmarshal([]byte(body), &w); err != nil {
		r.t.Fatal(err)
	}
	return w
}

func TestAccounts(t *testing.T) {
	home := computer(t)
	r := start(t)
	if _, body := r.do(r.human, "GET", "/v1/accounts", nil); !strings.Contains(body, `"names":["chef","lea","perso"]`) || !strings.Contains(body, `"command":"cf"`) {
		t.Fatal(body)
	}
	if code, _ := r.do(r.agent, "POST", "/v1/accounts", map[string]string{"provider": "aws", "name": "lea"}); code != 403 {
		t.Fatal("an agent connected an account")
	}
	space := func(name string) string {
		_, body := r.do(r.human, "POST", "/v1/world/items", map[string]string{"sort": "place", "kind": "group", "name": name})
		var x struct{ ID string }
		_ = json.Unmarshal([]byte(body), &x)
		return x.ID
	}
	own, company := space("Perso"), space("Entreprise")

	work := r.openAccount("aws", "chef", company)[0]
	if work.Environment != "entreprise" || work.Connections[0].Root == nil {
		t.Fatalf("%+v", work)
	}
	// A second key to the same account is not a second place. The lesser one goes first.
	again := r.openAccount("aws", "lea", "")[0]
	if again.ID != work.ID || len(again.Connections) != 2 || again.Connections[0].Name != "lea" || *again.Place != company {
		t.Fatalf("%+v", again)
	}
	mine := r.openAccount("aws", "perso", own)[0]
	r.openAccount("cloudflare", "default", own)

	w := r.whole()
	if len(w.Sources) != 3 {
		t.Fatal(len(w.Sources))
	}
	names := map[string]int{}
	byName, sourceOf := map[string]string{}, map[string]string{}
	for _, x := range w.Things {
		names[x.Name]++
		byName[x.Name] = x.ID
		if x.Source != nil {
			sourceOf[x.ID] = *x.Source
		}
		if x.Provenance != "delayed" && x.ID != "internet" {
			t.Error(x.Name, x.Provenance)
		}
	}
	if names["boutique"] != 2 || names["front"] != 1 || names["exemple.fr"] != 1 { // each account has its own network
		t.Fatal(names)
	}
	crossing := false
	for _, l := range w.Links {
		crossing = crossing || l.From == byName["exemple.fr"] && l.To == byName["front"]
	}
	if !crossing {
		t.Error("the domain does not lead to the load balancer of the other cloud")
	}
	_, scene := r.do(r.human, "GET", "/v1/projects/"+work.ID+"/scene", nil)
	if !strings.Contains(scene, "Functions could not be read") || !strings.Contains(scene, "1 networks that") {
		t.Error(scene)
	}
	all, _ := json.Marshal(w)
	if strings.Contains(string(all)+scene, "SECRET") || strings.Contains(string(all)+scene, "user/lea") {
		t.Error("something private came out")
	}

	// Everything asked is a question.
	asked, _ := os.ReadFile(filepath.Join(home, "asked"))
	for _, l := range strings.Split(strings.TrimSpace(string(asked)), "\n") {
		f := strings.Fields(l)
		last := strings.Join(f[1:3], " ")
		if f[1] == "dns" || f[1] == "r2" || f[1] == "kv" {
			last = f[3]
		}
		if !strings.Contains(last, " list") && !strings.Contains(last, " get") && !strings.Contains(last, " describe-") && last != "list" {
			t.Error("not only a question: " + l)
		}
	}

	// A change never mixes two spaces, and an agent never joins them by a link.
	if code, body := r.do(r.agent, "POST", "/v1/world/items", map[string]string{"sort": "link", "kind": "connects", "from": byName["exemple.fr"], "to": byName["front"]}); code != 400 || !strings.Contains(body, "two_spaces") {
		t.Error(code, body)
	}
	change := map[string]any{"title": "x", "operations": []any{map[string]any{"do": "add", "sort": "link", "kind": "connects", "from": byName["exemple.fr"], "to": byName["front"]}}}
	if code, body := r.do(r.human, "POST", "/v1/changes", change); code != 400 || !strings.Contains(body, "two_spaces") {
		t.Error(code, body)
	}

	// A key that sees less does not erase what the other sees, and what none sees any more stays.
	put := func(x string) { _ = os.WriteFile(filepath.Join(home, x), nil, 0o600) }
	put("less")
	if code, body := r.do(r.human, "POST", "/v1/projects/"+work.ID+"/refresh", nil); code != 200 || !strings.Contains(body, "boutique") {
		t.Error(code, body)
	}
	put("less-all")
	if code, body := r.do(r.human, "POST", "/v1/projects/"+work.ID+"/refresh", nil); code != 422 || !strings.Contains(body, "read_in_part") {
		t.Error(code, body)
	}
	if after := r.whole(); len(after.Things) != len(w.Things) || after.Summary.Unreadable != 1 {
		t.Error(len(after.Things), after.Summary)
	}
	_ = os.Remove(filepath.Join(home, "less"))
	_ = os.Remove(filepath.Join(home, "less-all"))
	if code, body := r.do(r.human, "POST", "/v1/projects/"+work.ID+"/refresh", nil); code != 200 {
		t.Error(code, body)
	}

	// A person stops the use of a key. The last one stays.
	forget := func(name string) (int, string) {
		return r.do(r.human, "POST", "/v1/projects/"+work.ID+"/forget-key", map[string]string{"name": name})
	}
	if code, body := forget("chef"); code != 200 || strings.Contains(body, "chef") {
		t.Error(code, body)
	}
	if code, body := forget("lea"); code != 409 || !strings.Contains(body, "last_key") {
		t.Error(code, body)
	}

	// When the sign-in ends, what was read stays, and the reason is said.
	if err := os.WriteFile(filepath.Join(home, "ended"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if code, body := r.do(r.agent, "POST", "/v1/projects/"+mine.ID+"/refresh", nil); code != 422 || !strings.Contains(body, "sign_in_ended") {
		t.Error(code, body)
	}
	if after := r.whole(); len(after.Things) != len(w.Things) || after.Summary.Unreadable != 1 {
		t.Error(len(after.Things), after.Summary)
	}
	_ = os.Remove(filepath.Join(home, "ended"))
	if code, body := r.do(r.human, "POST", "/v1/projects/"+mine.ID+"/refresh", nil); code != 200 {
		t.Error(code, body)
	}
	for _, x := range []string{"trust", "compare"} {
		if code, body := r.do(r.human, "POST", "/v1/projects/"+mine.ID+"/"+x, map[string]any{}); code != 400 {
			t.Error(x, code, body)
		}
	}
	// A profile that was given to another account is not followed there.
	b, _ := os.ReadFile(os.Getenv("AWS_CONFIG_FILE"))
	_ = os.WriteFile(os.Getenv("AWS_CONFIG_FILE"), []byte(strings.ReplaceAll(string(b), "perso", "x")), 0o600)
	if code, _ := r.do(r.human, "POST", "/v1/projects/"+mine.ID+"/refresh", nil); code != 422 {
		t.Error(code)
	}
}

func TestAnAccountThatSaysNothingIsNotEmpty(t *testing.T) {
	if loses(model.Graph{Things: []model.Thing{{ID: "a"}}, Lacks: []string{"Servers"}}, model.Graph{Lacks: []string{"Servers eu-west-3"}}) {
		t.Error("what was never read is not lost")
	}
	if !loses(model.Graph{Things: []model.Thing{{ID: "a"}}}, model.Graph{Lacks: []string{"Servers eu-west-3"}}) {
		t.Error("a failure emptied the picture")
	}
	if loses(model.Graph{Things: []model.Thing{{ID: "a"}}}, model.Graph{}) {
		t.Error("what was removed there stays here")
	}
}

func TestAccountIsForgottenWithItsKeys(t *testing.T) {
	computer(t)
	r := start(t)
	p := r.openAccount("aws", "lea", "")[0]
	if code, _ := r.do(r.human, "DELETE", "/v1/projects/"+p.ID, nil); code/100 != 2 {
		t.Fatal(code)
	}
	_, body := r.do(r.human, "GET", "/v1/activity", nil)
	var list []Event
	_ = json.Unmarshal([]byte(body), &list)
	for _, e := range list {
		if e.Type == "project.removed" {
			if code, body := r.do(r.human, "POST", fmt.Sprintf("/v1/activity/%d/undo", e.Seq), nil); code/100 != 2 {
				t.Fatal(code, body)
			}
		}
	}
	if code, body := r.do(r.human, "POST", "/v1/projects/"+p.ID+"/refresh", nil); code != 422 {
		t.Fatal("a permission came back by itself", code, body)
	}
	if q := r.openAccount("aws", "lea", "")[0]; len(q.Connections) != 1 || q.Problem != nil {
		t.Fatalf("%+v", q)
	}
}
