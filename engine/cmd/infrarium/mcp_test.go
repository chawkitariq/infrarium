package main

import (
	"bufio"
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/chawkitariq/infrarium/engine/internal/api"
)

// The real program, driven by a neutral MCP client, as any AI program would.
func TestAnAgentOverMCP(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data folder")
	bin, run := program(t, dir)
	stop := run()
	defer func() { stop() }()
	project := filepath.Join(t.TempDir(), "shop-website")
	if err := os.CopyFS(project, os.DirFS("../../../fixtures/shop-website")); err != nil {
		t.Fatal(err)
	}
	person := client{dir: dir}
	var a api.Agent
	if err := person.call("human", "POST", "/v1/agents", api.NewAgent{Name: "Neutral"}, &a); err != nil {
		t.Fatal(err)
	}
	c := mcp.NewClient(&mcp.Implementation{Name: "neutral", Version: "1"}, nil)
	s, err := c.Connect(t.Context(), &mcp.CommandTransport{Command: exec.Command(a.Command, a.Args...)}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	list, err := s.ListTools(t.Context(), nil)
	if err != nil || len(list.Tools) != 28 {
		t.Fatal(list, err)
	}
	use := func(name string, args map[string]any) (string, bool) {
		t.Helper()
		r, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: args})
		if err != nil {
			t.Fatal(name, err)
		}
		return r.Content[0].(*mcp.TextContent).Text, r.IsError
	}
	must := func(name string, args map[string]any, want ...string) string {
		t.Helper()
		out, bad := use(name, args)
		for _, x := range want {
			if bad || !strings.Contains(out, x) {
				t.Errorf("%s: %q is missing from\n%s", name, x, out)
			}
		}
		return out
	}
	must("world_overview", nil, "Nothing is here yet")
	must("project_detect", map[string]any{"path": project}, "env/production.tfvars")
	must("project_import", map[string]any{"path": project, "directory": ".", "varFile": "env/production.tfvars"}, "is in Infrarium")
	must("world_overview", nil, "AWS", "eu-west-3", "33 resources", "not trusted")
	found := must("world_search", map[string]any{"text": "database"}, "result", "id prj_")
	_, id, _ := strings.Cut(found, "id ")
	id = id[:strings.IndexAny(id, ",)]")]
	must("thing_get", map[string]any{"id": id}, "Settings:", "declared")
	must("access_explain", map[string]any{"to": id}, "Nothing was measured")
	must("world_show", map[string]any{"ids": []string{id}, "note": "This one"}, "Pointed out")
	must("item_add", map[string]any{"suggest": true, "items": []any{map[string]any{"sort": "place", "kind": "site", "name": "Nice"}}}, "waits for the person")
	must("work_say", map[string]any{"title": "Drawing the office"}, "Shown")
	made := must("item_add", map[string]any{"items": []any{
		map[string]any{"ref": "office", "sort": "place", "kind": "site", "name": "Paris office"},
		map[string]any{"ref": "nas", "sort": "thing", "kind": "storage", "name": "Files", "parent": "office", "facts": []any{map[string]any{"name": "Size", "value": "8 TB"}}},
		map[string]any{"sort": "link", "kind": "connects", "from": "nas", "to": id},
	}}, "Paris office", "Files", "id lnk_")
	files := made[strings.Index(made, "thg_"):][:20]
	must("item_change", map[string]any{"id": files, "name": "Archive", "facts": []any{map[string]any{"name": "Owner", "value": "Sara"}}}, "Archive")
	must("thing_get", map[string]any{"id": files}, "Archive", "8 TB", "Sara", "id lnk_")
	must("item_remove", map[string]any{"id": files}, "Removed")
	log := must("activity_list", map[string]any{"about": files}, "item.removed", ", change ")
	number, _ := strconv.Atoi(strings.FieldsFunc(log[strings.Index(log, ", change ")+9:], func(r rune) bool { return r < '0' || r > '9' })[0])
	must("change_undo", map[string]any{"change": number}, "Undone")
	must("thing_get", map[string]any{"id": files}, "Archive", "in Paris office", "id lnk_")
	must("person_view", nil, "whole infrastructure")
	must("human_request", map[string]any{"text": "May I compare?"}, "Asked")
	must("human_answers", nil, "No answer yet")
	must("names_list", nil)
	project1 := strings.Split(id, ":")[0]
	must("project_refresh", map[string]any{"project": project1}, "33 resources")
	if out, bad := use("project_compare", map[string]any{"project": project1}); !bad || !strings.Contains(out, "human must trust") {
		t.Error("compared without trust:", out)
	}
	// The agent goes on after the engine starts again, with a new key.
	stop()
	if out, bad := use("world_overview", nil); !bad || !strings.Contains(out, "Open the app") {
		t.Error(out)
	}
	stop = run()
	must("world_overview", nil, "Paris office")
	// And stops when its access is taken back.
	if err := person.call("human", "DELETE", "/v1/agents/"+a.ID, nil, new([]api.Agent)); err != nil {
		t.Fatal(err)
	}
	if out, bad := use("world_overview", nil); !bad || !strings.Contains(out, "no access") {
		t.Error("it still reads:", out)
	}
	out, _ := exec.Command(bin, "--data-dir", dir, "call", "world_search", `{"text":"paris"}`).Output()
	if !strings.Contains(string(out), "Paris office") {
		t.Error("the command line does not offer the same tools:", string(out))
	}
}

