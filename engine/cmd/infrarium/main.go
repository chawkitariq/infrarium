// Command infrarium is the engine and its command line.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"os/user"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"text/tabwriter"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/agent"
	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
	"github.com/chawkitariq/infrarium/engine/internal/store"
)

const usage = `Usage: infrarium [--data-dir DIR] <command> [--json]

  engine [--stay-with-parent]   Run the engine
  status                        Show the engine and the tools it found
  discover                      List names of your connections and SSH hosts
  accounts                      List what can be read of AWS and Cloudflare, and the accesses on this computer
  read-account PROVIDER ACCESS [PLACE]  Read the account it opens, without changing anything there (human only)
  forget-key PROJECT ACCESS     Stop reading an account with one of its accesses (human only)
  write-code ACCOUNT            Write the code of what the account holds, and prove that it changes nothing
  keep-code ACCOUNT FOLDER      Put that code in a new or empty folder (human only)
  detect FOLDER                 Look for projects in a folder
  import FOLDER [ENVIRONMENT]   Import a project, read only
  world [PLACE]                 Show the whole infrastructure, or one part of it
  add place|thing KIND NAME [PLACE]    Declare something by hand
  server ALIAS [PLACE]          Declare a server of your SSH configuration, without connecting
  ask ITEM                      Connect to it by SSH and read what it is (human only)
  link FROM TO [NAME]           Declare a connection between two places or things
  confirm ITEM                  Accept a suggestion (human only)
  forget ITEM|PROJECT           Forget it. Nothing real is touched
  move ITEM|PROJECT [PLACE]     Put it in a place, or at the top
  undo CHANGE                   Undo a change, by its number in: infrarium activity. What a person did in the app is undone there
  projects                      List imported projects
  scene PROJECT                 Show what a project contains
  refresh PROJECT               Read the files, or the account, again
  trust PROJECT [CONNECTION...]  Allow the project's own code to run (human only)
  compare PROJECT               Compare the code with what exists; applies nothing
  agents                        List the agents and how to connect them
  connect NAME [PLACE...]       Give an agent its own access, limited to places if you name some (human only)
  disconnect AGENT              Take its access back (human only)
  costs [PLACE]                 Show what things cost each month, and how that is known
  price THING AMOUNT CURRENCY   Say what a thing costs each month, or: price THING none (human only)
  checks [PLACE]                Look for known mistakes in how things are laid out
  changes                       List the changes that wait for a decision
  change ID                     Show what a change would do. To propose one: call change_propose
  refuse CHANGE                 Refuse a proposal (human only)
  activity [ID]                 Show who did what and when, or only what was done to one element
  requests                      Show what agents asked you
  answer REQUEST TEXT           Answer an agent (human only)
  tools                         List what an agent can do
  call TOOL [ARGUMENTS]         Use one of these tools, with its arguments in JSON
  mcp [AGENT]                   Offer these tools to an AI program that cannot use HTTP, over MCP
  new-key AGENT                 Make a new key for an agent that connects over HTTP (human only)
  ai [FAMILY]                   Show the one AI that works here, or choose it (human only)
  connect-ai NAME FORMAT ADDRESS MODEL [KEY_VARIABLE|none] [TOKENS]
                                Make an agent from an AI address and your own key (human only). FORMAT is
                                messages, responses or chat. TOKENS is a monthly limit, if you want one
  ask-ai AGENT QUESTION         Ask it something
  models AGENT|FORMAT ADDRESS   List the models that an agent, or an address, can use
  save-key AGENT                Give its key again. It stays in the system's store
  forget-key AGENT              Remove its key from the system's store
  agent AGENT                   Talk to it in JSON lines, as the app does
  version

An agent puts --agent AGENT before the command, to act with its own access.`

func main() {
	opentofu.RunChild()
	if err := run(os.Args[1:]); err != nil {
		var p agent.Problem
		if slices.Contains(os.Args, "--json") && errors.As(err, &p) { // the code lets a program say it in its own way
			b, _ := json.Marshal(api.Problem{Code: p.Code, Message: p.Message})
			fmt.Fprintln(os.Stderr, string(b))
			os.Exit(1)
		}
		fmt.Fprintln(os.Stderr, "infrarium:", err)
		os.Exit(1)
	}
}

func defaultDataDir() string {
	if d := os.Getenv("INFRARIUM_DATA_DIR"); d != "" {
		return d
	}
	d, err := os.UserConfigDir()
	if err != nil {
		return ".infrarium"
	}
	return filepath.Join(d, "infrarium", "engine")
}

