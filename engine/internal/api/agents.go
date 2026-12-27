package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

const (
	maxAgents  = 50
	maxWaiting = 20 // unanswered questions of one agent
)

func newID(prefix string) string {
	id := make([]byte, 8)
	_, _ = rand.Read(id)
	return prefix + hex.EncodeToString(id)
}

// noteCall keeps when an agent last called, at most every ten seconds.
func (s *Server) noteCall(c policy.Caller) {
	if c.Agent == "" {
		return
	}
	s.access.Lock()
	last := s.seen[c.Agent]
	due := time.Since(last) > 10*time.Second
	if due {
		s.seen[c.Agent] = time.Now()
	}
	s.access.Unlock()
	if due && s.Store.SeenAgent(c.Agent) == nil && last.IsZero() {
		_ = s.Store.Record(store.Event{Type: "agent.connected", Actor: c.Actor, Person: c.Person, Agent: c.Agent, Target: c.Agent, Name: text(s.name(c.Agent))})
	}
}

// stillAllowed ends what an agent left open when its access is taken back or limited.
func (s *Server) stillAllowed(c policy.Caller, operation string) bool {
	if c.Agent == "" {
		return true
	}
	s.access.RLock()
	defer s.access.RUnlock()
	for _, x := range s.callers {
		if x.Agent == c.Agent {
			return policy.Allow(x, operation) == ""
		}
	}
	return false
}

func (s *Server) keyFile(id string) string { return filepath.Join(s.AgentKeys, id+".token") }

