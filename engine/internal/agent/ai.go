// Package agent is the built-in agent. It runs in its own process, away from
// the engine: it talks to the AI the person chose, and has no rights but those
// of its access. No provider comes first: three common formats cover them.
package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

// AI is one address that answers in one format.
type AI struct{ Format, Address, Model, Key string }

// Problem carries a code, so that the app can say it in the person's language.
type Problem struct{ Code, Message string }

func (p Problem) Error() string { return p.Message }

// Use is one tool that the AI asks for.
type Use struct {
	ID, Name string
	Args     json.RawMessage
}

// Result answers a Use.
type Result struct {
	Use    Use
	Text   string
	Failed bool
}

// Offer describes one tool to the AI.
type Offer struct {
	Name, Description string
	Schema            any
}

// Turn is what the AI said. Raw goes back unchanged, because it can hold
// reasoning that the provider signs.
type Turn struct {
	Text   string
	Uses   []Use
	Raw    []json.RawMessage
	Tokens int64
	Model  string // which model answered, when the provider says it
}

// messages is the conversation, in the format of the AI.
type messages []json.RawMessage

func raw(v any) json.RawMessage { b, _ := json.Marshal(v); return b }

type m = map[string]any

// format is all that differs from one AI to another.
type format struct {
	path    string
	headers func(key string) map[string]string
	person  func(text string) json.RawMessage
	results func([]Result) []json.RawMessage
	request func(model, system string, talk messages, tools []Offer) m
	read    func([]byte) (Turn, error)
	bare    func(messages) messages // without the reasoning that depends on what came before
}

func same(talk messages) messages { return talk }

// withoutThinking removes it from the turns that stay: Claude refuses it once
// an older turn is gone.
func withoutThinking(talk messages) messages {
	for i, x := range talk {
		var said struct {
			Role    string            `json:"role"`
			Content []json.RawMessage `json:"content"`
		}
		if json.Unmarshal(x, &said) != nil || said.Role != "assistant" {
			continue // a question is a plain text
		}
		said.Content = slices.DeleteFunc(said.Content, func(b json.RawMessage) bool {
			var kind struct{ Type string }
			return json.Unmarshal(b, &kind) == nil && (kind.Type == "thinking" || kind.Type == "redacted_thinking")
		})
		talk[i] = raw(said)
	}
	return talk
}

func bearer(key string) map[string]string {
	if key == "" {
		return nil
	}
	return map[string]string{"Authorization": "Bearer " + key}
}

var (
	errCut     = Problem{"ai_cut", "The answer was too long and was cut. Ask something narrower."}
	errRefused = Problem{"ai_refused", "The AI refused to answer this."}
	errFormat  = Problem{"ai_format", "The AI answered in a way Infrarium does not understand. Check the address and the format."}
)

