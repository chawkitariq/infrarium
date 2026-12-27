package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"

	"github.com/chawkitariq/infrarium/engine/internal/api"
)

// human asks for a word at a terminal. An agent that can drive a terminal can
// still answer: in simple mode, the rules are advisory.
func human(what, word string) error {
	if st, err := os.Stdin.Stat(); err != nil || st.Mode()&os.ModeCharDevice == 0 {
		return errors.New("only a human at a terminal can do this")
	}
	fmt.Fprintf(os.Stderr, "%s Type %q to continue: ", what, word)
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	if strings.TrimSpace(line) != word {
		return errors.New("nothing was changed")
	}
	return nil
}

// tree runs the commands about the whole infrastructure.
func (c client) tree(cmd string, a []string, w io.Writer) (bool, error) {
	arg := func(i int) *string {
		if i < len(a) {
			return &a[i]
		}
		return nil
	}
	need := func(n int, what string) error {
		if len(a) < n {
			return fmt.Errorf("%s needs %s", cmd, what)
		}
		return nil
	}
	declare := func(n api.NewItem) error {
		var i api.Item
		if err := c.call("agent", "POST", "/v1/world/items", n, &i); err != nil || c.json {
			return err
		}
		fmt.Fprintf(w, "Added\t%s\t%s\n", i.Name, i.ID)
		return nil
	}
	project := len(a) > 0 && strings.HasPrefix(a[0], "prj_")
	switch cmd {
	case "world":
		path := "/v1/world"
		if len(a) > 0 {
			path += "?within=" + url.QueryEscape(a[0])
		}
		var x api.World
		if err := c.call("agent", "GET", path, nil, &x); err != nil || c.json {
			return true, err
		}
		show(w, x)
		return true, nil
	case "add":
		if err := need(3, "place or thing, a kind and a name"); err != nil {
			return true, err
		}
		return true, declare(api.NewItem{Sort: api.NewItemSort(a[0]), Kind: arg(1), Name: arg(2), Parent: arg(3)})
	case "server":
		if err := need(1, "a name of your SSH configuration, as shown by: infrarium discover"); err != nil {
			return true, err
		}
		kind := "compute"
		return true, declare(api.NewItem{Sort: "thing", Kind: &kind, Name: arg(0), Host: arg(0), Parent: arg(1)})
	case "link":
		if err := need(2, "two ends"); err != nil {
			return true, err
		}
		kind := "connects"
		return true, declare(api.NewItem{Sort: "link", Kind: &kind, From: arg(0), To: arg(1), Name: arg(2)})
	case "undo":
		if err := need(1, "the number of a change, as shown by: infrarium activity"); err != nil {
			return true, err
		}
		var x api.World
		if err := c.call("agent", "POST", "/v1/activity/"+url.PathEscape(a[0])+"/undo", nil, &x); err != nil || c.json {
			return true, err
		}
		fmt.Fprintln(w, "Undone")
		return true, nil
	case "confirm", "forget", "move", "ask":
		if err := need(1, "an id, as shown by: infrarium world"); err != nil {
			return true, err
		}
		what := "This changes what Infrarium shows, and nothing real."
		if cmd == "ask" {
			what = "This connects to the server with your ssh program, and only reads."
		}
		actor := "agent"
		if cmd == "confirm" || cmd == "ask" {
			actor = "human"
			if err := human(what, cmd); err != nil {
				return true, err
			}
		}
		path, method, body := "/v1/world/items/"+url.PathEscape(a[0]), "DELETE", any(nil)
		if project {
			path = "/v1/projects/" + url.PathEscape(a[0])
		}
		top := ""
		to := arg(1)
		if to == nil {
			to = &top
		}
		switch {
		case cmd == "confirm", cmd == "ask":
			path, method = path+"/"+cmd, "POST"
		case cmd == "move" && project:
			path, method, body = path+"/place", "PUT", api.MoveRequest{Place: to}
		case cmd == "move":
			method, body = "PATCH", api.ItemChange{Parent: to}
		}
		var out any
		if err := c.call(actor, method, path, body, &out); err != nil || c.json {
			return true, err
		}
		fmt.Fprintln(w, "Done")
		return true, nil
	}
	return false, nil
}

// show prints the places as a tree, each with what it holds at every depth.
func show(w io.Writer, x api.World) {
	val := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	things, places := map[string][]api.WorldThing{}, map[string][]api.Place{}
	for _, p := range x.Places {
		places[val(p.Parent)] = append(places[val(p.Parent)], p)
	}
	for _, t := range x.Things {
		if t.Prominence != "detail" {
			things[val(t.Parent)] = append(things[val(t.Parent)], t)
		}
	}
	mark := func(suggested bool) string {
		if suggested {
			return "  (suggested)"
		}
		return ""
	}
	fmt.Fprintf(w, "%d places, %d things, %d sources\n\n", x.Summary.Places, x.Summary.Things, len(x.Sources))
	var walk func(parent, indent string)
	walk = func(parent, indent string) {
		for _, p := range places[parent] {
			fmt.Fprintf(w, "%s%s%s\t%s, %d things\t%s\n", indent, p.Name, mark(p.Suggested), p.Kind, p.Summary.Things, p.ID)
			walk(p.ID, indent+"  ")
		}
		for _, t := range things[parent] {
			fmt.Fprintf(w, "%s%s%s\t%s\t%s\n", indent, t.Name, mark(t.Suggested), t.Label, t.ID)
			walk(t.ID, indent+"  ")
		}
	}
	walk("", "")
	for _, l := range x.Links {
		if l.Origin == "hand" {
			fmt.Fprintf(w, "Link: %s to %s%s\t%s\t%s\n", l.From, l.To, mark(l.Suggested), val(l.Label), val(l.ID))
		}
	}
	for _, p := range x.Sources {
		if p.Problem != nil {
			fmt.Fprintf(w, "%s could not be read. What is shown is older: %s\n", p.Name, *p.Problem)
		}
	}
}
