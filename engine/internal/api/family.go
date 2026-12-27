package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"slices"

	"github.com/chawkitariq/infrarium/engine/internal/store"
)

// other is any AI that is not in the list, given by its address.
const other = "other"

func family(id, name string, format AIFamilyFormat, address string, programs ...AIProgram) AIFamily {
	f := AIFamily{ID: id, Name: name, Programs: append([]AIProgram{}, programs...)}
	if address != "" {
		f.Format, f.Address = &format, &address
	}
	return f
}

// Families are the AIs whose own documentation gives an address or a command,
// in alphabetical order. None comes first for any other reason.
var Families = []AIFamily{
	family("claude", "Claude (Anthropic)", "messages", "https://api.anthropic.com", AIProgram{"claude-code", "Claude Code"}),
	family("gpt", "Codex and GPT (OpenAI)", "responses", "https://api.openai.com/v1", AIProgram{"codex", "Codex"}),
	family("deepseek", "DeepSeek", "chat", "https://api.deepseek.com"),
	family("gemini", "Gemini (Google)", "chat", "https://generativelanguage.googleapis.com/v1beta/openai", AIProgram{"antigravity", "Antigravity CLI"}, AIProgram{"gemini", "Gemini CLI"}),
	family(other, "Other", "", ""),
}

// familyOf returns "" for a program that is not known: only the person knows its AI.
func familyOf(a store.Agent) string {
	for _, f := range Families {
		if a.AI != nil && f.Address != nil && *f.Address == a.AI.Address {
			return f.ID
		}
		if a.AI == nil && slices.ContainsFunc(f.Programs, func(p AIProgram) bool { return p.ID == a.Program }) {
			return f.ID
		}
	}
	if a.AI != nil {
		return other
	}
	return ""
}

// chosen is the one family in use. Before anyone chose, agents that all belong
// to one family have chosen it.
func (s *Server) chosen(agents []store.Agent) (string, error) {
	f, err := s.Store.Setting("family")
	if f != "" || err != nil {
		return f, err
	}
	for _, a := range agents {
		g := familyOf(a)
		if g == "" || g == f {
			continue
		}
		if f != "" {
			return "", nil // several, from before there was one choice: the person decides
		}
		f = g
	}
	return f, nil
}

// fits refuses an agent of another family than the chosen one, and returns the
// family that this agent chooses.
func (s *Server) fits(a store.Agent, known []store.Agent) (string, error) {
	f, err := s.chosen(known)
	if err != nil {
		return "", err
	}
	mine := familyOf(a)
	if f == "" && mine != "" && slices.ContainsFunc(known, func(x store.Agent) bool { return familyOf(x) != "" }) {
		return "", problem{409, "choose_ai", "Agents of several AIs have an access. Choose one AI for Infrarium first."}
	}
	if f != "" && mine != "" && mine != f {
		return "", problem{409, "other_ai", "Infrarium works with one AI at a time, and another one is chosen. Change it first."}
	}
	if mine == other && slices.ContainsFunc(known, func(x store.Agent) bool { return x.AI != nil && x.AI.Address != a.AI.Address }) {
		return "", problem{409, "other_ai", "Infrarium works with one AI at a time, and another address is in use. Take its access back first."}
	}
	return mine, nil
}

func (s *Server) choice() (AIChoice, error) {
	out := AIChoice{Families: Families}
	list, err := s.Store.Agents()
	if err != nil {
		return out, err
	}
	f, err := s.chosen(list)
	if f != "" {
		out.Family = &f
	}
	return out, err
}

func (s *Server) GetAI(context.Context, GetAIRequestObject) (GetAIResponseObject, error) {
	out, err := s.choice()
	return GetAI200JSONResponse(out), err
}

func (s *Server) ChooseAI(ctx context.Context, r ChooseAIRequestObject) (ChooseAIResponseObject, error) {
	i := slices.IndexFunc(Families, func(f AIFamily) bool { return f.ID == r.Body.Family })
	if i < 0 {
		return nil, problem{400, "invalid", "That AI is not in the list."}
	}
	s.items.Lock()
	defer s.items.Unlock()
	list, err := s.Store.Agents()
	if err != nil {
		return nil, err
	}
	was, err := s.chosen(list)
	if err != nil {
		return nil, err
	}
	for _, a := range list {
		// What an unknown program uses was told by the person, for the family chosen then.
		if f := familyOf(a); f != Families[i].ID && (f != "" || was != "" && was != Families[i].ID) {
			return nil, problem{409, "other_agents", "Agents that use another AI still have an access. Take it back first."}
		}
	}
	if err := s.Store.Set("family", Families[i].ID); err != nil {
		return nil, err
	}
	out, err := s.choice()
	if err != nil {
		return nil, err
	}
	return ChooseAI200JSONResponse(out), s.record(ctx, "ai.chosen", "", Families[i].Name)
}

// newKey makes a key that lasts until a person replaces it, because the
// agent's program keeps it. Only its hash stays here.
func newKey() (key, hash string) {
	key = "infrarium_" + rand.Text()
	return key, hashOf(key)
}

func hashOf(key string) string {
	h := sha256.Sum256([]byte(key))
	return hex.EncodeToString(h[:])
}

// AgentWithKey finds who connects over HTTP. These keys open nothing else than
// the MCP address.
func (s *Server) AgentWithKey(key string) (string, bool) {
	list, err := s.Store.Agents()
	if err != nil || key == "" {
		return "", false
	}
	h := hashOf(key)
	for _, a := range list {
		if a.KeyHash != "" && subtle.ConstantTimeCompare([]byte(a.KeyHash), []byte(h)) == 1 {
			return a.ID, true
		}
	}
	return "", false
}

func (s *Server) RenewKey(ctx context.Context, r RenewKeyRequestObject) (RenewKeyResponseObject, error) {
	s.items.Lock()
	defer s.items.Unlock()
	a, err := s.known(r.AgentID)
	if err != nil {
		return nil, err
	}
	if a.AI != nil {
		return nil, problem{400, "invalid", "This agent runs inside Infrarium and needs no key for it."}
	}
	var key string
	key, a.KeyHash = newKey()
	if err := s.Store.ChangeAgent(a); err != nil {
		return nil, err
	}
	out := s.agent(a)
	out.Key = &key
	return RenewKey200JSONResponse(out), s.record(ctx, "agent.key_renewed", a.ID, a.Name)
}