// IssueAgents gives every agent a new key, as at each start, and clears the others.
func (s *Server) IssueAgents(role string) error {
	if err := os.RemoveAll(s.AgentKeys); err != nil {
		return err
	}
	agents, err := s.Store.Agents()
	if err != nil {
		return err
	}
	for _, a := range agents {
		if err := s.issueAgent(a, role); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) issueAgent(a store.Agent, role string) error {
	if err := os.MkdirAll(s.AgentKeys, 0o700); err != nil {
		return err
	}
	t := s.Issue(policy.Caller{Person: a.AddedBy, Role: role, Actor: "agent", Agent: a.ID, Places: a.Places})
	return os.WriteFile(s.keyFile(a.ID), []byte(t), 0o600)
}

func (s *Server) agent(a store.Agent) Agent {
	out := Agent{ID: a.ID, Name: a.Name, Program: a.Program, Places: append([]string{}, a.Places...), AddedAt: a.AddedAt, Args: []string{}}
	if len(s.Command) > 0 {
		out.Command, out.Args = s.Command[0], append(append(out.Args, s.Command[1:]...), a.ID)
	}
	if f := familyOf(a); f != "" {
		out.Family = &f
	}
	if a.AI == nil && s.MCPAddress != "" {
		out.URL = &s.MCPAddress
	}
	if !a.SeenAt.IsZero() {
		out.SeenAt = &a.SeenAt
	}
	if a.AI != nil {
		out.Command, out.Args = "", []string{} // it runs inside Infrarium
		out.Ai = &AI{Format: AIFormat(a.AI.Format), Address: a.AI.Address, Model: a.AI.Model, Key: a.AI.Key}
		if a.AI.MonthlyTokens > 0 {
			out.Ai.MonthlyTokens = &a.AI.MonthlyTokens
		}
		out.Usage = &Usage{Month: month()}
		if a.Month == out.Usage.Month {
			out.Usage.Tokens = a.Used
		}
	}
	return out
}

func month() string { return time.Now().UTC().Format("2006-01") }

var (
	keyVariable = regexp.MustCompile(`^env:[A-Za-z_][A-Za-z0-9_]{0,99}$`)
	modelName   = regexp.MustCompile(`^[\w./:@+-]{1,200}$`)
)

// CheckAddress refuses an address that could send a key in clear over a network.
func CheckAddress(address string) (string, error) {
	address = strings.TrimRight(strings.TrimSpace(address), "/")
	u, err := url.Parse(address)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || len(address) > 300 {
		return "", problem{400, "invalid_address", "Give the base address of the AI, such as https://example.com/v1."}
	}
	ip := net.ParseIP(u.Hostname())
	here := u.Hostname() == "localhost" || ip != nil && ip.IsLoopback()
	if u.Scheme != "https" && (u.Scheme != "http" || !here) {
		return "", problem{400, "clear_address", "The address must start with https, unless the AI runs on this computer."}
	}
	return address, nil
}

func checkAI(x *AI) (*store.AI, error) {
	if x == nil {
		return nil, nil
	}
	address, err := CheckAddress(x.Address)
	if err != nil {
		return nil, err
	}
	a := &store.AI{Format: string(x.Format), Address: address, Model: strings.TrimSpace(x.Model), Key: x.Key}
	if x.MonthlyTokens != nil {
		a.MonthlyTokens = *x.MonthlyTokens
	}
	switch {
	case !slices.Contains([]string{"messages", "responses", "chat"}, a.Format), a.MonthlyTokens < 0:
		return nil, problem{400, "invalid", "These AI settings are not valid."}
	case !modelName.MatchString(a.Model):
		return nil, problem{400, "invalid_model", "Give the name of a model."}
	case a.Key != "system" && a.Key != "none" && !keyVariable.MatchString(a.Key):
		return nil, problem{400, "invalid_key", "Only say where the key is: in the system's store, or in an environment variable. Never the key itself."}
	}
	return a, nil
}

func (s *Server) GetSelf(ctx context.Context, _ GetSelfRequestObject) (GetSelfResponseObject, error) {
	a, err := s.known(who(ctx).Agent)
	if err != nil {
		return nil, err
	}
	return GetSelf200JSONResponse(s.agent(a)), nil
}

// RecordUsage keeps the count. The agent process, which is ours, asks before
// each call to its AI; the provider's own limit remains the real barrier.
func (s *Server) RecordUsage(ctx context.Context, r RecordUsageRequestObject) (RecordUsageResponseObject, error) {
	a, err := s.known(who(ctx).Agent)
	if err != nil {
		return nil, err
	}
	if a.AI == nil || r.Body.Tokens < 0 || r.Body.Tokens > 1e9 {
		return nil, problem{400, "invalid", "Only a built-in agent counts what it uses."}
	}
	m := month()
	used, err := s.Store.Spend(a.ID, m, r.Body.Tokens)
	if err != nil {
		return nil, err
	}
	if r.Body.Tokens == 0 && a.AI.MonthlyTokens > 0 && used >= a.AI.MonthlyTokens {
		if err := s.record(ctx, "agent.limit_reached", a.ID, a.Name); err != nil {
			return nil, err
		}
		return nil, problem{409, "limit_reached", "This agent used all it may use this month."}
	}
	return RecordUsage200JSONResponse(Usage{Month: m, Tokens: used}), nil
}

func (s *Server) agents() ([]Agent, error) {
	list, err := s.Store.Agents()
	out := []Agent{}
	for _, a := range list {
		out = append(out, s.agent(a))
	}
	return out, err
}

func (s *Server) ListAgents(context.Context, ListAgentsRequestObject) (ListAgentsResponseObject, error) {
	out, err := s.agents()
	return ListAgents200JSONResponse(out), err
}

var programWord = regexp.MustCompile(`^[a-z0-9-]{0,30}$`)

func (s *Server) checkPlaces(places *[]string) ([]string, error) {
	if places == nil || len(*places) == 0 {
		return nil, nil
	}
	w, _, _, err := s.everything()
	if err != nil {
		return nil, err
	}
	var out []string
	for _, x := range *places {
		if !holds(w, x) {
			return nil, problem{400, "unknown_place", "That place was not found."}
		}
		if !slices.Contains(out, x) {
			out = append(out, x)
		}
	}
	return out, nil
}

func (s *Server) AddAgent(ctx context.Context, r AddAgentRequestObject) (AddAgentResponseObject, error) {
	a := store.Agent{ID: newID("agt_"), Name: strings.TrimSpace(r.Body.Name), Program: text(r.Body.Program), AddedBy: who(ctx).Person, AddedAt: time.Now().UTC()}
	if err := checkName(a.Name); err != nil {
		return nil, err
	}
	if !programWord.MatchString(a.Program) {
		return nil, problem{400, "invalid", "That program is not valid."}
	}
	var err error
	if a.AI, err = checkAI(r.Body.Ai); err != nil {
		return nil, err
	}
	s.items.Lock() // a place must not move between the check and the limit
	defer s.items.Unlock()
	if a.Places, err = s.checkPlaces(r.Body.Places); err != nil {
		return nil, err
	}
	known, err := s.Store.Agents()
	if err != nil {
		return nil, err
	}
	if len(known) >= maxAgents {
		return nil, problem{409, "too_many_agents", "Too many agents. Remove one first."}
	}
	family, err := s.fits(a, known)
	if err != nil {
		return nil, err
	}
	key := ""
	if a.AI == nil {
		key, a.KeyHash = newKey()
	}
	if err := s.Store.AddAgent(a); err != nil {
		return nil, err
	}
	if family != "" { // the first agent of a family chooses it
		if err := s.Store.Set("family", family); err != nil {
			return nil, err
		}
	}
	if err := s.issueAgent(a, who(ctx).Role); err != nil {
		return nil, err
	}
	out := s.agent(a)
	if key != "" {
		out.Key = &key
	}
	return AddAgent200JSONResponse(out), s.record(ctx, "agent.added", a.ID, a.Name)
}

func (s *Server) known(id string) (store.Agent, error) {
	list, err := s.Store.Agents()
	if err != nil {
		return store.Agent{}, err
	}
	i := slices.IndexFunc(list, func(a store.Agent) bool { return a.ID == id })
	if i < 0 {
		return store.Agent{}, problem{404, "no_agent", "That agent was not found."}
	}
	return list[i], nil
}

func (s *Server) ChangeAgent(ctx context.Context, r ChangeAgentRequestObject) (ChangeAgentResponseObject, error) {
	s.items.Lock()
	defer s.items.Unlock()
	a, err := s.known(r.AgentID)
	if err != nil {
		return nil, err
	}
	if r.Body.Name != nil {
		a.Name = text(r.Body.Name)
		if err := checkName(a.Name); err != nil {
			return nil, err
		}
	}
	if r.Body.Places != nil {
		if a.Places, err = s.checkPlaces(r.Body.Places); err != nil {
			return nil, err
		}
	}
	if a.AI != nil {
		x := s.agent(a).Ai
		if r.Body.Model != nil {
			x.Model = *r.Body.Model
		}
		if r.Body.MonthlyTokens != nil {
			x.MonthlyTokens = r.Body.MonthlyTokens
		}
		if a.AI, err = checkAI(x); err != nil {
			return nil, err
		}
	}
	if err := s.Store.ChangeAgent(a); err != nil {
		return nil, err
	}
	s.limitCallers()
	return ChangeAgent200JSONResponse(s.agent(a)), s.record(ctx, "agent.changed", a.ID, a.Name)
}

// limitCallers makes the running keys follow what was just stored.
func (s *Server) limitCallers() {
	list, err := s.Store.Agents()
	s.access.Lock()
	defer s.access.Unlock()
	for k, c := range s.callers {
		if c.Agent == "" {
			continue
		}
		i := slices.IndexFunc(list, func(a store.Agent) bool { return a.ID == c.Agent })
		if err != nil || i < 0 { // in doubt, no access
			delete(s.callers, k)
			continue
		}
		c.Places = list[i].Places
		s.callers[k] = c
	}
}

func (s *Server) RemoveAgent(ctx context.Context, r RemoveAgentRequestObject) (RemoveAgentResponseObject, error) {
	a, err := s.known(r.AgentID)
	if err != nil {
		return nil, err
	}
	if err := s.Store.RemoveAgent(a.ID); err != nil {
		return nil, err
	}
	s.limitCallers()
	s.now.Lock()
	delete(s.work, a.ID)
	s.now.Unlock()
	_ = os.Remove(s.keyFile(a.ID)) // the key already opens nothing
	if err := s.record(ctx, "agent.removed", a.ID, a.Name); err != nil {
		return nil, err
	}
	out, err := s.agents()
	return RemoveAgent200JSONResponse(out), err
}

// sentence accepts one text from an agent or a person, without control characters.
func sentence(v string, most int) (string, error) {
	v = strings.TrimSpace(v)
	if v == "" || len([]rune(v)) > most || strings.ContainsFunc(v, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' }) {
		return "", problem{400, "invalid_text", "Write a shorter text, without special characters."}
	}
	return v, nil
}

func some(v string) *string {
	if v == "" {
		return nil
	}
	return &v
}

func (s *Server) name(id string) *string {
	if id == "" {
		return nil
	}
	n := s.Store.AgentName(id)
	return &n
}

// checkSeen checks that the caller may name these.
func (s *Server) checkSeen(ctx context.Context, ids []string) error {
	if len(ids) > 50 {
		return problem{400, "too_many_ids", "Name at most 50 places or things."}
	}
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return err
	}
	for _, x := range ids {
		if !slices.ContainsFunc(w.Places, func(p world.Place) bool { return p.ID == x }) && !slices.ContainsFunc(w.Things, func(t world.Thing) bool { return t.ID == x }) {
			return problem{404, "not_found", "One of these places or things was not found."}
		}
	}
	return nil
}

