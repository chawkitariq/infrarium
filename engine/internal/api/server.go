package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"runtime/debug"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/chawkitariq/infrarium/engine/adapters/connections"
	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/ssh"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
	"github.com/chawkitariq/infrarium/engine/internal/store"
)

const Version = "0.1.0-dev"

// AppOrigin is the only browser origin allowed to talk to the engine.
const AppOrigin = "app://infrarium"

type Server struct {
	Store   *store.Store
	WorkDir string
	// AgentKeys is the folder that gets one short-lived key for each agent, and
	// Command starts the program that reads it. An MCP client is only told an id.
	AgentKeys string
	Command   []string
	// MCPAddress is where agents connect over HTTP, or "" when its port is not free.
	MCPAddress string

	access  sync.RWMutex // guards the three below
	callers map[[32]byte]policy.Caller
	seen    map[string]time.Time // the last call of each agent that was kept
	shown   Shown

	mu     sync.Mutex
	busy   map[string]bool           // projects being compared
	drafts map[string]opentofu.Draft // code that was written and not kept yet

	items sync.Mutex // one change of the tree at a time
	edits sync.Mutex // one change that can be undone at a time. Taken before items

	now  sync.Mutex // guards the two below
	view View
	work map[string]Work // by agent
}

func NewServer(s *store.Store, workDir string) *Server {
	return &Server{Store: s, WorkDir: workDir, callers: map[[32]byte]policy.Caller{}, seen: map[string]time.Time{}, shown: Shown{Ids: []string{}}, busy: map[string]bool{}, drafts: map[string]opentofu.Draft{}, work: map[string]Work{}}
}

// Issue creates a token for a caller. Only its hash is kept.
func (s *Server) Issue(c policy.Caller) string {
	t := rand.Text()
	s.access.Lock()
	defer s.access.Unlock()
	s.callers[sha256.Sum256([]byte(t))] = c
	return t
}

func (s *Server) caller(token string) (policy.Caller, bool) {
	h := sha256.Sum256([]byte(token))
	s.access.RLock()
	defer s.access.RUnlock()
	for k, c := range s.callers {
		if subtle.ConstantTimeCompare(k[:], h[:]) == 1 {
			return c, true
		}
	}
	return policy.Caller{}, false
}

type callerKey struct{}

func who(ctx context.Context) policy.Caller {
	c, _ := ctx.Value(callerKey{}).(policy.Caller)
	return c
}

type problem struct {
	status        int
	code, message string
}

func (p problem) Error() string { return p.message }

func writeProblem(w http.ResponseWriter, p problem) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(p.status)
	_ = json.NewEncoder(w).Encode(Problem{Code: p.code, Message: p.message})
}

func handleError(w http.ResponseWriter, _ *http.Request, err error) {
	var p problem
	switch {
	case errors.As(err, &p):
	case errors.Is(err, store.ErrNotFound):
		p = problem{404, "not_found", "That project was not found."}
	default:
		p = problem{500, "internal", "Something went wrong in the engine."}
	}
	writeProblem(w, p)
}

func badRequest(w http.ResponseWriter, _ *http.Request, _ error) {
	writeProblem(w, problem{400, "invalid", "The request could not be read."})
}

