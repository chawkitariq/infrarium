package agent

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/zalando/go-keyring"

	"github.com/chawkitariq/infrarium/engine/internal/agent/fakeai"
	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/tools"
)

const secret = "sk-seeded-0123456789"

// engine is the little of the engine that an agent needs.
type engine struct {
	ai    api.AI
	used  int64
	paths []string
}

func (e *engine) call(_ context.Context, method, path string, body, out any) error {
	e.paths = append(e.paths, method+" "+path)
	var v any = map[string]any{}
	switch path {
	case "/v1/self":
		v = api.Agent{ID: "agt_0123456789abcdef", Ai: &e.ai}
	case "/v1/self/usage":
		n := body.(api.Used).Tokens
		if n == 0 && e.ai.MonthlyTokens != nil && e.used >= *e.ai.MonthlyTokens {
			return Problem{"limit_reached", "enough"}
		}
		e.used += n
		v = api.Usage{Tokens: e.used}
	}
	b, _ := json.Marshal(v)
	return json.Unmarshal(b, out)
}

func setup(t *testing.T, format string, h http.Handler) (*Agent, *engine) {
	pause = time.Millisecond
	s := httptest.NewServer(h)
	t.Cleanup(s.Close)
	e := &engine{ai: api.AI{Format: api.AIFormat(format), Address: s.URL, Model: "small-1", Key: "system"}}
	return &Agent{Call: e.call, Key: func(_, address, _ string) (string, error) { return secret, nil }}, e
}

func ask(a *Agent, q string) (out []Event) {
	a.Ask(context.Background(), q, "", func(e Event) { out = append(out, e) })
	return out
}

func types(es []Event) string {
	var out []string
	for _, e := range es {
		out = append(out, strings.TrimSuffix(e.Type+":"+e.Code, ":"))
	}
	return strings.Join(out, " ")
}

func TestTheSameConversationInEachFormat(t *testing.T) {
	for _, format := range []string{"messages", "responses", "chat"} {
		t.Run(format, func(t *testing.T) {
			f := &fakeai.Fake{Key: secret, Answer: "Two servers."}
			a, e := setup(t, format, f)
			got := ask(a, "What is here?")
			if types(got) != "tool answer done" || got[1].Text != "Two servers." || got[1].Tokens != 200 || got[1].Limit != 0 || got[1].Model != "small-1-exact" {
				t.Fatalf("%+v", got)
			}
			if got := ask(a, "And then?"); types(got) != "tool answer done" {
				t.Fatalf("%+v", got)
			}
			if e.used != 400 || len(f.Bodies) != 4 || len(f.Strange) > 0 {
				t.Error(e.used, len(f.Bodies), f.Strange)
			}
			// It remembers, and never offers what reads folders.
			last := f.Bodies[3]
			for _, want := range []string{"What is here?", "Two servers.", "And then?", "world_overview"} {
				if !strings.Contains(last, want) {
					t.Errorf("%q is missing", want)
				}
			}
			for _, no := range []string{"project_import", secret, `"null"`} {
				if strings.Contains(last, no) {
					t.Errorf("%q was sent", no)
				}
			}
			models, err := AI{Format: format, Address: e.ai.Address, Key: secret}.Models(t.Context())
			if err != nil || !slices.Equal(models, []string{"big-1", "small-1"}) {
				t.Error(models, err)
			}
		})
	}
}

func TestItStopsAtItsMonthlyLimit(t *testing.T) {
	f := &fakeai.Fake{Key: secret, Answer: "ok"}
	a, e := setup(t, "chat", f)
	e.ai.MonthlyTokens = new(int64(100))
	if got := types(ask(a, "x")); got != "tool problem:limit_reached done" || len(f.Bodies) != 1 {
		t.Error(got, len(f.Bodies))
	}
	// The question that failed left nothing broken behind.
	e.ai.MonthlyTokens = nil
	if got := types(ask(a, "y")); got != "tool answer done" || strings.Contains(f.Bodies[1], `"x"`) {
		t.Error(got, f.Bodies[1])
	}
}