func (s *Server) GetShown(context.Context, GetShownRequestObject) (GetShownResponseObject, error) {
	s.access.RLock()
	defer s.access.RUnlock()
	return GetShown200JSONResponse(s.shown), nil
}

// called is the name of a place or a thing, or "".
func (s *Server) called(x string) string {
	w, _, _, err := s.everything()
	if err != nil {
		return ""
	}
	for _, p := range w.Places {
		if p.ID == x {
			return p.Name
		}
	}
	for _, t := range w.Things {
		if t.ID == x {
			return t.Name
		}
	}
	return ""
}

func (s *Server) Show(ctx context.Context, r ShowRequestObject) (ShowResponseObject, error) {
	if len(r.Body.Ids) == 0 {
		return nil, problem{400, "nothing", "Name at least one place or thing."}
	}
	if err := s.checkSeen(ctx, r.Body.Ids); err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	x := Shown{Ids: r.Body.Ids, At: &now, Agent: s.name(who(ctx).Agent)}
	if n := text(r.Body.Note); n != "" {
		n, err := sentence(n, 400)
		if err != nil {
			return nil, err
		}
		x.Note = &n
	}
	s.access.Lock()
	s.shown = x
	s.access.Unlock()
	return Show200JSONResponse(x), s.record(ctx, "world.shown", x.Ids[0], s.called(x.Ids[0]))
}