var formats = map[string]format{
	"messages": {
		path: "/v1/messages", bare: withoutThinking,
		headers: func(key string) map[string]string {
			h := map[string]string{"anthropic-version": "2026-10-21"}
			if key != "" {
				h["x-api-key"] = key
			}
			return h
		},
		person: func(text string) json.RawMessage { return raw(m{"role": "user", "content": text}) },
		results: func(rs []Result) []json.RawMessage {
			var all []m
			for _, r := range rs {
				all = append(all, m{"type": "tool_result", "tool_use_id": r.Use.ID, "content": r.Text, "is_error": r.Failed})
			}
			return []json.RawMessage{raw(m{"role": "user", "content": all})}
		},
		request: func(model, system string, talk messages, tools []Offer) m {
			var ts []m
			for _, t := range tools {
				ts = append(ts, m{"name": t.Name, "description": t.Description, "input_schema": t.Schema})
			}
			return m{"model": model, "max_tokens": 16000, "system": system, "messages": talk, "tools": ts, "cache_control": m{"type": "ephemeral"}}
		},
		read: func(b []byte) (Turn, error) {
			var r struct {
				Model      string          `json:"model"`
				Content    json.RawMessage `json:"content"`
				StopReason string          `json:"stop_reason"`
				Usage      struct {
					In     int64 `json:"input_tokens"`
					Out    int64 `json:"output_tokens"`
					Stored int64 `json:"cache_creation_input_tokens"`
					Reused int64 `json:"cache_read_input_tokens"`
				} `json:"usage"`
			}
			var blocks []struct {
				Type, Text, ID, Name string
				Input                json.RawMessage
			}
			if json.Unmarshal(b, &r) != nil || json.Unmarshal(r.Content, &blocks) != nil {
				return Turn{}, errFormat
			}
			t := Turn{Model: r.Model, Tokens: r.Usage.In + r.Usage.Out + r.Usage.Stored + r.Usage.Reused, Raw: []json.RawMessage{raw(m{"role": "assistant", "content": r.Content})}}
			for _, x := range blocks {
				switch x.Type {
				case "text":
					t.Text += x.Text
				case "tool_use":
					t.Uses = append(t.Uses, Use{ID: x.ID, Name: x.Name, Args: x.Input})
				}
			}
			switch r.StopReason {
			case "refusal":
				return t, errRefused
			case "max_tokens", "model_context_window_exceeded":
				return t, errCut
			case "tool_use":
			default:
				t.Uses = nil // a call is only complete when the AI stopped for it
			}
			return t, nil
		},
	},
	"responses": {
		path: "/responses", headers: bearer, bare: same,
		person: func(text string) json.RawMessage { return raw(m{"role": "user", "content": text}) },
		results: func(rs []Result) (out []json.RawMessage) {
			for _, r := range rs {
				out = append(out, raw(m{"type": "function_call_output", "call_id": r.Use.ID, "output": failed(r)}))
			}
			return out
		},
		request: func(model, system string, talk messages, tools []Offer) m {
			var ts []m
			for _, t := range tools {
				ts = append(ts, m{"type": "function", "name": t.Name, "description": t.Description, "parameters": t.Schema, "strict": false})
			}
			// Nothing is kept by the provider for later, so its reasoning travels with the conversation.
			return m{"model": model, "instructions": system, "input": talk, "tools": ts, "store": false, "include": []string{"reasoning.encrypted_content"}}
		},
		read: func(b []byte) (Turn, error) {
			var r struct {
				Model      string            `json:"model"`
				Status     string            `json:"status"`
				Output     []json.RawMessage `json:"output"`
				Incomplete struct {
					Reason string `json:"reason"`
				} `json:"incomplete_details"`
				Usage struct {
					Total int64 `json:"total_tokens"`
				} `json:"usage"`
			}
			if json.Unmarshal(b, &r) != nil || r.Output == nil {
				return Turn{}, errFormat
			}
			t := Turn{Model: r.Model, Raw: r.Output, Tokens: r.Usage.Total}
			for _, o := range r.Output {
				var x struct {
					Type, Name, Arguments string
					CallID                string `json:"call_id"`
					Content               []struct{ Type, Text string }
				}
				if json.Unmarshal(o, &x) != nil {
					continue
				}
				switch x.Type {
				case "function_call":
					t.Uses = append(t.Uses, Use{ID: x.CallID, Name: x.Name, Args: json.RawMessage(x.Arguments)})
				case "message":
					for _, c := range x.Content {
						if c.Type == "refusal" {
							return t, errRefused
						}
						t.Text += c.Text
					}
				}
			}
			if r.Status == "incomplete" {
				if r.Incomplete.Reason == "content_filter" {
					return t, errRefused
				}
				return t, errCut
			}
			return t, nil
		},
	},
	"chat": {
		path: "/chat/completions", headers: bearer, bare: same,
		person: func(text string) json.RawMessage { return raw(m{"role": "user", "content": text}) },
		results: func(rs []Result) (out []json.RawMessage) {
			for _, r := range rs {
				out = append(out, raw(m{"role": "tool", "tool_call_id": r.Use.ID, "content": failed(r)}))
			}
			return out
		},
		request: func(model, system string, talk messages, tools []Offer) m {
			var ts []m
			for _, t := range tools {
				ts = append(ts, m{"type": "function", "function": m{"name": t.Name, "description": t.Description, "parameters": t.Schema}})
			}
			return m{"model": model, "messages": append(messages{raw(m{"role": "system", "content": system})}, talk...), "tools": ts, "stream": false}
		},
		read: func(b []byte) (Turn, error) {
			var r struct {
				Model   string `json:"model"`
				Choices []struct {
					Message json.RawMessage `json:"message"`
					Finish  string          `json:"finish_reason"`
				} `json:"choices"`
				Usage struct {
					Total int64 `json:"total_tokens"`
				} `json:"usage"`
			}
			var x struct {
				Content string `json:"content"`
				Refusal string `json:"refusal"`
				Calls   []struct {
					ID       string `json:"id"`
					Function struct{ Name, Arguments string }
				} `json:"tool_calls"`
			}
			if json.Unmarshal(b, &r) != nil || len(r.Choices) == 0 || json.Unmarshal(r.Choices[0].Message, &x) != nil {
				return Turn{}, errFormat
			}
			t := Turn{Model: r.Model, Text: x.Content, Tokens: r.Usage.Total, Raw: []json.RawMessage{r.Choices[0].Message}}
			for _, c := range x.Calls {
				t.Uses = append(t.Uses, Use{ID: c.ID, Name: c.Function.Name, Args: json.RawMessage(c.Function.Arguments)})
			}
			switch {
			case r.Choices[0].Finish == "length":
				return t, errCut
			case r.Choices[0].Finish == "content_filter", x.Refusal != "":
				return t, errRefused
			}
			return t, nil
		},
	},
}

