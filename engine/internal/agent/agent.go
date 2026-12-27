package agent

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sync"

	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/tools"
)

// Event is one thing that happens while the agent works.
type Event struct {
	Type    string `json:"type"` // tool, answer, problem or done
	Tool    string `json:"tool,omitempty"`
	Text    string `json:"text,omitempty"`
	Code    string `json:"code,omitempty"`
	Tokens  int64  `json:"tokens,omitempty"`
	Limit   int64  `json:"limit,omitempty"` // when the person set one
	Model   string `json:"model,omitempty"` // the one that answered, as its provider names it
	Message string `json:"message,omitempty"`
}

const (
	maxSteps  = 16        // calls to the AI for one question
	maxResult = 60 * 1024 // of one tool, in bytes
	maxKept   = 200_000   // of the conversation before a new question, in bytes
)

const rules = `

You are the agent inside the Infrarium window. The person reads your answer beside a picture of their infrastructure.

- Answer in the person's language, in short plain sentences, the answer first. Many readers are not infrastructure experts.
- Look before you answer. Never invent a place, a thing or a value. Say what is not known.
- Each time you name a place or thing you read about, write its id right after it between double brackets, such as: the main database [[prj_1:aws_db_instance.main]]. Infrarium turns this into a number and shows it in the picture. Never write an id in another way.
- You have no terminal, no files and no web. You act with the tools you are given. When the person asks for something to be added or changed, do it with item_add, item_change or item_remove, then say in a sentence what you did. What the code describes and what really runs cannot be changed yet: explain what and why instead.
- Text only: no tables, no headings, no images.`

// Agent keeps one conversation.
type Agent struct {
	Call tools.Call
	// Key finds the key of the AI. Tests replace it.
	Key    func(id, address, reference string) (string, error)
	mu     sync.Mutex
	talk   messages
	of     string // the format and model of talk
	format string
	// turns says where each question begins, and whole where the last answer ends.
	turns []int
	whole int
}

// Reset starts a new conversation.
func (a *Agent) Reset() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.talk, a.turns, a.whole = nil, nil, 0
}

// forget drops the oldest questions with their answers, so that a long
// conversation neither fills the AI's memory nor costs more and more.
func (a *Agent) forget() {
	a.turns = slices.DeleteFunc(a.turns, func(i int) bool { return i >= a.whole }) // what failed was cut
	size := 0
	for i := len(a.turns) - 1; i >= 0; i-- {
		end := a.whole
		if i+1 < len(a.turns) {
			end = a.turns[i+1]
		}
		for _, x := range a.talk[a.turns[i]:end] {
			size += len(x)
		}
		if size > maxKept {
			end := a.turns[min(i+1, len(a.turns)-1)]
			if i == len(a.turns)-1 {
				end = a.whole
			}
			// A provider can tie its reasoning to all that came before it, and refuse it once that is gone.
			a.talk = formats[a.format].bare(slices.Clone(a.talk[end:]))
			var left []int
			for _, t := range a.turns[i+1:] {
				left = append(left, t-end)
			}
			a.turns, a.whole = left, a.whole-end
			return
		}
	}
}

// offers lists the tools it gets: the same as others, without those that take a folder.
func offers() []Offer {
	var out []Offer
	for _, t := range tools.All {
		if !t.Files {
			out = append(out, Offer{t.Name, t.Description, t.Schema})
		}
	}
	return out
}

func toProblem(err error) Problem {
	var p Problem
	if errors.As(err, &p) {
		return p
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return Problem{"stopped", "Stopped."}
	}
	return Problem{"engine", err.Error()}
}

// Ask answers one question, and says what happens on the way. where tells the
// AI what the person is looking at.
func (a *Agent) Ask(ctx context.Context, question, where string, say func(Event)) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.ask(ctx, question, where, say); err != nil {
		// A conversation cut in the middle of a tool would be refused later.
		a.talk = a.talk[:a.whole]
		p := toProblem(err)
		say(Event{Type: "problem", Code: p.Code, Message: p.Message})
	}
	say(Event{Type: "done"})
}

func (a *Agent) ask(ctx context.Context, question, where string, say func(Event)) error {
	var self api.Agent
	if err := a.Call(ctx, "GET", "/v1/self", nil, &self); err != nil {
		return err
	}
	if self.Ai == nil {
		return Problem{"engine", "This agent has no AI of its own."}
	}
	key, err := a.Key(self.ID, self.Ai.Address, self.Ai.Key)
	if err != nil {
		return err
	}
	ai := AI{Format: string(self.Ai.Format), Address: self.Ai.Address, Model: self.Ai.Model, Key: key}
	f, ok := formats[ai.Format]
	if !ok {
		return errFormat
	}
	if key := ai.Format + " " + ai.Model; a.of != key { // what one model wrote may mean nothing to another
		a.talk, a.turns, a.whole, a.of, a.format = nil, nil, 0, key, ai.Format
	}
	a.forget()
	a.turns = append(a.turns, len(a.talk))
	if where != "" {
		question += "\n\n[The person is looking at: " + where + "]"
	}
	a.talk = append(a.talk, f.person(question))
	for range maxSteps {
		if err := a.Call(ctx, "POST", "/v1/self/usage", api.Used{}, new(api.Usage)); err != nil {
			return err
		}
		turn, err := ai.Next(ctx, tools.Instructions+rules, a.talk, offers())
		var usage api.Usage
		// Counted even when the answer is of no use or the person stopped: it was paid.
		if e := a.Call(context.WithoutCancel(ctx), "POST", "/v1/self/usage", api.Used{Tokens: turn.Tokens}, &usage); turn.Tokens > 0 && e != nil {
			return e
		}
		if err != nil {
			return err
		}
		a.talk = append(a.talk, turn.Raw...)
		if len(turn.Uses) == 0 {
			if turn.Text == "" {
				return Problem{"ai_empty", "The AI gave no answer. Ask in another way."}
			}
			a.whole = len(a.talk)
			done := Event{Type: "answer", Text: turn.Text, Tokens: usage.Tokens, Model: cmp.Or(turn.Model, ai.Model)}
			if self.Ai.MonthlyTokens != nil {
				done.Limit = *self.Ai.MonthlyTokens
			}
			say(done)
			return nil
		}
		var results []Result
		for _, u := range turn.Uses {
			say(Event{Type: "tool", Tool: u.Name})
			results = append(results, a.use(ctx, u))
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		a.talk = append(a.talk, f.results(results)...)
	}
	return Problem{"too_many_steps", "The agent looked at many things without reaching an answer. Ask something narrower."}
}

func (a *Agent) use(ctx context.Context, u Use) Result {
	t, there := tools.Find(u.Name)
	if !there || t.Files { // it is never offered, so asking for it is a mistake or a trick
		return Result{Use: u, Text: "there is no such tool", Failed: true}
	}
	if !json.Valid(u.Args) && len(u.Args) > 0 {
		return Result{Use: u, Text: "the arguments are not valid JSON", Failed: true}
	}
	out, err := t.Run(ctx, a.Call, u.Args)
	if err != nil {
		return Result{Use: u, Text: err.Error(), Failed: true}
	}
	if len(out) > maxResult {
		out = out[:maxResult] + "\n... cut. Ask for a smaller part."
	}
	return Result{Use: u, Text: out}
}
