package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/signal"
	"slices"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/chawkitariq/infrarium/engine/internal/agent"
	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/tools"
)

// agents runs the commands about AI agents, and those made for them.
func (c client) agents(cmd string, a []string, w io.Writer) (bool, error) {
	need := func(n int, what string) error {
		if len(a) < n {
			return fmt.Errorf("%s needs %s", cmd, what)
		}
		return nil
	}
	print := func(x api.Agent) {
		state := "has not connected yet"
		if x.SeenAt != nil {
			state = "last seen " + x.SeenAt.Local().Format("2006-01-02 15:04")
		}
		sees := "sees everything"
		if len(x.Places) > 0 {
			sees = "sees " + strings.Join(x.Places, ", ")
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\n", x.ID, x.Name, state, sees)
	}
	switch cmd {
	case "agents":
		var list []api.Agent
		if err := c.call("agent", "GET", "/v1/agents", nil, &list); err != nil || c.json {
			return true, err
		}
		for _, x := range list {
			print(x)
		}
		return true, nil
	case "connect":
		if err := need(1, "a name"); err != nil {
			return true, err
		}
		if err := human("This lets an AI agent read what Infrarium shows. It can act on nothing real.", cmd); err != nil {
			return true, err
		}
		places := append([]string{}, a[1:]...)
		var x api.Agent
		if err := c.call("human", "POST", "/v1/agents", api.NewAgent{Name: a[0], Places: &places}, &x); err != nil || c.json {
			return true, err
		}
		print(x)
		howTo(w, x)
		return true, nil
	case "new-key":
		if err := need(1, "the id of an agent"); err != nil {
			return true, err
		}
		if err := human("The key it uses now stops at once.", cmd); err != nil {
			return true, err
		}
		var x api.Agent
		if err := c.call("human", "POST", "/v1/agents/"+url.PathEscape(a[0])+"/key", nil, &x); err != nil || c.json {
			return true, err
		}
		howTo(w, x)
		return true, nil
	case "ai":
		var x api.AIChoice
		if len(a) == 0 {
			if err := c.call("agent", "GET", "/v1/ai", nil, &x); err != nil || c.json {
				return true, err
			}
		} else {
			if err := human("Every agent of Infrarium, connected or inside it, uses this AI.", cmd); err != nil {
				return true, err
			}
			if err := c.call("human", "PUT", "/v1/ai", api.NewAIChoice{Family: a[0]}, &x); err != nil || c.json {
				return true, err
			}
		}
		for _, f := range x.Families {
			mark := ""
			if x.Family != nil && *x.Family == f.ID {
				mark = "chosen"
			}
			fmt.Fprintf(w, "%s\t%s\t%s\n", f.ID, f.Name, mark)
		}
		return true, nil
	case "disconnect":
		if err := need(1, "the id of an agent"); err != nil {
			return true, err
		}
		if err := human("The agent stops seeing Infrarium at once.", cmd); err != nil {
			return true, err
		}
		var list []api.Agent
		quiet := c
		quiet.json = false
		if err := quiet.call("agent", "GET", "/v1/agents", nil, &list); err != nil {
			return true, err
		}
		kept := slices.ContainsFunc(list, func(x api.Agent) bool { return x.ID == a[0] && x.Ai != nil && x.Ai.Key == "system" })
		if err := c.call("human", "DELETE", "/v1/agents/"+url.PathEscape(a[0]), nil, &list); err != nil {
			return true, err
		}
		if kept {
			if err := agent.ForgetKey(a[0]); err != nil {
				return true, errors.New("the access is taken back, but the key of its AI could not be removed from the system's store")
			}
		}
		if c.json {
			return true, nil
		}
		fmt.Fprintln(w, "Done")
		return true, nil
	case "activity":
		target := ""
		if len(a) > 0 {
			target = a[0]
		}
		var list []api.Event
		if err := c.call("agent", "GET", "/v1/activity?target="+url.QueryEscape(target), nil, &list); err != nil || c.json {
			return true, err
		}
		for _, e := range list {
			var by, to string
			for _, x := range []*string{e.PersonName, e.AgentName} { // an agent hides the person it acts for
				if x != nil {
					by = *x
				}
			}
			if e.TargetName != nil {
				to = *e.TargetName
			} else if e.Target != nil {
				to = *e.Target
			}
			undo := ""
			if e.Undo != nil {
				undo = map[api.EventUndo]string{api.Possible: fmt.Sprintf("undo %d", e.Seq), api.Done: "undone"}[*e.Undo]
			}
			fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\t%s\n", e.Time.Local().Format("2006-01-02 15:04"), by, e.Actor, e.Type, to, undo)
		}
		return true, nil
	case "requests":
		var list []api.Request
		if err := c.call("agent", "GET", "/v1/requests", nil, &list); err != nil || c.json {
			return true, err
		}
		for _, r := range list {
			answer := "waiting"
			if r.Answer != nil {
				answer = "answered: " + *r.Answer
			}
			fmt.Fprintf(w, "%s\t%s\t%s\n", r.ID, r.Text, answer)
		}
		return true, nil
	case "answer":
		if err := need(2, "a request and a text"); err != nil {
			return true, err
		}
		if err := human("The agent reads this as your answer.", cmd); err != nil {
			return true, err
		}
		var r api.Request
		if err := c.call("human", "POST", "/v1/requests/"+url.PathEscape(a[0])+"/answer", api.Answer{Text: strings.Join(a[1:], " ")}, &r); err != nil || c.json {
			return true, err
		}
		fmt.Fprintln(w, "Done")
		return true, nil
	case "tools":
		if c.json {
			return true, json.NewEncoder(w).Encode(tools.All)
		}
		for _, t := range tools.All {
			fmt.Fprintf(w, "%s\t%s\n", t.Name, t.Title)
		}
		return true, nil
	case "costs", "checks", "changes", "change", "refuse", "price":
		return true, c.changes(cmd, a, w)
	case "call":
		if err := need(1, "a tool, as shown by: infrarium tools"); err != nil {
			return true, err
		}
		t, there := tools.Find(a[0])
		if !there {
			return true, errors.New("there is no such tool. List them with: infrarium tools")
		}
		out, err := t.Run(context.Background(), c.asAgent, json.RawMessage(strings.Join(a[1:], " ")))
		if err != nil {
			return true, err
		}
		if c.json {
			return true, json.NewEncoder(w).Encode(map[string]string{"text": out})
		}
		fmt.Fprintln(w, out)
		return true, nil
	case "mcp":
		if len(a) > 0 {
			c.agent = a[0]
		}
		if c.agent != "" && !agentID.MatchString(c.agent) {
			return true, errors.New("that is not the id of an agent")
		}
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
		defer stop()
		// Standard output belongs to the protocol.
		return true, mcpServer(c.asAgent).Run(ctx, &mcp.StdioTransport{})
	}
	return false, nil
}

// howTo says how to connect a program: over HTTP, or by starting this one.
func howTo(w io.Writer, x api.Agent) {
	server := map[string]any{"command": x.Command, "args": x.Args}
	if x.URL != nil && x.Key != nil {
		server = map[string]any{"type": "http", "url": *x.URL, "headers": map[string]string{"Authorization": "Bearer " + *x.Key}}
		fmt.Fprintln(w, "\nThis key is shown once. Whoever has it can do what this agent can do in Infrarium.")
	}
	fmt.Fprintf(w, "\nAdd this MCP server to your AI program:\n")
	b, _ := json.MarshalIndent(map[string]any{"mcpServers": map[string]any{"infrarium": server}}, "", "  ")
	fmt.Fprintln(w, string(b))
}

// asAgent always decodes: the --json option is for the command's own output.
func (c client) asAgent(ctx context.Context, method, path string, body, out any) error {
	c.json = false
	return c.reach(ctx, "agent", method, path, body, out)
}

// mcpServer offers the tools. It holds no logic and no rights of its own.
func mcpServer(call tools.Call) *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{Name: "infrarium", Title: "Infrarium", Version: api.Version},
		&mcp.ServerOptions{Instructions: tools.Instructions, Capabilities: &mcp.ServerCapabilities{Tools: &mcp.ToolCapabilities{}}})
	no := false
	for _, t := range tools.All {
		s.AddTool(&mcp.Tool{Name: t.Name, Title: t.Title, Description: t.Description, InputSchema: t.Schema,
			Annotations: &mcp.ToolAnnotations{Title: t.Title, ReadOnlyHint: t.ReadOnly, DestructiveHint: &no, IdempotentHint: true, OpenWorldHint: &no}},
			func(ctx context.Context, r *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
				out, err := t.Run(ctx, call, r.Params.Arguments)
				if err != nil { // the agent reads why, and can do something else
					return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: err.Error()}}}, nil
				}
				return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: out}}}, nil
			})
	}
	return s
}