// program builds the real one, and returns how to start its engine.
func program(t *testing.T, dir string) (string, func() func()) {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "infrarium")
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	return bin, func() func() {
		e := exec.Command(bin, "--data-dir", dir, "engine", "--stay-with-parent")
		in, _ := e.StdinPipe()
		out, _ := e.StdoutPipe()
		if err := e.Start(); err != nil {
			t.Fatal(err)
		}
		line, err := bufio.NewReader(out).ReadString('\n')
		if err != nil || !strings.HasPrefix(line, "{") {
			t.Fatal(line, err)
		}
		return func() { in.Close(); _ = e.Wait() }
	}
}

type withKey string

func (k withKey) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(k))
	return http.DefaultTransport.RoundTrip(r)
}

// The usual way: a neutral client over HTTP, which only keeps an address and a key.
func TestAnAgentOverHTTP(t *testing.T) {
	dir := t.TempDir()
	_, run := program(t, dir)
	stop := run()
	defer func() { stop() }()
	person := client{dir: dir}
	add := func(n api.NewAgent) (a api.Agent) {
		t.Helper()
		if err := person.call("human", "POST", "/v1/agents", n, &a); err != nil {
			t.Fatal(err)
		}
		return
	}
	var paris api.Item
	site, name := "site", "Paris office"
	if err := person.call("human", "POST", "/v1/world/items", api.NewItem{Sort: "place", Kind: &site, Name: &name}, &paris); err != nil {
		t.Fatal(err)
	}
	other := "Lyon office"
	if err := person.call("human", "POST", "/v1/world/items", api.NewItem{Sort: "place", Kind: &site, Name: &other}, new(api.Item)); err != nil {
		t.Fatal(err)
	}
	all, one := add(api.NewAgent{Name: "All"}), add(api.NewAgent{Name: "One", Places: &[]string{paris.ID}})
	if all.URL == nil || all.Key == nil || strings.Contains(strings.Join(all.Args, " "), *all.Key) {
		t.Fatalf("%+v", all)
	}
	see := func(a api.Agent, key string) (string, error) {
		s, err := mcp.NewClient(&mcp.Implementation{Name: "neutral", Version: "1"}, nil).Connect(t.Context(),
			&mcp.StreamableClientTransport{Endpoint: *a.URL, HTTPClient: &http.Client{Transport: withKey(key)}, MaxRetries: -1}, nil)
		if err != nil {
			return "", err
		}
		defer s.Close()
		list, err := s.ListTools(t.Context(), nil)
		if err != nil || len(list.Tools) != 28 {
			t.Fatal(list, err)
		}
		r, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: "world_overview"})
		if err != nil {
			return "", err
		}
		return r.Content[0].(*mcp.TextContent).Text, nil
	}
	if out, err := see(all, *all.Key); err != nil || !strings.Contains(out, "Lyon") {
		t.Error(out, err)
	}
	if out, err := see(one, *one.Key); err != nil || strings.Contains(out, "Lyon") || !strings.Contains(out, "Paris") {
		t.Error("it does not keep to its places:", out, err)
	}
	send := func(key, path string, change func(*http.Request)) int {
		r, _ := http.NewRequest("POST", strings.TrimSuffix(*all.URL, "/mcp")+path, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Accept", "application/json, text/event-stream")
		r.Header.Set("Authorization", "Bearer "+key)
		change(r)
		res, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	same := func(*http.Request) {}
	human, _ := os.ReadFile(filepath.Join(dir, "human.token"))
	for what, x := range map[string][2]int{
		"no key":             {send("", "/mcp", same), 401},
		"a wrong key":        {send("infrarium_x", "/mcp", same), 401},
		"the person's token": {send(string(human), "/mcp", same), 401},
		"another agent":      {send("", "/mcp", func(r *http.Request) { r.Header.Set("Infrarium-Agent", all.ID) }), 401},
		"a web page":         {send(*all.Key, "/mcp", func(r *http.Request) { r.Header.Set("Origin", "http://localhost") }), 403},
		"the app's page":     {send(*all.Key, "/mcp", func(r *http.Request) { r.Header.Set("Origin", api.AppOrigin) }), 403},
		"a borrowed name":    {send(*all.Key, "/mcp", func(r *http.Request) { r.Host = "evil.example" }), 403},
		"the engine's API":   {send(*all.Key, "/v1/world", same), 404},
	} {
		if x[0] != x[1] {
			t.Error(what, x)
		}
	}
	// Its key opens nothing else.
	b, _ := os.ReadFile(filepath.Join(dir, "engine.json"))
	var e endpoint
	_ = json.Unmarshal(b, &e)
	r, _ := http.NewRequest("GET", e.URL+"/v1/world", nil)
	r.Header.Set("Authorization", "Bearer "+*all.Key)
	if res, err := http.DefaultClient.Do(r); err != nil || res.StatusCode != 401 {
		t.Error(res, err)
	}
	// The same address and key after a start. Nothing on disk holds the key.
	stop()
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, _ error) error {
		if d != nil && !d.IsDir() {
			if b, _ := os.ReadFile(p); strings.Contains(string(b), *all.Key) {
				t.Error("the key is kept in", p)
			}
		}
		return nil
	})
	stop = run()
	if _, err := see(all, *all.Key); err != nil {
		t.Error(err)
	}
	var fresh api.Agent
	if err := person.call("human", "POST", "/v1/agents/"+all.ID+"/key", nil, &fresh); err != nil {
		t.Fatal(err)
	}
	if send(*all.Key, "/mcp", same) != 401 || send(*fresh.Key, "/mcp", same) == 401 {
		t.Error("the new key does not replace the old one")
	}
	if err := person.call("human", "DELETE", "/v1/agents/"+all.ID, nil, new([]api.Agent)); err != nil {
		t.Fatal(err)
	}
	if send(*fresh.Key, "/mcp", same) != 401 || send(*one.Key, "/mcp", same) == 401 {
		t.Error("taking one access back is wrong")
	}
}
