// Package fakeai stands in for an AI in tests, in the three formats. It calls
// one tool, then answers with what the test chose.
package fakeai

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
)

type m = map[string]any

// Fake answers any model. Each request costs 100 tokens.
type Fake struct {
	Key, Answer string // Key is the only one it accepts
	mu          sync.Mutex
	Bodies      []string // what it received
	Strange     []string // what a real one would refuse
}

func (f *Fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	defer f.mu.Unlock()
	reply := func(status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if strings.HasPrefix(r.URL.Path, "/v1/m") {
		key = r.Header.Get("x-api-key")
		if r.Header.Get("anthropic-version") == "" {
			f.Strange = append(f.Strange, "no version")
		}
	}
	if key != f.Key {
		reply(401, m{"error": m{"message": "bad key " + key}})
		return
	}
	if r.Method == "GET" {
		reply(200, m{"data": []m{{"id": "small-1"}, {"id": "big-1"}}})
		return
	}
	body := string(b)
	f.Bodies = append(f.Bodies, body)
	// The last thing said decides: a question gets a tool call, a result gets the answer.
	var in struct {
		Model           string
		Messages, Input []json.RawMessage
	}
	_ = json.Unmarshal(b, &in)
	exact := in.Model + "-exact" // a short name often stands for a dated one
	all := append(in.Messages, in.Input...)
	last := string(all[len(all)-1])
	back := strings.Contains(last, "call-1")
	if back && !strings.Contains(string(all[len(all)-2]), "signed-thought") {
		f.Strange = append(f.Strange, "the reasoning did not come back")
	}
	switch r.URL.Path {
	case "/v1/messages":
		if back {
			reply(200, m{"model": exact, "content": []m{{"type": "text", "text": f.Answer}}, "stop_reason": "end_turn", "usage": m{"input_tokens": 50, "cache_read_input_tokens": 40, "output_tokens": 10}})
			return
		}
		reply(200, m{"model": exact, "content": []m{{"type": "thinking", "thinking": "", "signature": "signed-thought"}, {"type": "tool_use", "id": "call-1", "name": "world_overview", "input": m{}}},
			"stop_reason": "tool_use", "usage": m{"input_tokens": 90, "output_tokens": 10}})
	case "/responses":
		if back {
			reply(200, m{"model": exact, "status": "completed", "output": []m{{"type": "message", "role": "assistant", "content": []m{{"type": "output_text", "text": f.Answer}}}}, "usage": m{"total_tokens": 100}})
			return
		}
		reply(200, m{"model": exact, "status": "completed", "output": []m{{"type": "function_call", "call_id": "call-1", "name": "world_overview", "arguments": "{}", "note": "signed-thought"}}, "usage": m{"total_tokens": 100}})
	case "/chat/completions":
		if back {
			reply(200, m{"model": exact, "choices": []m{{"message": m{"role": "assistant", "content": f.Answer}, "finish_reason": "stop"}}, "usage": m{"total_tokens": 100}})
			return
		}
		reply(200, m{"model": exact, "choices": []m{{"message": m{"role": "assistant", "content": nil, "reasoning_content": "signed-thought",
			"tool_calls": []m{{"id": "call-1", "type": "function", "function": m{"name": "world_overview", "arguments": "{}"}}}}, "finish_reason": "tool_calls"}}, "usage": m{"total_tokens": 100}})
	default:
		reply(404, m{"error": m{"message": "unknown path"}})
	}
}