func run(args []string) error {
	top := flag.NewFlagSet("infrarium", flag.ContinueOnError)
	top.Usage = func() { fmt.Fprintln(os.Stderr, usage) }
	data := top.String("data-dir", defaultDataDir(), "")
	as := top.String("agent", "", "")
	if err := top.Parse(args); err != nil {
		return nil
	}
	args = top.Args()
	if len(args) == 0 {
		fmt.Println(usage)
		return nil
	}
	cmd, rest := args[0], []string{}
	asJSON := false
	for _, a := range args[1:] {
		if a == "--json" {
			asJSON = true
		} else {
			rest = append(rest, a)
		}
	}
	switch cmd {
	case "engine":
		return engine(*data, len(rest) > 0 && rest[0] == "--stay-with-parent")
	case "version":
		fmt.Println(api.Version)
		return nil
	case "help":
		fmt.Println(usage)
		return nil
	}
	return client{dir: *data, json: asJSON, agent: *as}.run(cmd, rest)
}

type endpoint struct {
	URL string `json:"url"`
	PID int    `json:"pid"`
}

func private(path string, data []byte) error {
	tmp := path + ".new"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func engine(dir string, stay bool) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	var old endpoint
	if b, err := os.ReadFile(filepath.Join(dir, "engine.json")); err == nil && json.Unmarshal(b, &old) == nil {
		c := http.Client{Timeout: 2 * time.Second}
		if r, err := c.Get(old.URL + "/v1/status"); err == nil {
			r.Body.Close()
			if r.StatusCode == http.StatusUnauthorized && r.Header.Get("Infrarium") != "" {
				return errors.New("an engine is already running")
			}
		}
	}
	st, aside, err := store.Open(dir)
	if err != nil {
		return err
	}
	if aside != "" {
		fmt.Fprintln(os.Stderr, "Data of another version was set aside, and Infrarium starts empty:", aside)
	}
	defer st.Close()
	name := "Owner"
	if u, err := user.Current(); err == nil && u.Username != "" {
		name = u.Username
	}
	owner, err := st.Owner(name)
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	work := filepath.Join(dir, "work")
	// A crash can leave a private copy behind, and it may hold secrets.
	left, _ := filepath.Glob(filepath.Join(work, "compare-*"))
	drafts, _ := filepath.Glob(filepath.Join(work, "write-*"))
	left = append(left, drafts...)
	for _, p := range left {
		if err := os.RemoveAll(p); err != nil {
			return err
		}
	}
	s := api.NewServer(st, work)
	s.AgentKeys = filepath.Join(dir, "agents")
	self, err := os.Executable()
	if err != nil {
		return err
	}
	s.Command = []string{self}
	if full, err := filepath.Abs(dir); err != nil {
		return err
	} else if full != defaultDataDir() {
		s.Command = append(s.Command, "--data-dir", full)
	}
	s.Command = append(s.Command, "mcp")
	doors, address, err := openMCP(st)
	if err != nil {
		return err
	}
	s.MCPAddress = address
	if err := s.IssueAgents(owner.Role); err != nil {
		return err
	}
	// New tokens at every start.
	for _, actor := range []string{"human", "agent"} {
		t := s.Issue(policy.Caller{Person: owner.ID, Role: owner.Role, Actor: actor})
		if err := private(filepath.Join(dir, actor+".token"), []byte(t)); err != nil {
			return err
		}
	}
	addr := ln.Addr().String()
	b, _ := json.Marshal(endpoint{URL: "http://" + addr, PID: os.Getpid()})
	if err := private(filepath.Join(dir, "engine.json"), b); err != nil {
		return err
	}
	srv := &http.Server{Handler: s.Handler(addr), ReadHeaderTimeout: 10 * time.Second}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	srv.BaseContext = func(net.Listener) context.Context { return ctx }
	if stay { // works the same on the three systems: the pipe closes with the parent
		go func() { _, _ = io.Copy(io.Discard, os.Stdin); stop() }()
	}
	var forMCP *http.Server
	if doors != nil {
		forMCP = &http.Server{Handler: mcpOverHTTP(s, client{dir: dir}, doors.Addr().String()), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
		go func() { _ = forMCP.Serve(doors) }()
		defer forMCP.Close()
	}
	fmt.Println(string(b))
	go func() {
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(c)
	}()
	if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	_ = os.Remove(filepath.Join(dir, "engine.json"))
	return nil
}

// client is the command line. It uses the same API as everything else.
type client struct {
	dir   string
	json  bool
	agent string // which one is acting, when it has its own access
}

func (c client) call(actor, method, path string, body, out any) error {
	return c.reach(context.Background(), actor, method, path, body, out)
}

// key is read at each call, because the engine changes it at every start.
func (c client) key(actor string) ([]byte, error) {
	if actor != "agent" || c.agent == "" {
		return os.ReadFile(filepath.Join(c.dir, actor+".token"))
	}
	if !agentID.MatchString(c.agent) {
		return nil, errors.New("that is not the id of an agent")
	}
	// Never the common access instead: it may see more than this agent.
	k, err := os.ReadFile(filepath.Join(c.dir, "agents", c.agent+".token"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, errors.New("this agent has no access. A person gives one in Infrarium, under Agents")
	}
	return k, err
}

var agentID = regexp.MustCompile(`^agt_[0-9a-f]{16}$`)

func (c client) reach(ctx context.Context, actor, method, path string, body, out any) error {
	b, err := os.ReadFile(filepath.Join(c.dir, "engine.json"))
	if err != nil {
		return errors.New("the engine is not running. Open the app, or run: infrarium engine")
	}
	var e endpoint
	if err := json.Unmarshal(b, &e); err != nil {
		return err
	}
	token, err := c.key(actor)
	if err != nil {
		return err
	}
	var in io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		in = bytes.NewReader(b)
	}
	r, err := http.NewRequestWithContext(ctx, method, e.URL+path, in)
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer "+string(token))
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		return errors.New("the engine does not answer. Open the app, or run: infrarium engine")
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		var p api.Problem
		if json.Unmarshal(raw, &p) == nil && p.Message != "" {
			return agent.Problem{Code: p.Code, Message: p.Message}
		}
		return fmt.Errorf("the engine answered %s", res.Status)
	}
	if c.json {
		_, err := os.Stdout.Write(raw)
		return err
	}
	return json.Unmarshal(raw, out)
}

