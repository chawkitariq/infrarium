package main

import (
	"bufio"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/chawkitariq/infrarium/engine/internal/api"
)

// The real program, driven by a neutral MCP client, as any AI program would.
func TestAnAgentOverMCP(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "infrarium")
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	dir := filepath.Join(t.TempDir(), "data folder")
	run := func() func() {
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
	if err != nil || len(list.Tools) != 13 {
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
	must("item_suggest", map[string]any{"sort": "place", "kind": "site", "name": "Paris office"}, "confirms it")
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
