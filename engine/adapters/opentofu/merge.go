package opentofu

import (
	"reflect"
	"regexp"
	"strings"
	"time"

	tfjson "github.com/hashicorp/terraform-json"
)

func lifecycle(a tfjson.Actions) string {
	switch {
	case a.NoOp(), a.Read():
		return "present"
	case a.Create():
		return "create"
	case a.Update():
		return "update"
	case a.Replace():
		return "replace"
	case a.Delete(), a.Forget(): // forgotten: it stays, but the code no longer manages it
		return "delete"
	}
	return "declared"
}

func asMap(v any) map[string]any { m, _ := v.(map[string]any); return m }

// merge adds what a plan knows to the static reading. Only attributes that may
// be shown, names and references between resources are taken from the plan.
func merge(static []Resource, plan *tfjson.Plan, now time.Time) ([]Resource, []string) {
	byAddr := map[string]Resource{}
	for _, r := range static {
		byAddr[r.Address] = r
	}
	// Real identifiers, to recognise references in values read from the state.
	ids := map[string]Linked{}
	for _, c := range plan.ResourceChanges {
		if c.Mode != tfjson.ManagedResourceMode || c.Change == nil {
			continue
		}
		for _, k := range []string{"id", "arn"} {
			if s, _ := asMap(c.Change.Before)[k].(string); len(s) > 6 {
				ids[s] = Linked{To: []string{c.Address}, Value: Unknown{}}
			}
		}
	}
	addresses := map[string][]string{} // without instance keys -> instances
	for _, c := range plan.ResourceChanges {
		addresses[withoutKeys(c.Address)] = append(addresses[withoutKeys(c.Address)], c.Address)
	}

	var notes []string
	var out []Resource
	seen := map[string]bool{}
	for _, c := range plan.ResourceChanges {
		if c.Mode != tfjson.ManagedResourceMode || c.Change == nil {
			continue
		}
		if c.DeposedKey != "" {
			notes = append(notes, c.Address+": an older copy still exists and is waiting to be removed.")
			continue
		}
		if c.Change.Actions.Forget() {
			notes = append(notes, c.Address+" will stay as it is, but the code no longer manages it.")
		}
		seen[c.Address] = true
		r, inCode := byAddr[c.Address]
		if !inCode {
			r = Resource{Address: c.Address, Type: c.Type, Name: c.Name, Attrs: map[string]any{}}
			for attr, targets := range configRefs(plan.Config, c, addresses) {
				var l []any
				for _, t := range targets {
					l = append(l, Linked{To: []string{t}, Value: Unknown{}})
				}
				r.Attrs[attr] = l
			}
		} else {
			attrs := map[string]any{}
			for k, v := range r.Attrs {
				attrs[k] = v
			}
			r.Attrs = attrs
		}
		r.Lifecycle = lifecycle(c.Change.Actions)
		if was := asMap(c.Change.Before); !hidden(asMap(c.Change.BeforeSensitive)["id"]) {
			s, _ := was["id"].(string)
			a, _ := was["arn"].(string)
			in, _ := was["account_id"].(string)
			r.Real = realID(c.Type, s, a, in)
		}
		before, after := asMap(c.Change.Before), asMap(c.Change.After)
		if r.Lifecycle != "create" {
			t := now
			r.Observed = &t
		}
		values, secret, unknown := after, asMap(c.Change.AfterSensitive), asMap(c.Change.AfterUnknown)
		if r.Lifecycle == "delete" {
			values, secret, unknown = before, asMap(c.Change.BeforeSensitive), nil
		}
		for _, k := range []string{"region", "location"} { // where it is, for a place
			if s, ok := values[k].(string); ok && !hidden(secret[k]) && r.Attrs[k] == nil {
				r.Attrs[k] = s
			}
		}
		r.Changing, r.Before = map[string]bool{}, map[string]any{}
		for k, v := range before {
			if shown[k] != "" && v != nil && after != nil && !reflect.DeepEqual(v, after[k]) && !hidden(asMap(c.Change.BeforeSensitive)[k]) && !hidden(asMap(c.Change.AfterSensitive)[k]) {
				r.Before[k] = v
			}
		}
		for k, v := range values {
			if hidden(secret[k]) || v == nil {
				continue
			}
			if before != nil && after != nil && !reflect.DeepEqual(before[k], after[k]) {
				r.Changing[k] = true
			}
			linked, found := relink(v, ids)
			switch {
			case found && len(collected(r.Attrs[k])) == 0:
				r.Attrs[k] = linked
			case shown[k] != "" || k == "name" || k == "identifier" || k == "bucket" || k == "function_name" || k == "script_name" || k == "title":
				if len(collected(r.Attrs[k])) == 0 {
					r.Attrs[k] = v
				}
			case (k == "tags" || k == "tags_all") && !inCode:
				r.Attrs[k] = v
			}
		}
		for k := range unknown {
			if unknown[k] == true && r.Attrs[k] == nil && shown[k] != "" {
				r.Attrs[k] = Unknown{}
			}
		}
		uses := map[string]bool{}
		collectRefs(r.Attrs, uses)
		for _, u := range r.Uses {
			uses[u] = true
		}
		delete(uses, r.Address)
		r.Uses = r.Uses[:0:0]
		for u := range uses {
			r.Uses = append(r.Uses, u)
		}
		out = append(out, r)
	}
	for a := range byAddr {
		// The static reading showed one instance for an unknown number, and now we know.
		if !seen[a] && len(addresses[withoutKeys(a)]) == 0 {
			notes = append(notes, a+" is in the code but not in the comparison.")
			out = append(out, byAddr[a])
		}
	}
	return out, notes
}

