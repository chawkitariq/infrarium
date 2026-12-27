package main

import (
	"bufio"
	"encoding/json"
	"io/fs"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/agent"
	"github.com/chawkitariq/infrarium/engine/internal/agent/fakeai"
	"github.com/chawkitariq/infrarium/engine/internal/api"
)

// The real engine and the real agent process, with a stand-in for the AI. The
// key must never be found in what Infrarium keeps, says or sends as text.
func TestABuiltInAgentKeepsItsKeyToItself(t *testing.T) {
	const key = "sk-seeded-never-seen"
	bin := filepath.Join(t.TempDir(), "infrarium")
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	dir := t.TempDir()
	e := exec.Command(bin, "--data-dir", dir, "engine", "--stay-with-parent")
	hold, _ := e.StdinPipe()
	out, _ := e.StdoutPipe()
	var log strings.Builder
	e.Stderr = &log
	if err := e.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { hold.Close(); _ = e.Wait() }()
	if line, err := bufio.NewReader(out).ReadString('\n'); err != nil {
		t.Fatal(line, err)
	}
	fake := &fakeai.Fake{Key: key, Answer: "Nothing yet."}
	web := httptest.NewServer(fake)
	defer web.Close()
	person := client{dir: dir}
	var a api.Agent
	if err := person.call("human", "POST", "/v1/agents", api.NewAgent{Name: "Helper", Ai: &api.AI{Format: "chat", Address: web.URL + "/", Model: "small-1", Key: "env:TEST_AI_KEY", MonthlyTokens: new(int64(1000))}}, &a); err != nil {
		t.Fatal(err)
	}
	c := exec.Command(bin, "--data-dir", dir, "agent", a.ID)
	c.Env = append(os.Environ(), "TEST_AI_KEY="+key)
	in, _ := c.StdinPipe()
	from, _ := c.StdoutPipe()
	c.Stderr = &log
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	said, lines := "", bufio.NewScanner(from)
	ask := func(q string) (last agent.Event) {
		b, _ := json.Marshal(map[string]string{"text": q, "where": "everything"})
		_, _ = in.Write(append(b, '\n'))
		for lines.Scan() {
			said += lines.Text()
			var e agent.Event
			if err := json.Unmarshal(lines.Bytes(), &e); err != nil {
				t.Fatal(err)
			}
			if e.Type == "done" {
				return last
			}
			last = e
		}
		t.Fatal("it ended early", log.String())
		return
	}
	if got := ask("What is here?"); got.Text != "Nothing yet." || got.Tokens != 200 || got.Limit != 1000 {
		t.Errorf("%+v", got)
	}
	for range 4 {
		ask("Again?")
	}
	if got := ask("Once more?"); got.Code != "limit_reached" || len(fake.Bodies) != 10 {
		t.Errorf("%+v %d", got, len(fake.Bodies))
	}
	in.Close()
	if err := c.Wait(); err != nil {
		t.Error(err)
	}
	found := said + log.String() + strings.Join(fake.Bodies, "")
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, _ error) error {
		if d != nil && !d.IsDir() {
			b, _ := os.ReadFile(p)
			found += string(b)
		}
		return nil
	})
	if strings.Contains(found, key) || !strings.Contains(found, "env:TEST_AI_KEY") {
		t.Error("the key was found where it must never be")
	}
	if len(fake.Strange) > 0 {
		t.Error(fake.Strange)
	}
}
