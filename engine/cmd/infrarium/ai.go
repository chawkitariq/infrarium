package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"

	"golang.org/x/term"

	"github.com/chawkitariq/infrarium/engine/internal/agent"
	"github.com/chawkitariq/infrarium/engine/internal/api"
)

// readKey takes a key from a hidden prompt, or from the app through a pipe.
// Never from the arguments, which other programs can read.
func readKey() (string, error) {
	if in := int(os.Stdin.Fd()); term.IsTerminal(in) {
		fmt.Fprint(os.Stderr, "Key (hidden): ")
		b, err := term.ReadPassword(in)
		fmt.Fprintln(os.Stderr)
		return string(b), err
	}
	b, err := io.ReadAll(io.LimitReader(os.Stdin, 4096))
	return strings.TrimSpace(string(b)), err
}

func (c client) brain() *agent.Agent { return &agent.Agent{Call: c.asAgent, Key: agent.FindKey} }

// ai runs the commands about the agents that are part of Infrarium. They never
// run inside the engine.
func (c client) ai(cmd string, a []string, w io.Writer) (bool, error) {
	need := func(n int, what string) error {
		if len(a) < n {
			return fmt.Errorf("%s needs %s", cmd, what)
		}
		return nil
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	switch cmd {
	case "connect-ai":
		if err := need(4, "a name, a format (messages, responses or chat), an address and a model"); err != nil {
			return true, err
		}
		address, err := api.CheckAddress(a[2])
		if err != nil {
			return true, err
		}
		u, _ := url.Parse(address)
		if err := human("Your questions and what the agent reads here (names, settings, folder paths) go to "+u.Host+". It can act on nothing real.", cmd); err != nil {
			return true, err
		}
		x := api.AI{Format: api.AIFormat(a[1]), Address: address, Model: a[3], Key: "system"}
		if len(a) > 4 && a[4] != "" {
			x.Key = "env:" + a[4]
			if a[4] == "none" {
				x.Key = "none"
			}
		}
		if len(a) > 5 {
			limit, err := strconv.ParseInt(a[5], 10, 64)
			if err != nil {
				return true, errors.New("the monthly limit is a number of tokens")
			}
			x.MonthlyTokens = &limit
		}
		key := ""
		if x.Key == "system" {
			if key, err = readKey(); err != nil {
				return true, err
			}
		}
		var made api.Agent
		quiet := c
		quiet.json = false
		if err := quiet.call("human", "POST", "/v1/agents", api.NewAgent{Name: a[0], Ai: &x}, &made); err != nil {
			return true, err
		}
		if x.Key == "system" {
			if err := agent.SaveKey(made.ID, address, key); err != nil {
				var left []api.Agent
				return true, errors.Join(err, quiet.call("human", "DELETE", "/v1/agents/"+made.ID, nil, &left))
			}
		}
		if c.json {
			return true, json.NewEncoder(w).Encode(made)
		}
		fmt.Fprintf(w, "%s\t%s\nAsk it something with: infrarium ask-ai %s QUESTION\n", made.ID, made.Name, made.ID)
		return true, nil
	case "ask-ai":
		if err := need(2, "an agent and a question"); err != nil {
			return true, err
		}
		c.agent = a[0]
		var failed error
		c.brain().Ask(ctx, strings.Join(a[1:], " "), "", func(e agent.Event) {
			switch {
			case c.json:
				_ = json.NewEncoder(w).Encode(e)
			case e.Type == "tool":
				fmt.Fprintln(os.Stderr, "...", e.Tool)
			case e.Type == "answer":
				fmt.Fprintln(w, e.Text)
				fmt.Fprintln(os.Stderr, "Model:", e.Model)
			}
			if e.Type == "problem" {
				failed = errors.New(e.Message)
			}
		})
		return true, failed
	case "models":
		var ai agent.AI
		if len(a) == 1 && agentID.MatchString(a[0]) {
			c.agent = a[0]
			var self api.Agent
			if err := c.asAgent(ctx, "GET", "/v1/self", nil, &self); err != nil {
				return true, err
			}
			if self.Ai == nil {
				return true, errors.New("this agent has no AI of its own")
			}
			key, err := agent.FindKey(self.ID, self.Ai.Address, self.Ai.Key)
			if err != nil {
				return true, err
			}
			ai = agent.AI{Format: string(self.Ai.Format), Address: self.Ai.Address, Key: key}
		} else {
			if err := need(2, "an agent, or a format and an address"); err != nil {
				return true, err
			}
			address, err := api.CheckAddress(a[1])
			if err != nil {
				return true, agent.Problem{Code: "invalid_address", Message: err.Error()}
			}
			key, err := readKey()
			if err != nil {
				return true, err
			}
			ai = agent.AI{Format: a[0], Address: address, Key: key}
		}
		list, err := ai.Models(ctx)
		if err != nil {
			return true, err
		}
		if c.json {
			return true, json.NewEncoder(w).Encode(list)
		}
		fmt.Fprintln(w, strings.Join(list, "\n"))
		return true, nil
	case "save-key", "forget-key":
		if err := need(1, "an agent"); err != nil {
			return true, err
		}
		if !agentID.MatchString(a[0]) {
			return true, errors.New("that is not the id of an agent")
		}
		if cmd == "forget-key" {
			return true, agent.ForgetKey(a[0])
		}
		c.agent = a[0]
		var self api.Agent
		if err := c.asAgent(ctx, "GET", "/v1/self", nil, &self); err != nil {
			return true, err
		}
		if self.Ai == nil || self.Ai.Key != "system" {
			return true, errors.New("this agent has no key in the system's store")
		}
		key, err := readKey()
		if err != nil {
			return true, err
		}
		return true, agent.SaveKey(self.ID, self.Ai.Address, key)
	case "agent":
		if err := need(1, "an agent"); err != nil {
			return true, err
		}
		c.agent = a[0]
		return true, c.converse(ctx, os.Stdin, os.Stdout)
	}
	return false, nil
}

// converse is how the app talks to a built-in agent: one JSON object a line.
// It ends with its input, so it never outlives the app.
func (c client) converse(ctx context.Context, in io.Reader, out io.Writer) error {
	ctx, end := context.WithCancel(ctx)
	defer end()
	brain, stop := c.brain(), func() {}
	lines := bufio.NewScanner(in)
	lines.Buffer(nil, 1<<20)
	say := make(chan agent.Event)
	go func() {
		w := json.NewEncoder(out)
		for e := range say {
			_ = w.Encode(e)
		}
	}()
	for lines.Scan() {
		var x struct {
			Text, Where string
			Stop, Reset bool
		}
		if err := json.Unmarshal(lines.Bytes(), &x); err != nil {
			return errors.New("that line is not JSON")
		}
		stop() // a new question replaces the one before
		if x.Reset {
			go brain.Reset()
		} else if !x.Stop {
			one, cancel := context.WithCancel(ctx)
			stop = cancel
			go brain.Ask(one, x.Text, x.Where, func(e agent.Event) { say <- e })
		}
	}
	return lines.Err()
}
