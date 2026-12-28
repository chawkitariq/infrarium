package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strconv"

	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/tools"
)

// changes runs the commands about what would change and what things cost. The
// reading ones say the same as the tools of an agent.
func (c client) changes(cmd string, a []string, w io.Writer) error {
	arg := ""
	if len(a) > 0 {
		arg = a[0]
	} else if cmd != "costs" && cmd != "checks" && cmd != "changes" {
		return fmt.Errorf("%s needs an id", cmd)
	}
	switch cmd {
	case "refuse":
		if err := human("The proposal is refused. Nothing real changes.", "refuse"); err != nil {
			return err
		}
		if err := c.call("human", "DELETE", "/v1/changes/"+url.PathEscape(arg), nil, &[]api.Change{}); err != nil || c.json {
			return err
		}
		fmt.Fprintln(w, "Refused")
		return nil
	case "price":
		method, body := "DELETE", any(nil)
		if len(a) == 3 {
			v, err := strconv.ParseFloat(a[1], 64)
			if err != nil {
				return errors.New("give the amount as a number, such as 12.50")
			}
			method, body = "PUT", api.OwnPrice{Monthly: v, Currency: a[2]}
		} else if len(a) != 2 || a[1] != "none" {
			return errors.New("price needs a thing, an amount and a currency such as EUR, or a thing and none")
		}
		if err := human("This changes the costs that Infrarium shows.", "price"); err != nil {
			return err
		}
		if err := c.call("human", method, "/v1/costs/"+url.PathEscape(arg), body, new(api.ThingCost)); err != nil || c.json {
			return err
		}
		fmt.Fprintln(w, "Done")
		return nil
	}
	name, key := map[string]string{"costs": "costs_get", "checks": "design_check", "changes": "change_list", "change": "change_get"}[cmd], "within"
	if cmd == "change" {
		key = "change"
	}
	if c.json { // the answer of the engine itself
		path := map[string]string{"costs": "/v1/costs", "checks": "/v1/checks", "changes": "/v1/changes", "change": "/v1/changes/" + url.PathEscape(arg)}[cmd]
		if key == "within" && arg != "" && cmd != "changes" {
			path += "?within=" + url.QueryEscape(arg)
		}
		return c.call("agent", "GET", path, nil, new(any))
	}
	in := map[string]string{}
	if arg != "" && cmd != "changes" {
		in[key] = arg
	}
	args, err := json.Marshal(in)
	if err != nil {
		return err
	}
	t, _ := tools.Find(name)
	out, err := t.Run(context.Background(), c.asAgent, args)
	if err == nil {
		fmt.Fprintln(w, out)
	}
	return err
}