// Handler answers only requests addressed to addr, which stops web pages that
// point their own domain at this computer.
func (s *Server) Handler(addr string) http.Handler {
	allow := func(next StrictHandlerFunc, operation string) StrictHandlerFunc {
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, req any) (any, error) {
			// Generated names start with a capital; the contract's do not.
			op := strings.ToLower(operation[:1]) + operation[1:]
			if reason := policy.Allow(who(ctx), op); reason != "" {
				c := who(ctx)
				_ = s.Store.Record(store.Event{Type: "refused." + op, Actor: c.Actor, Person: c.Person, Agent: c.Agent})
				return nil, problem{403, "refused", reason}
			}
			return next(ctx, w, r, req)
		}
	}
	strict := NewStrictHandlerWithOptions(s, []StrictMiddlewareFunc{allow},
		StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: handleError})
	mux := http.NewServeMux()
	HandlerWithOptions(strict, StdHTTPServerOptions{BaseRouter: mux, ErrorHandlerFunc: badRequest})
	outer := http.NewServeMux()
	outer.Handle("/", mux)
	outer.HandleFunc("GET /v1/events", s.events)

	_, port, _ := net.SplitHostPort(addr)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if x := recover(); x != nil {
				if x == http.ErrAbortHandler {
					panic(x)
				}
				println("engine error:\n" + string(debug.Stack())) // the stack holds no request data
				handleError(w, r, errors.New("panic"))
			}
		}()
		w.Header().Set("Infrarium", Version)
		if r.Host != "127.0.0.1:"+port && r.Host != "localhost:"+port {
			writeProblem(w, problem{403, "wrong_host", "Unexpected address."})
			return
		}
		if o := r.Header.Get("Origin"); o != "" && o != AppOrigin {
			writeProblem(w, problem{403, "wrong_origin", "Web pages cannot use the engine."})
			return
		}
		token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		c, ok := s.caller(token)
		if !ok {
			writeProblem(w, problem{401, "no_token", "A valid token is required."})
			return
		}
		s.noteCall(c)
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		w.Header().Set("Cache-Control", "no-store")
		outer.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), callerKey{}, c)))
	})
}

// record writes down what the caller did, to what, and its name at that time.
func (s *Server) record(ctx context.Context, typ, target, name string) error {
	return s.Store.Record(s.acted(ctx, typ, target, name))
}

func (s *Server) acted(ctx context.Context, typ, target, name string) store.Event {
	c := who(ctx)
	e := store.Event{Type: typ, Actor: c.Actor, Person: c.Person, Agent: c.Agent, Target: target, Name: name}
	if strings.HasPrefix(target, "prj_") {
		e.ProjectID, _, _ = strings.Cut(target, ":")
	}
	return e
}

func title(p store.Project) string { return p.Name + " / " + p.Environment }

func event(e store.Event) Event {
	m := Event{Seq: e.Seq, Time: e.Time, Type: e.Type, Actor: EventActor(e.Actor), Person: &e.Person}
	for _, f := range []struct {
		to   **string
		from string
	}{{&m.Agent, e.Agent}, {&m.ProjectID, e.ProjectID}, {&m.Target, e.Target}, {&m.TargetName, e.Name}, {&m.PersonName, e.PersonName}, {&m.AgentName, e.AgentName}} {
		if f.from != "" {
			*f.to = &f.from
		}
	}
	if undo := Possible; e.Undoable {
		if e.Undone {
			undo = Done
		}
		m.Undo = &undo
	}
	return m
}

func (s *Server) ListActivity(ctx context.Context, r ListActivityRequestObject) (ListActivityResponseObject, error) {
	limit, before := 50, int64(0)
	if r.Params.Limit != nil {
		limit = min(max(*r.Params.Limit, 1), 200)
	}
	if r.Params.Before != nil {
		before = *r.Params.Before
	}
	var targets []string
	if t := text(r.Params.Target); t != "" {
		targets = append(targets, t)
		if source, _, inside := strings.Cut(t, ":"); inside { // reading its code also is its history
			targets = append(targets, source)
		}
	}
	list, err := s.Store.Activity(ctx, before, limit, targets...)
	if err != nil {
		return nil, err
	}
	out := ListActivity200JSONResponse{}
	for _, e := range list {
		out = append(out, event(e))
	}
	return out, nil
}

func (s *Server) GetStatus(ctx context.Context, _ GetStatusRequestObject) (GetStatusResponseObject, error) {
	ctx2, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	c := who(ctx)
	out := Status{Version: Version, Protected: false, Person: c.Person, Actor: StatusActor(c.Actor), Tools: []Tool{}}
	for _, n := range []string{"tofu", "terraform"} {
		t := Tool{Name: n}
		if v := opentofu.Version(ctx2, n); v != "" {
			t.Found, t.Version = true, &v
		}
		out.Tools = append(out.Tools, t)
	}
	return GetStatus200JSONResponse(out), nil
}

func (s *Server) Discover(context.Context, DiscoverRequestObject) (DiscoverResponseObject, error) {
	out := Discover200JSONResponse{Connections: []Connection{}, SSHHosts: ssh.Hosts()}
	for _, c := range connections.All() {
		out.Connections = append(out.Connections, Connection{Provider: c.Provider, Name: c.Name})
	}
	return out, nil
}