func (s *Server) request(r store.Request) Request {
	out := Request{ID: r.ID, Agent: s.name(r.Agent), AgentID: some(r.Agent), Text: r.Text, About: append([]string{}, r.About...), AskedAt: r.AskedAt}
	if !r.AnsweredAt.IsZero() {
		out.Answer, out.AnsweredAt = &r.Answer, &r.AnsweredAt
	}
	return out
}

// requests hides from an agent what others asked. The common access of the
// command line sees all of them, as it sees the whole world.
func (s *Server) requests(ctx context.Context) ([]store.Request, error) {
	list, err := s.Store.Requests()
	c := who(ctx)
	return slices.DeleteFunc(list, func(r store.Request) bool { return c.Agent != "" && r.Agent != c.Agent }), err
}

func (s *Server) ListRequests(ctx context.Context, _ ListRequestsRequestObject) (ListRequestsResponseObject, error) {
	list, err := s.requests(ctx)
	out := ListRequests200JSONResponse{}
	for _, r := range list {
		out = append(out, s.request(r))
	}
	return out, err
}

func (s *Server) AskHuman(ctx context.Context, r AskHumanRequestObject) (AskHumanResponseObject, error) {
	c := who(ctx)
	x := store.Request{ID: newID("req_"), Agent: c.Agent, Person: c.Person, AskedAt: time.Now().UTC()}
	var err error
	if x.Text, err = sentence(r.Body.Text, 2000); err != nil {
		return nil, err
	}
	if r.Body.About != nil {
		if err := s.checkSeen(ctx, *r.Body.About); err != nil {
			return nil, err
		}
		x.About = *r.Body.About
	}
	list, err := s.requests(ctx)
	if err != nil {
		return nil, err
	}
	waiting := 0
	for _, k := range list {
		if k.AnsweredAt.IsZero() {
			waiting++
			if k.Text == x.Text { // asking twice asks once
				return AskHuman200JSONResponse(s.request(k)), nil
			}
		}
	}
	if waiting >= maxWaiting {
		return nil, problem{409, "too_many_questions", "Too many questions already wait for an answer."}
	}
	if err := s.Store.AddRequest(x); err != nil {
		return nil, err
	}
	return AskHuman200JSONResponse(s.request(x)), s.record(ctx, "human.asked", x.ID, "")
}