func TestProblemsAreSaidWithoutTheKey(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { t.Error("the key followed a redirection") }))
	defer other.Close()
	tries := 0
	for name, x := range map[string]struct {
		format string
		h      http.HandlerFunc
		want   string
	}{
		"key":   {"chat", (&fakeai.Fake{Key: "other"}).ServeHTTP, "problem:ai_key done"},
		"moved": {"chat", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, other.URL, 307) }, "problem:ai_format done"},
		"said": {"messages", func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(400)
			_, _ = w.Write([]byte(`{"error":{"message":"no ` + secret + `"}}`))
		}, "problem:ai_said done"},
		"page": {"chat", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("<html>")) }, "problem:ai_format done"},
		"refusal": {"messages", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"content":[],"stop_reason":"refusal"}`))
		}, "problem:ai_refused done"},
		"cut": {"responses", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"output":[],"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"}}`))
		}, "problem:ai_cut done"},
		"nothing": {"chat", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":""}}]}`))
		}, "problem:ai_empty done"},
		"again": {"chat", func(w http.ResponseWriter, r *http.Request) {
			if tries++; tries < 3 {
				w.WriteHeader(529)
				return
			}
			_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"fine"},"finish_reason":"stop"}]}`))
		}, "answer done"},
		"cut short": {"messages", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"content":[{"type":"text","text":"done"},{"type":"tool_use","id":"1","name":"human_request","input":{}}],"stop_reason":"end_turn"}`))
		}, "answer done"},
	} {
		a, _ := setup(t, x.format, x.h)
		got := ask(a, "q")
		b, _ := json.Marshal(got)
		if types(got) != x.want || strings.Contains(string(b), secret) {
			t.Errorf("%s: %s", name, b)
		}
		if len(a.talk) > 0 && strings.HasPrefix(x.want, "problem") {
			t.Errorf("%s left a broken conversation", name)
		}
	}
}

// What the AI asks for is checked again, whatever it was offered.
func TestAToolThatWasNotOfferedIsRefused(t *testing.T) {
	n := 0
	var said string
	a, e := setup(t, "chat", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if n++; n == 1 {
			_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","tool_calls":[
				{"id":"1","function":{"name":"project_import","arguments":"{\"path\":\"/etc\"}"}},
				{"id":"2","function":{"name":"world_overview","arguments":"{broken"}}]}}]}`))
			return
		}
		var in struct{ Messages []json.RawMessage }
		_ = json.NewDecoder(r.Body).Decode(&in)
		said = string(in.Messages[3]) + string(in.Messages[4])
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"ok"}}]}`))
	}))
	if got := types(ask(a, "q")); got != "tool tool answer done" || !strings.Contains(said, "no such tool") || !strings.Contains(said, "not valid JSON") {
		t.Error(got, said)
	}
	for _, p := range e.paths {
		if !strings.HasPrefix(p, "GET /v1/self") && p != "POST /v1/self/usage" {
			t.Error(p)
		}
	}
}

func TestAnAgentThatTurnsInCirclesStops(t *testing.T) {
	n := 0
	a, e := setup(t, "chat", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n++
		_, _ = w.Write([]byte(`{"choices":[{"message":{"tool_calls":[{"id":"1","function":{"name":"nothing"}}]}}],"usage":{"total_tokens":1}}`))
	}))
	if got := ask(a, "q"); got[len(got)-2].Code != "too_many_steps" || n != maxSteps || e.used != maxSteps {
		t.Error(n, e.used)
	}
}

func TestAPersonCanStopIt(t *testing.T) {
	started := make(chan bool, 1)
	a, _ := setup(t, "chat", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body) // or the end of the call would not be noticed
		started <- true
		<-r.Context().Done()
	}))
	ctx, stop := context.WithCancel(t.Context())
	go func() { <-started; stop() }()
	var got []Event
	a.Ask(ctx, "q", "", func(e Event) { got = append(got, e) })
	if types(got) != "problem:stopped done" {
		t.Error(types(got))
	}
}