func detect(ctx context.Context, path string) (opentofu.Detection, error) {
	if !filepath.IsAbs(path) {
		return opentofu.Detection{}, problem{400, "invalid_path", "Give the full path of a folder."}
	}
	d, err := opentofu.DetectSafely(ctx, filepath.Clean(path))
	if errors.Is(err, opentofu.ErrTooComplex) {
		return d, problem{422, "too_complex", "That folder is too large or too complex to read safely. Choose the project's own folder."}
	}
	if err != nil {
		return d, problem{400, "unreadable", "That folder cannot be read."}
	}
	return d, nil
}

// near refuses a folder on another computer to agents: opening one can make
// this computer sign in there.
func near(ctx context.Context, path string) error {
	if p := strings.ReplaceAll(path, `\`, "/"); who(ctx).Actor != "human" && strings.HasPrefix(p, "//") {
		return problem{403, "refused", "Only a human can choose a folder on another computer."}
	}
	return nil
}

func (s *Server) Detect(ctx context.Context, r DetectRequestObject) (DetectResponseObject, error) {
	if err := near(ctx, r.Body.Path); err != nil {
		return nil, err
	}
	d, err := detect(ctx, r.Body.Path)
	if err != nil {
		return nil, err
	}
	out := Detection{Path: d.Path, Tool: DetectionTool(d.Tool), Environments: []Environment{}}
	for _, e := range d.Environments {
		x := Environment{Name: e.Name, Directory: e.Directory, Resources: e.Resources}
		if e.VarFile != "" {
			x.VarFile = &e.VarFile
		}
		if e.Problem != "" {
			x.Problem = &e.Problem
		}
		out.Environments = append(out.Environments, x)
	}
	return Detect200JSONResponse(out), nil
}

func project(p store.Project) Project {
	out := Project{ID: p.ID, Name: p.Name, Environment: p.Environment, Path: p.Path, Directory: p.Directory,
		Tool: ProjectTool(p.Tool), Trusted: p.TrustedBy != "", Connections: []Connection{}, ImportedAt: p.ImportedAt}
	if p.VarFile != "" {
		out.VarFile = &p.VarFile
	}
	for _, c := range p.Connections {
		x := Connection{Provider: c.Provider, Name: c.Name}
		if c.Root {
			x.Root = &c.Root
		}
		out.Connections = append(out.Connections, x)
	}
	if p.Place != "" {
		out.Place = &p.Place
	}
	if p.Problem != "" {
		out.Problem = &p.Problem
	}
	return out
}

func (s *Server) ListProjects(context.Context, ListProjectsRequestObject) (ListProjectsResponseObject, error) {
	ps, err := s.Store.Projects()
	if err != nil {
		return nil, err
	}
	out := ListProjects200JSONResponse{}
	for _, p := range ps {
		out = append(out, project(p))
	}
	return out, nil
}

func read(ctx context.Context, p store.Project) (opentofu.StaticResult, model.Graph, error) {
	res, err := opentofu.ReadSafely(ctx, p.Path, filepath.Join(p.Path, filepath.FromSlash(p.Directory)), filepath.FromSlash(p.VarFile))
	if err != nil {
		return res, model.Graph{}, problem{422, "unreadable_code", "The project could not be read: " + err.Error()}
	}
	return res, opentofu.BuildGraph(res.Resources, res.Notes), nil
}

func (s *Server) ImportProject(ctx context.Context, r ImportProjectRequestObject) (ImportProjectResponseObject, error) {
	if err := near(ctx, r.Body.Path); err != nil {
		return nil, err
	}
	d, err := detect(ctx, r.Body.Path)
	if err != nil {
		return nil, err
	}
	vars := ""
	if r.Body.VarFile != nil {
		vars = *r.Body.VarFile
	}
	var env *opentofu.Environment
	for i, e := range d.Environments {
		if e.Directory == r.Body.Directory && e.VarFile == vars {
			env = &d.Environments[i]
		}
	}
	if env == nil {
		return nil, problem{400, "unknown_environment", "That environment was not found in the folder."}
	}
	id := sha256.Sum256([]byte(d.Path + "\x00" + env.Directory + "\x00" + env.VarFile))
	p := store.Project{ID: "prj_" + hex.EncodeToString(id[:8]), Name: filepath.Base(d.Path), Environment: env.Name,
		Path: d.Path, Directory: env.Directory, VarFile: env.VarFile, Tool: d.Tool}
	_, g, err := read(ctx, p)
	if err != nil {
		return nil, err
	}
	s.edits.Lock()
	defer s.edits.Unlock()
	if old, err := s.Store.Project(p.ID); err == nil {
		return ImportProject200JSONResponse(project(old)), nil
	}
	err = s.edited(ctx, "project.imported", p.ID, title(p), store.Edit{Imported: p.ID}, func() error {
		if p, _, err = s.Store.AddProject(p); err != nil {
			return err
		}
		return s.Store.SaveGraph(p.ID, g)
	})
	if err != nil {
		return nil, err
	}
	return ImportProject200JSONResponse(project(p)), nil
}

func (s *Server) scene(id string) (Scene, error) {
	p, err := s.Store.Project(id)
	if err != nil {
		return Scene{}, err
	}
	g, err := s.Store.Graph(id)
	if err != nil {
		return Scene{}, err
	}
	// Same field names on both sides, so JSON is the conversion. A test covers it.
	b, err := json.Marshal(g)
	if err != nil {
		return Scene{}, err
	}
	var out Scene
	if err := json.Unmarshal(b, &out); err != nil {
		return Scene{}, err
	}
	out.Project = project(p)
	return out, nil
}

func (s *Server) GetScene(_ context.Context, r GetSceneRequestObject) (GetSceneResponseObject, error) {
	out, err := s.scene(r.ProjectID)
	return GetScene200JSONResponse(out), err
}

// current reads the code of a project and ends a trust that was given to other code.
func (s *Server) current(ctx context.Context, id string) (store.Project, opentofu.StaticResult, model.Graph, error) {
	p, err := s.Store.Project(id)
	if err == nil {
		err = notAccount(p)
	}
	if err != nil {
		return p, opentofu.StaticResult{}, model.Graph{}, err
	}
	res, g, err := read(ctx, p)
	trouble := ""
	if err != nil {
		trouble = err.Error()
	}
	if trouble != p.Problem { // kept, so that the world can say that what it shows is older
		p.Problem = trouble
		if e := s.Store.SetProblem(p.ID, trouble); e != nil {
			return p, res, g, e
		}
	}
	if err == nil && p.TrustedBy != "" && p.TrustedCode != res.Runs {
		p.TrustedBy = ""
		if err = s.Store.EndTrust(p.ID); err == nil {
			err = s.record(ctx, "project.trust_ended", p.ID, title(p))
		}
	}
	return p, res, g, err
}

func (s *Server) RefreshProject(ctx context.Context, r RefreshProjectRequestObject) (RefreshProjectResponseObject, error) {
	if p, err := s.Store.Project(r.ProjectID); err != nil {
		return nil, err
	} else if p.Tool == accountTool {
		if err := s.refreshAccount(ctx, p); err != nil {
			return nil, err
		}
		out, err := s.scene(p.ID)
		return RefreshProject200JSONResponse(out), err
	}
	p, _, g, err := s.current(ctx, r.ProjectID)
	if err != nil {
		return nil, err
	}
	s.edits.Lock()
	err = s.saveGraph(ctx, p.ID, g)
	s.edits.Unlock()
	if err != nil {
		return nil, err
	}
	if err := s.record(ctx, "project.read", p.ID, title(p)); err != nil {
		return nil, err
	}
	out, err := s.scene(p.ID)
	return RefreshProject200JSONResponse(out), err
}

func (s *Server) TrustProject(ctx context.Context, r TrustProjectRequestObject) (TrustProjectResponseObject, error) {
	p, res, _, err := s.current(ctx, r.ProjectID)
	if err != nil {
		return nil, err
	}
	chosen := []store.Connection{}
	if r.Body != nil && r.Body.Connections != nil {
		for _, c := range *r.Body.Connections {
			if !connections.Exists(connections.Connection{Provider: c.Provider, Name: c.Name}) {
				return nil, problem{400, "unknown_connection", "That connection was not found on this computer."}
			}
			if slices.ContainsFunc(chosen, func(x store.Connection) bool { return x.Provider == c.Provider }) {
				return nil, problem{400, "two_connections", "Choose one connection for each provider."}
			}
			chosen = append(chosen, store.Connection{Provider: c.Provider, Name: c.Name})
		}
	}
	slices.SortFunc(chosen, func(a, b store.Connection) int { return strings.Compare(a.Provider, b.Provider) })
	if p.TrustedBy == "" || !slices.Equal(p.Connections, chosen) {
		if err := s.Store.Trust(p.ID, who(ctx).Person, res.Runs, chosen); err != nil {
			return nil, err
		}
		if err := s.record(ctx, "project.trusted", p.ID, title(p)); err != nil {
			return nil, err
		}
		if p, err = s.Store.Project(p.ID); err != nil {
			return nil, err
		}
	}
	return TrustProject200JSONResponse(project(p)), nil
}

func (s *Server) CompareProject(ctx context.Context, r CompareProjectRequestObject) (CompareProjectResponseObject, error) {
	p, static, _, err := s.current(ctx, r.ProjectID)
	if err != nil {
		return nil, err
	}
	if p.TrustedBy == "" {
		return nil, problem{403, "not_trusted", "Comparing runs the project's own code. A human must trust it first, and again when what it runs changes."}
	}
	s.mu.Lock()
	if s.busy[p.ID] {
		s.mu.Unlock()
		return nil, problem{409, "busy", "This project is already being compared."}
	}
	s.busy[p.ID] = true
	s.mu.Unlock()
	defer func() { s.mu.Lock(); delete(s.busy, p.ID); s.mu.Unlock() }()

	var with []connections.Connection
	for _, c := range p.Connections {
		x := connections.Connection{Provider: c.Provider, Name: c.Name}
		if !connections.Exists(x) { // never fall back on another sign-in
			return nil, problem{422, "connection_gone", "The connection " + c.Name + " is no longer on this computer. Choose another one."}
		}
		with = append(with, x)
	}
	opts := opentofu.CompareOptions{Root: p.Path, Directory: p.Directory, VarFile: p.VarFile, Tool: p.Tool, Variables: connections.Variables(with), WorkDir: s.WorkDir}
	if err := s.record(ctx, "compare.started", p.ID, title(p)); err != nil {
		return nil, err
	}
	run, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()
	merged, notes, err := opentofu.Compare(run, opts, static.Resources)
	if err != nil {
		_ = s.record(context.WithoutCancel(ctx), "compare.failed", p.ID, title(p))
		return nil, problem{422, "compare_failed", err.Error()}
	}
	g := opentofu.BuildGraph(merged, notes)
	now := time.Now().UTC()
	g.ComparedAt = &now
	s.edits.Lock()
	err = s.saveGraph(ctx, p.ID, g)
	s.edits.Unlock()
	if err != nil {
		return nil, err
	}
	if err := s.record(ctx, "compare.finished", p.ID, title(p)); err != nil {
		return nil, err
	}
	out, err := s.scene(p.ID)
	return CompareProject200JSONResponse(out), err
}

// StreamEvents is served by events, since a WebSocket needs the raw request.
func (s *Server) StreamEvents(context.Context, StreamEventsRequestObject) (StreamEventsResponseObject, error) {
	return nil, problem{426, "websocket", "Use a WebSocket."}
}

func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	if reason := policy.Allow(who(r.Context()), "streamEvents"); reason != "" {
		writeProblem(w, problem{403, "refused", reason})
		return
	}
	var after int64
	if q := r.URL.Query().Get("after"); q != "" {
		if json.Unmarshal([]byte(q), &after) != nil {
			badRequest(w, r, nil)
			return
		}
	}
	// The origin was already checked for every request, more strictly than here.
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{AppOrigin}})
	if err != nil {
		return
	}
	defer c.CloseNow()
	ctx := c.CloseRead(r.Context())
	signal, stop := s.Store.Watch()
	defer stop()
	for {
		if !s.stillAllowed(who(ctx), "streamEvents") {
			return
		}
		list, err := s.Store.Events(ctx, after)
		if err != nil {
			return
		}
		for _, e := range list {
			if wsjson.Write(ctx, c, event(e)) != nil {
				return
			}
			after = e.Seq
		}
		if len(list) > 0 {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-signal:
		}
	}
}