func collected(v any) map[string]bool { m := map[string]bool{}; collectRefs(v, m); return m }

func hidden(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case []any:
		for _, e := range x {
			if hidden(e) {
				return true
			}
		}
	case map[string]any:
		for _, e := range x {
			if hidden(e) {
				return true
			}
		}
	}
	return false
}

// relink replaces real identifiers by references. Nothing else is kept, so
// values that are not identifiers cannot slip through.
func relink(v any, ids map[string]Linked) (any, bool) {
	switch x := v.(type) {
	case string:
		if r, ok := ids[x]; ok {
			return r, true
		}
	case []any:
		var out []any
		any := false
		for _, e := range x {
			if l, ok := relink(e, ids); ok {
				out, any = append(out, l), true
			}
		}
		return out, any
	case map[string]any:
		out, any := map[string]interface{}{}, false
		for k, e := range x {
			if l, ok := relink(e, ids); ok {
				out[k], any = l, true
			} else if shown[k] != "" || k == "cidr_blocks" || k == "self" {
				out[k] = e
			}
		}
		return out, any
	}
	return nil, false
}

var instanceKey = regexp.MustCompile(`\[(?:\d+|"(?:[^"\\]|\\.)*")\]`)

func withoutKeys(address string) string { return instanceKey.ReplaceAllString(address, "") }

// configRefs finds, for a resource from a module that was not read statically,
// which resources each attribute refers to.
func configRefs(cfg *tfjson.Config, c *tfjson.ResourceChange, addresses map[string][]string) map[string][]string {
	if cfg == nil || cfg.RootModule == nil {
		return nil
	}
	path := []string{}
	if m := withoutKeys(c.ModuleAddress); m != "" {
		path = strings.Split(strings.TrimPrefix(m, "module."), ".module.")
	}
	mod := moduleAt(cfg.RootModule, path)
	if mod == nil {
		return nil
	}
	out := map[string][]string{}
	for _, r := range mod.Resources {
		if r.Type != c.Type || r.Name != c.Name || r.Mode != tfjson.ManagedResourceMode {
			continue
		}
		for attr, e := range r.Expressions {
			found := map[string]bool{}
			expressionRefs(cfg.RootModule, path, e, found, 0)
			for target := range found {
				inst := addresses[target]
				if len(inst) > 1 { // same position first: aws_x.a[1] -> aws_y.b[1]
					if k := instanceKey.FindString(strings.TrimPrefix(c.Address, c.ModuleAddress)); k != "" {
						for _, i := range inst {
							if strings.HasSuffix(i, k) {
								inst = []string{i}
								break
							}
						}
					}
				}
				out[attr] = append(out[attr], inst...)
			}
		}
	}
	return out
}

func moduleAt(m *tfjson.ConfigModule, path []string) *tfjson.ConfigModule {
	for _, p := range path {
		call := m.ModuleCalls[p]
		if call == nil || call.Module == nil {
			return nil
		}
		m = call.Module
	}
	return m
}

func expressionRefs(root *tfjson.ConfigModule, path []string, e *tfjson.Expression, found map[string]bool, depth int) {
	if e == nil || e.ExpressionData == nil || depth > 12 {
		return
	}
	for _, nb := range e.NestedBlocks {
		for _, x := range nb {
			expressionRefs(root, path, x, found, depth+1)
		}
	}
	prefix := ""
	for _, p := range path {
		prefix += "module." + p + "."
	}
	for _, r := range e.References {
		parts := strings.Split(withoutKeys(r), ".")
		switch {
		case len(parts) < 2 || parts[0] == "data" || parts[0] == "each" || parts[0] == "count" || parts[0] == "local":
		case parts[0] == "var":
			if len(path) > 0 {
				up := path[:len(path)-1]
				if m := moduleAt(root, up); m != nil && m.ModuleCalls[path[len(path)-1]] != nil {
					expressionRefs(root, up, m.ModuleCalls[path[len(path)-1]].Expressions[parts[1]], found, depth+1)
				}
			}
		case parts[0] == "module":
			if len(parts) >= 3 {
				down := append(append([]string{}, path...), parts[1])
				if m := moduleAt(root, down); m != nil && m.Outputs[parts[2]] != nil {
					expressionRefs(root, down, m.Outputs[parts[2]].Expression, found, depth+1)
				}
			}
		default:
			found[prefix+parts[0]+"."+parts[1]] = true
		}
	}
}