func TestAKeyOnlyGoesWhereItWasGivenFor(t *testing.T) {
	keyring.MockInit()
	if err := SaveKey("agt_1", "https://a.example", secret+"\n"); err != nil {
		t.Fatal(err)
	}
	if k, err := FindKey("agt_1", "https://a.example", "system"); k != secret || err != nil {
		t.Error(k, err)
	}
	if k, err := FindKey("agt_1", "https://b.example", "system"); k != "" || err != errNoKey {
		t.Error(k, err)
	}
	if SaveKey("agt_1", "https://a.example", "two words") == nil {
		t.Error("that is no key")
	}
	if err := ForgetKey("agt_1"); err != nil {
		t.Error(err)
	}
	if err := ForgetKey("agt_1"); err != nil {
		t.Error("nothing to forget is fine", err)
	}
	t.Setenv("MY_AI", secret)
	if k, _ := FindKey("agt_1", "", "env:MY_AI"); k != secret {
		t.Error(k)
	}
	if _, err := FindKey("agt_1", "", "env:MISSING_AI"); err == nil {
		t.Error("a missing variable must be said")
	}
	keyring.MockInitWithError(http.ErrServerClosed)
	if SaveKey("agt_1", "https://a.example", secret) != errNoStore {
		t.Error("without a safe store, nothing is kept")
	}
}

func TestEveryToolCanBeOfferedToAnyAI(t *testing.T) {
	if n := len(offers()); n != len(tools.All)-2 {
		t.Error(n)
	}
	b, _ := json.Marshal(offers())
	if strings.Contains(string(b), `"null"`) {
		t.Error("some AIs accept only one type for a value")
	}
}

func TestAConversationStaysWhole(t *testing.T) {
	fail := false
	var last string
	fake := &fakeai.Fake{Key: secret, Answer: "ok"}
	a, e := setup(t, "chat", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		last = string(b)
		if fail && strings.Contains(last, "call-1") {
			w.WriteHeader(400)
			return
		}
		r.Body = io.NopCloser(strings.NewReader(last))
		fake.ServeHTTP(w, r)
	}))
	ask(a, "q-first")
	ask(a, "q-second")
	e.ai.Model, fail = "big-1", true
	if got := types(ask(a, "q-third")); got != "tool problem:ai_said done" {
		t.Fatal(got)
	}
	fail = false
	ask(a, "q-fourth")
	if strings.Contains(last, "q-third") || strings.Contains(last, "q-first") {
		t.Error("a failed question or another model's words came back")
	}
	// Old questions leave once the conversation is long, always as a whole.
	big := strings.Repeat("x", 90_000)
	for _, q := range []string{"A", "B", "C", "D"} {
		if got := types(ask(a, q+big)); got != "tool answer done" {
			t.Fatal(got)
		}
	}
	if strings.Contains(last, `"Ax`) || !strings.Contains(last, `"Cx`) || !strings.Contains(last, `"Dx`) || len(fake.Strange) > 0 {
		t.Error("the wrong questions were kept", len(last), fake.Strange)
	}
	a.Reset()
	if ask(a, "new"); strings.Contains(last, `"Dx`) {
		t.Error("a new conversation remembers the old one")
	}
}

// Claude refuses its own reasoning once what came before it is gone.
func TestALongConversationLeavesNoReasoningBehind(t *testing.T) {
	f := &fakeai.Fake{Key: secret, Answer: "ok"}
	a, _ := setup(t, "messages", f)
	big := strings.Repeat("x", 90_000)
	for _, q := range []string{"A", "B", "C", "D"} {
		if got := types(ask(a, q+big)); got != "tool answer done" {
			t.Fatal(got)
		}
	}
	kept, cut := f.Bodies[4], f.Bodies[6] // the first request of the third and of the fourth question
	if strings.Count(kept, "signed-thought") != 2 {
		t.Error("nothing was dropped yet, so the reasoning had to stay")
	}
	if strings.Contains(cut, `"Ax`) || strings.Contains(cut, "signed-thought") || strings.Count(cut, `"tool_use"`) != strings.Count(cut, `"tool_result"`) || len(f.Strange) > 0 {
		t.Error("the reasoning stayed without what it depends on", f.Strange)
	}
}