func (s *Server) AnswerRequest(ctx context.Context, r AnswerRequestRequestObject) (AnswerRequestResponseObject, error) {
	x, err := s.Store.Request(r.RequestID)
	if err != nil {
		return nil, err
	}
	if !x.AnsweredAt.IsZero() {
		return nil, problem{409, "answered", "This was already answered."}
	}
	answer, err := sentence(r.Body.Text, 2000)
	if err != nil {
		return nil, err
	}
	if err := s.Store.AnswerRequest(x.ID, who(ctx).Person, answer); err != nil {
		return nil, err
	}
	if x, err = s.Store.Request(x.ID); err != nil {
		return nil, err
	}
	return AnswerRequest200JSONResponse(s.request(x)), s.record(ctx, "human.answered", x.ID, "")
}

// ExplainAccess follows what the code allows. It measures nothing.
func (s *Server) ExplainAccess(ctx context.Context, r ExplainAccessRequestObject) (ExplainAccessResponseObject, error) {
	w, sources, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	from := world.Internet
	if v := text(r.Params.From); v != "" {
		from = v
	}
	to := strings.TrimSpace(r.Params.To)
	i := slices.IndexFunc(w.Things, func(t world.Thing) bool { return t.ID == to })
	if i < 0 || (from != world.Internet && !slices.ContainsFunc(w.Things, func(t world.Thing) bool { return t.ID == from })) {
		return nil, problem{404, "not_found", "One of these things was not found. Give things, not places."}
	}
	if from == to {
		return nil, problem{400, "same", "Give two different things."}
	}
	target := w.Things[i]
	a := w.Access(from, to)
	out := Access{Result: AccessResult(a.Result), From: from, To: to, Steps: worldLinks(a.Steps), Direct: worldLinks(a.Direct), Notes: []string{}}
	out.Notes = append(out.Notes, a.Why...)
	for _, f := range target.Facts {
		if f.Name == model.AlsoOpenTo {
			out.Notes = append(out.Notes, "It is also open to "+f.Value+".")
		}
	}
	seen := map[string]bool{}
	for _, t := range w.Things {
		seen[t.ID] = true
	}
	limited, kept := len(who(ctx).Places) > 0, false
	for _, x := range sources {
		if x.ID == target.Source {
			for _, n := range x.Graph.Notes { // each begins with the address of what it is about
				if about, _, ok := strings.Cut(n, ": "); limited && !(ok && seen[world.ThingID(x.ID, about)]) {
					kept = true
					continue
				}
				out.Notes = append(out.Notes, n)
			}
			if a.Result == "none_found" && slices.ContainsFunc(x.Graph.Notes, opentofu.Uncertain) {
				out.Result = "unknown"
			}
			if x.Problem != "" {
				out.Notes = append(out.Notes, "The code could not be read the last time. This comes from an older reading.")
			}
		}
	}
	if kept {
		out.Notes = append(out.Notes, "Something else in this code could not be read fully. It is outside what you see.")
	}
	if limited {
		out.Notes = append(out.Notes, "You see only some places. Ways that pass through others are not counted.")
	}
	return ExplainAccess200JSONResponse(out), nil
}

func worldLinks(list []world.Link) []WorldLink {
	out := []WorldLink{}
	for _, l := range list {
		x := WorldLink{From: l.From, To: l.To, Kind: WorldLinkKind(l.Kind), Provenance: Provenance(l.Provenance), Origin: WorldLinkOrigin(l.Origin), Suggested: l.Suggested}
		if l.Label != "" {
			x.Label = &l.Label
		}
		if l.ID != "" {
			x.ID = &l.ID
		}
		out = append(out, x)
	}
	return out
}