func (c client) run(cmd string, a []string) error {
	need := func(n int, what string) error {
		if len(a) < n {
			return fmt.Errorf("%s needs %s", cmd, what)
		}
		return nil
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
	defer w.Flush()
	ask := func(method, path string, body, out any) error { return c.call("agent", method, path, body, out) }
	showScene := func(method, path string, body any) error {
		var s api.Scene
		if err := ask(method, path, body, &s); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "%s / %s\t%d resources\n\n", s.Project.Name, s.Project.Environment, s.Resources)
		for _, t := range s.Things {
			if t.Prominence != "detail" {
				fmt.Fprintf(w, "%s\t%s\t%s\t%s\n", t.Name, t.Label, t.Lifecycle, t.Address)
			}
		}
		for _, n := range s.Notes {
			fmt.Fprintln(w, "Note:", n)
		}
		return nil
	}
	switch cmd {
	case "status":
		var s api.Status
		if err := ask("GET", "/v1/status", nil, &s); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "Engine\t%s\n", s.Version)
		for _, t := range s.Tools {
			v := "not found"
			if t.Version != nil {
				v = *t.Version
			}
			fmt.Fprintf(w, "%s\t%s\n", t.Name, v)
		}
		if !s.Protected {
			fmt.Fprintln(w, "Mode\tsimple: rules are advisory")
		}
		return nil
	case "discover":
		var d api.Discovery
		if err := ask("GET", "/v1/discover", nil, &d); err != nil || c.json {
			return err
		}
		for _, x := range d.Connections {
			fmt.Fprintf(w, "%s\t%s:%s\n", "Connection", x.Provider, x.Name)
		}
		for _, h := range d.SSHHosts {
			fmt.Fprintf(w, "SSH host\t%s\n", h)
		}
		return nil
	case "accounts":
		var list []api.AccountAccess
		if err := ask("GET", "/v1/accounts", nil, &list); err != nil || c.json {
			return err
		}
		for _, x := range list {
			said := strings.Join(x.Names, ", ")
			if !x.Installed {
				said = "the program " + x.Command + " was not found"
			}
			fmt.Fprintf(w, "%s\t%s\n", x.Provider, said)
		}
		return nil
	case "read-account":
		if err := need(2, "a provider and an access, as shown by: infrarium accounts"); err != nil {
			return err
		}
		if err := human("Infrarium will read this account with your access.", "read-account"); err != nil {
			return err
		}
		body := api.ConnectRequest{Provider: a[0], Name: a[1]}
		if len(a) > 2 {
			body.Place = &a[2]
		}
		var list []api.Project
		if err := c.call("human", "POST", "/v1/accounts", body, &list); err != nil || c.json {
			return err
		}
		for _, p := range list {
			fmt.Fprintf(w, "%s\t%s / %s\n", p.ID, p.Name, p.Environment)
		}
		return nil
	case "write-code":
		if err := need(1, "an account"); err != nil {
			return err
		}
		var d api.CodeDraft
		if err := c.call("agent", "POST", "/v1/projects/"+a[0]+"/code", nil, &d); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "%d in the code. Nothing real would be created, changed or destroyed.\n", len(d.Things))
		for _, l := range d.Left {
			fmt.Fprintf(w, "left out\t%s\t%s\n", l.Name, l.Why)
		}
		return nil
	case "keep-code":
		if err := need(2, "an account and a folder"); err != nil {
			return err
		}
		if err := human("The code will be put in this folder.", "keep-code"); err != nil {
			return err
		}
		dir, err := filepath.Abs(a[1])
		if err != nil {
			return err
		}
		var kept struct{ History bool }
		if err := c.call("human", "POST", "/v1/projects/"+a[0]+"/keep-code", map[string]string{"folder": dir}, &kept); err != nil {
			return err
		}
		if !kept.History {
			fmt.Fprintln(w, "Git has not recorded this code: do it yourself if you want its history.")
		}
		return nil
	case "forget-key":
		if err := need(2, "an account and an access"); err != nil {
			return err
		}
		if err := human("Infrarium will stop using this access.", "forget-key"); err != nil {
			return err
		}
		var p api.Project
		return c.call("human", "POST", "/v1/projects/"+a[0]+"/forget-key", map[string]string{"name": a[1]}, &p)
	case "detect", "import":
		if err := need(1, "a folder"); err != nil {
			return err
		}
		path, err := filepath.Abs(a[0])
		if err != nil {
			return err
		}
		var d api.Detection
		quiet := c
		quiet.json = c.json && cmd == "detect"
		if err := quiet.call("agent", "POST", "/v1/detect", api.DetectRequest{Path: path}, &d); err != nil || quiet.json {
			return err
		}
		if cmd == "detect" {
			fmt.Fprintf(w, "Tool\t%s\n", d.Tool)
			for _, e := range d.Environments {
				fmt.Fprintf(w, "%s\t%s\t%d resources\n", e.Name, e.Directory, e.Resources)
			}
			return nil
		}
		var pick *api.Environment
		for i, e := range d.Environments {
			if (len(a) > 1 && e.Name == a[1]) || (len(a) == 1 && len(d.Environments) == 1) {
				pick = &d.Environments[i]
			}
		}
		if pick == nil {
			var names []string
			for _, e := range d.Environments {
				names = append(names, e.Name)
			}
			if len(names) == 0 {
				return errors.New("no OpenTofu or Terraform project was found there")
			}
			return fmt.Errorf("choose an environment: %s", strings.Join(names, ", "))
		}
		var p api.Project
		if err := ask("POST", "/v1/projects", api.ImportRequest{Path: d.Path, Directory: pick.Directory, VarFile: pick.VarFile}, &p); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "Imported\t%s / %s\t%s\n", p.Name, p.Environment, p.ID)
		return nil
	case "projects":
		var ps []api.Project
		if err := ask("GET", "/v1/projects", nil, &ps); err != nil || c.json {
			return err
		}
		for _, p := range ps {
			fmt.Fprintf(w, "%s\t%s / %s\t%s\n", p.ID, p.Name, p.Environment, p.Path)
		}
		return nil
	}
	if done, err := c.agents(cmd, a, w); done {
		return err
	}
	if done, err := c.ai(cmd, a, w); done {
		return err
	}
	if done, err := c.tree(cmd, a, w); done {
		return err
	}
	if err := need(1, "a project id"); err != nil {
		return err
	}
	base := "/v1/projects/" + a[0]
	switch cmd {
	case "scene":
		return showScene("GET", base+"/scene", nil)
	case "refresh":
		return showScene("POST", base+"/refresh", nil)
	case "compare":
		return showScene("POST", base+"/compare", nil)
	case "trust":
		if err := human("The project's own code will run on this computer.", "trust"); err != nil {
			return err
		}
		body := api.TrustRequest{}
		var with []api.Connection
		for _, x := range a[1:] {
			provider, name, ok := strings.Cut(x, ":")
			if !ok {
				return errors.New("name a connection as shown by: infrarium discover")
			}
			with = append(with, api.Connection{Provider: provider, Name: name})
		}
		body.Connections = &with
		var p api.Project
		if err := c.call("human", "POST", base+"/trust", body, &p); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "Trusted\t%s / %s\n", p.Name, p.Environment)
		return nil
	}
	return fmt.Errorf("unknown command %q\n%s", cmd, usage)
}