func failed(r Result) string {
	if r.Failed {
		return "This failed: " + r.Text
	}
	return r.Text
}

// A key must never follow a redirection to another address.
var web = &http.Client{Timeout: 10 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

var pause = 2 * time.Second // between two attempts, shorter in tests

func (a AI) send(ctx context.Context, method, path string, body any) ([]byte, error) {
	f, ok := formats[a.Format]
	if !ok {
		return nil, errFormat
	}
	for attempt := 1; ; attempt++ {
		var in io.Reader
		if body != nil {
			in = bytes.NewReader(raw(body))
		}
		r, err := http.NewRequestWithContext(ctx, method, a.Address+path, in)
		if err != nil {
			return nil, errFormat
		}
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("User-Agent", "infrarium")
		for k, v := range f.headers(a.Key) {
			r.Header.Set(k, v)
		}
		res, err := web.Do(r)
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			return nil, Problem{"ai_unreachable", "The AI could not be reached at " + host(a.Address) + "."}
		}
		b, err := io.ReadAll(io.LimitReader(res.Body, 32<<20))
		res.Body.Close()
		if err != nil {
			return nil, Problem{"ai_unreachable", "The connection to the AI was lost."}
		}
		if res.StatusCode == http.StatusOK {
			return b, nil
		}
		if (res.StatusCode == 429 || res.StatusCode >= 500) && attempt < 3 {
			wait := pause * time.Duration(attempt)
			if s, err := strconv.Atoi(res.Header.Get("Retry-After")); err == nil && s >= 0 && s <= 30 {
				wait = max(wait, time.Duration(s)*time.Second)
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(wait):
				continue
			}
		}
		return nil, a.explain(res.StatusCode, b)
	}
}

func (a AI) explain(status int, b []byte) Problem {
	switch {
	case status == 401 || status == 403:
		return Problem{"ai_key", "The AI provider refused the key."}
	case status == 429:
		return Problem{"ai_busy", "The AI provider says too much was asked, or that the account has no credit left."}
	case status >= 500:
		return Problem{"ai_down", "The AI provider has a problem. Try again later."}
	case status >= 300 && status < 400:
		return errFormat
	}
	var e struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	_ = json.Unmarshal(b, &e)
	said := strings.Join(strings.Fields(e.Error.Message), " ")
	if a.Key != "" {
		said = strings.ReplaceAll(said, a.Key, "...")
	}
	if r := []rune(said); len(r) > 300 {
		said = string(r[:300]) + "..."
	}
	if said == "" {
		said = fmt.Sprintf("error %d", status)
	}
	return Problem{"ai_said", "The AI provider answered: " + said}
}

func host(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return address
	}
	return u.Host
}

// Next asks the AI to go on.
func (a AI) Next(ctx context.Context, system string, talk messages, tools []Offer) (Turn, error) {
	f, ok := formats[a.Format]
	if !ok {
		return Turn{}, errFormat
	}
	body := f.request(a.Model, system, talk, tools)
	b, err := a.send(ctx, "POST", f.path, body)
	if p, is := err.(Problem); is && p.Code == "ai_said" && body["include"] != nil && strings.Contains(strings.ToLower(p.Message), "encrypted") {
		delete(body, "include") // a model that does not reason has nothing to send back
		b, err = a.send(ctx, "POST", f.path, body)
	}
	if err != nil {
		return Turn{}, err
	}
	return f.read(b)
}

// Models lists what the key can use, as the provider says it.
func (a AI) Models(ctx context.Context) ([]string, error) {
	path := "/models"
	if a.Format == "messages" {
		path = "/v1/models?limit=1000"
	}
	b, err := a.send(ctx, "GET", path, nil)
	if err != nil {
		return nil, err
	}
	var r struct{ Data []struct{ ID string } }
	if json.Unmarshal(b, &r) != nil {
		return nil, errFormat
	}
	out := []string{}
	for _, x := range r.Data {
		if x.ID != "" {
			out = append(out, x.ID)
		}
	}
	slices.Sort(out)
	return out, nil
}
