// Package opentofu reads OpenTofu and Terraform projects.
//
// The static reader never runs the tool, a provider or project code. It
// evaluates what can be known from the files alone and leaves the rest unknown.
package opentofu

import (
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/hashicorp/hcl/v2"
	"github.com/hashicorp/hcl/v2/hclparse"
	"github.com/hashicorp/hcl/v2/hclsyntax"
	"github.com/zclconf/go-cty/cty"
)

// Unknown stands for a value that only exists once the tool runs.
type Unknown struct{}

// Resource is one instance of a managed resource, with provider-neutral values.
// Strings may contain references, written by ref and read by refPattern.
type Resource struct {
	Address string
	Type    string
	Name    string
	Attrs   map[string]any
	// Uses lists addresses this resource mentions, including where the value is unknown.
	Uses []string
	// ZoneHint is set when the availability zone is picked by position from an unknown list.
	ZoneHint string
	File     string
	Line     int

	// Set only by a comparison with what exists.
	Lifecycle string
	Observed  *time.Time
	Changing  map[string]bool
}

type StaticResult struct {
	Resources []Resource
	Notes     []string
}

const sensitiveMark = "sensitive"

var refPattern = regexp.MustCompile(`⟦([^⟧|]+)\|([^⟧]*)⟧`)

func ref(address, attr string) string { return "⟦" + address + "|" + attr + "⟧" }

// Attributes that identify a resource. Reading one always yields a reference,
// so the link survives even when the value itself is written in the code.
var identifying = map[string]bool{"id": true, "arn": true, "name": true, "bucket": true, "key_name": true, "zone_id": true, "dns_name": true}

type block struct {
	typ, name string
	body      *hclsyntax.Body
	file      string
}

type module struct {
	reader  *reader
	prefix  string // "" or "module.network."
	dir     string
	vars    map[string]*hclsyntax.Block
	locals  map[string]hclsyntax.Expression
	res     []*block
	data    []*block
	calls   map[string]*hclsyntax.Block
	outputs map[string]hclsyntax.Expression
	attrs   map[string]bool

	inputs   map[string]cty.Value
	localV   map[string]cty.Value
	resV     map[string]map[string]cty.Value // type -> name -> value
	outV     map[string]cty.Value
	children map[string]map[string]*module // call -> instance key -> module
	found    []Resource
}

type reader struct {
	root  string // nothing outside this folder is read
	notes map[string]bool
	files map[string][]*file
}

type file struct {
	path string
	body *hclsyntax.Body
}

func (r *reader) note(format string, a ...any) { r.notes[fmt.Sprintf(format, a...)] = true }

// ReadStatic reads the root module in dir. root bounds which files may be opened.
func ReadStatic(root, dir, varFile string) (StaticResult, error) {
	root, err := filepath.EvalSymlinks(root)
	if err != nil {
		return StaticResult{}, err
	}
	dir, err = filepath.EvalSymlinks(dir)
	if err != nil {
		return StaticResult{}, err
	}
	r := &reader{root: root, notes: map[string]bool{}, files: map[string][]*file{}}
	m, err := r.load(dir, "")
	if err != nil {
		return StaticResult{}, err
	}
	if m.inputs, err = r.rootInputs(m, dir, varFile); err != nil {
		return StaticResult{}, err
	}
	// Values depend on one another in any order, so evaluate until stable.
	last := ""
	for i := 0; i < 25; i++ {
		m.evaluate(0)
		now := m.fingerprint()
		if now == last {
			break
		}
		last = now
	}
	out := StaticResult{Resources: m.collect()}
	sort.Slice(out.Resources, func(i, j int) bool { return out.Resources[i].Address < out.Resources[j].Address })
	out.Notes = slices.Sorted(maps.Keys(r.notes))
	return out, nil
}

func inside(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel)
}

func isCode(name string) bool {
	return (strings.HasSuffix(name, ".tf") || strings.HasSuffix(name, ".tofu")) && !strings.HasPrefix(name, ".")
}

func (r *reader) parse(dir string) ([]*file, error) {
	if f, ok := r.files[dir]; ok {
		return f, nil
	}
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return nil, err
	}
	if !inside(r.root, real) {
		return nil, fmt.Errorf("%s is outside the project folder", filepath.Base(dir))
	}
	entries, err := os.ReadDir(real)
	if err != nil {
		return nil, err
	}
	names := map[string]bool{}
	for _, e := range entries {
		names[e.Name()] = true
	}
	var files []*file
	p := hclparse.NewParser()
	for _, e := range entries {
		n := e.Name()
		if strings.HasSuffix(n, ".tf.json") || strings.HasSuffix(n, ".tofu.json") {
			r.note("%s uses the JSON syntax, which is not read yet.", n)
		}
		if e.IsDir() || !isCode(n) || (strings.HasSuffix(n, ".tf") && names[strings.TrimSuffix(n, ".tf")+".tofu"]) {
			continue
		}
		if e.Type()&os.ModeSymlink != 0 {
			r.note("%s is a link and was not followed.", n)
			continue
		}
		if n == "override.tf" || strings.HasSuffix(n, "_override.tf") {
			r.note("%s changes other files in a way that is not read yet.", n)
			continue
		}
		path := filepath.Join(real, n)
		src, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		f, diags := p.ParseHCL(src, n)
		if diags.HasErrors() {
			for _, d := range diags.Errs() {
				if diag, ok := d.(*hcl.Diagnostic); ok && diag.Subject != nil {
					// The summary never quotes the file, which may hold secrets.
					return nil, fmt.Errorf("%s, line %d: %s", n, diag.Subject.Start.Line, diag.Summary)
				}
			}
			return nil, fmt.Errorf("%s cannot be read", n)
		}
		rel, _ := filepath.Rel(r.root, path)
		files = append(files, &file{path: filepath.ToSlash(rel), body: f.Body.(*hclsyntax.Body)})
	}
	r.files[dir] = files
	return files, nil
}

func (r *reader) load(dir, prefix string) (*module, error) {
	files, err := r.parse(dir)
	if err != nil {
		return nil, err
	}
	m := &module{reader: r, prefix: prefix, dir: dir,
		vars: map[string]*hclsyntax.Block{}, locals: map[string]hclsyntax.Expression{},
		calls: map[string]*hclsyntax.Block{}, outputs: map[string]hclsyntax.Expression{},
		attrs:  map[string]bool{"id": true, "arn": true, "name": true},
		inputs: map[string]cty.Value{}, localV: map[string]cty.Value{}, resV: map[string]map[string]cty.Value{},
		outV: map[string]cty.Value{}, children: map[string]map[string]*module{},
	}
	for _, f := range files {
		collectAttrNames(f.body, m.attrs)
		for _, b := range f.body.Blocks {
			switch {
			case b.Type == "variable" && len(b.Labels) == 1:
				m.vars[b.Labels[0]] = b
			case b.Type == "locals":
				for n, a := range b.Body.Attributes {
					m.locals[n] = a.Expr
				}
			case b.Type == "resource" && len(b.Labels) == 2:
				m.res = append(m.res, &block{typ: b.Labels[0], name: b.Labels[1], body: b.Body, file: f.path})
			case b.Type == "data" && len(b.Labels) == 2:
				m.data = append(m.data, &block{typ: b.Labels[0], name: b.Labels[1], body: b.Body, file: f.path})
			case b.Type == "module" && len(b.Labels) == 1:
				m.calls[b.Labels[0]] = b
			case b.Type == "output" && len(b.Labels) == 1:
				if a := b.Body.Attributes["value"]; a != nil {
					m.outputs[b.Labels[0]] = a.Expr
				}
			}
		}
	}
	return m, nil
}

func (r *reader) rootInputs(m *module, dir, varFile string) (map[string]cty.Value, error) {
	in := map[string]cty.Value{}
	paths := []string{filepath.Join(dir, "terraform.tfvars")}
	auto, _ := filepath.Glob(filepath.Join(dir, "*.auto.tfvars"))
	sort.Strings(auto)
	paths = append(paths, auto...)
	if varFile != "" {
		paths = append(paths, filepath.Join(dir, varFile))
	}
	for i, p := range paths {
		explicit := varFile != "" && i == len(paths)-1
		real, err := filepath.EvalSymlinks(p)
		if err != nil {
			if explicit {
				return nil, fmt.Errorf("variable file %s was not found", varFile)
			}
			continue
		}
		if !inside(r.root, real) {
			return nil, fmt.Errorf("variable file %s is outside the project folder", filepath.Base(p))
		}
		src, err := os.ReadFile(real)
		if err != nil {
			return nil, err
		}
		f, diags := hclparse.NewParser().ParseHCL(src, filepath.Base(p))
		if diags.HasErrors() {
			return nil, fmt.Errorf("variable file %s cannot be read", filepath.Base(p))
		}
		attrs, _ := f.Body.JustAttributes()
		for n, a := range attrs {
			v, d := a.Expr.Value(nil)
			if !d.HasErrors() {
				in[n] = v
			}
		}
	}
	return in, nil
}

// collectAttrNames gathers every attribute name read through a reference, such
// as "id" in aws_vpc.main.id, so that references can answer to it.
func collectAttrNames(body *hclsyntax.Body, into map[string]bool) {
	add := func(t hcl.Traversal) {
		for _, s := range t {
			if a, ok := s.(hcl.TraverseAttr); ok {
				into[a.Name] = true
			}
		}
	}
	_ = hclsyntax.VisitAll(body, func(n hclsyntax.Node) hcl.Diagnostics {
		switch e := n.(type) {
		case *hclsyntax.ScopeTraversalExpr:
			add(e.Traversal)
		case *hclsyntax.RelativeTraversalExpr:
			add(e.Traversal)
		}
		return nil
	})
}

func (m *module) scope() *hcl.EvalContext {
	vars := map[string]cty.Value{}
	for n, b := range m.vars {
		v, ok := m.inputs[n]
		if !ok {
			v = cty.DynamicVal
			if d := b.Body.Attributes["default"]; d != nil {
				if dv, diags := d.Expr.Value(nil); !diags.HasErrors() {
					v = dv
				}
			}
		}
		if s := b.Body.Attributes["sensitive"]; s != nil {
			if sv, d := s.Expr.Value(nil); !d.HasErrors() && sv.Type() == cty.Bool && sv.IsKnown() && !sv.IsNull() && sv.True() {
				v = v.Mark(sensitiveMark)
			}
		}
		vars[n] = v
	}
	root := map[string]cty.Value{
		"var":       cty.ObjectVal(vars),
		"local":     cty.ObjectVal(m.localV),
		"path":      cty.ObjectVal(map[string]cty.Value{"module": cty.StringVal("."), "root": cty.StringVal("."), "cwd": cty.StringVal(".")}),
		"terraform": cty.ObjectVal(map[string]cty.Value{"workspace": cty.StringVal("default")}),
		"tofu":      cty.ObjectVal(map[string]cty.Value{"workspace": cty.StringVal("default")}),
	}
	for t, byName := range m.resV {
		root[t] = cty.ObjectVal(byName)
	}
	data := map[string]map[string]cty.Value{}
	for _, d := range m.data {
		if data[d.typ] == nil {
			data[d.typ] = map[string]cty.Value{}
		}
		data[d.typ][d.name] = cty.DynamicVal
	}
	dataV := map[string]cty.Value{}
	for t, v := range data {
		dataV[t] = cty.ObjectVal(v)
	}
	root["data"] = cty.ObjectVal(dataV)
	mods := map[string]cty.Value{}
	for name, call := range m.calls {
		mods[name] = m.moduleValue(name, call)
	}
	root["module"] = cty.ObjectVal(mods)
	return &hcl.EvalContext{Variables: root, Functions: functions}
}

func (m *module) moduleValue(name string, call *hclsyntax.Block) cty.Value {
	kids, ok := m.children[name]
	if !ok {
		return cty.DynamicVal
	}
	one := func(c *module) cty.Value { return cty.ObjectVal(c.outV) }
	switch {
	case call.Body.Attributes["count"] != nil:
		var list []cty.Value
		for i := range len(kids) {
			if c := kids["["+strconv.Itoa(i)+"]"]; c != nil {
				list = append(list, one(c))
			}
		}
		return cty.TupleVal(list)
	case call.Body.Attributes["for_each"] != nil:
		obj := map[string]cty.Value{}
		for k, c := range kids {
			if s, err := strconv.Unquote(strings.Trim(k, "[]")); err == nil {
				obj[s] = one(c)
			}
		}
		return cty.ObjectVal(obj)
	}
	if c := kids[""]; c != nil {
		return one(c)
	}
	return cty.DynamicVal
}

type instance struct {
	suffix string
	vars   map[string]cty.Value
	key    string
}

// instances expands count and for_each. When the number cannot be known from
// the files, one instance stands for all of them and a note says so.
func (m *module) instances(address string, body *hclsyntax.Body, ctx *hcl.EvalContext) []instance {
	unknown := func() []instance {
		m.reader.note("%s: how many there are is only known when the project runs. One is shown.", address)
		return []instance{{suffix: "", vars: map[string]cty.Value{
			"count": cty.ObjectVal(map[string]cty.Value{"index": cty.UnknownVal(cty.Number)}),
			"each":  cty.ObjectVal(map[string]cty.Value{"key": cty.UnknownVal(cty.String), "value": cty.DynamicVal}),
		}}}
	}
	if a := body.Attributes["count"]; a != nil {
		v, d := a.Expr.Value(ctx)
		v, _ = v.UnmarkDeep()
		if d.HasErrors() || !v.IsKnown() || v.IsNull() || v.Type() != cty.Number {
			return unknown()
		}
		n, _ := v.AsBigFloat().Int64()
		if n > 5000 {
			return unknown()
		}
		var out []instance
		for i := range n {
			out = append(out, instance{suffix: fmt.Sprintf("[%d]", i),
				vars: map[string]cty.Value{"count": cty.ObjectVal(map[string]cty.Value{"index": cty.NumberIntVal(i)})}})
		}
		return out
	}
	if a := body.Attributes["for_each"]; a != nil {
		v, d := a.Expr.Value(ctx)
		v, _ = v.UnmarkDeep()
		if d.HasErrors() || !v.IsWhollyKnown() || v.IsNull() || !v.CanIterateElements() {
			return unknown()
		}
		var out []instance
		for it := v.ElementIterator(); it.Next(); {
			k, val := it.Element()
			if v.Type().IsSetType() {
				k = val
			}
			if k.Type() != cty.String {
				return unknown()
			}
			key := k.AsString()
			out = append(out, instance{suffix: "[" + strconv.Quote(key) + "]", key: key,
				vars: map[string]cty.Value{"each": cty.ObjectVal(map[string]cty.Value{"key": k, "value": val})}})
		}
		return out
	}
	return []instance{{}}
}

func child(ctx *hcl.EvalContext, vars map[string]cty.Value) *hcl.EvalContext {
	if len(vars) == 0 {
		return ctx
	}
	c := ctx.NewChild()
	c.Variables = vars
	return c
}

func value(e hclsyntax.Expression, ctx *hcl.EvalContext) cty.Value {
	v, diags := e.Value(ctx)
	if diags.HasErrors() || v == cty.NilVal {
		return cty.DynamicVal
	}
	return v
}

func (m *module) evaluate(depth int) {
	ctx := m.scope()
	for n, e := range m.locals {
		m.localV[n] = value(e, ctx)
	}
	ctx = m.scope()

	m.found = nil
	next := map[string]map[string]cty.Value{}
	for _, b := range m.res {
		address := m.prefix + b.typ + "." + b.name
		var list []cty.Value
		byKey := map[string]cty.Value{}
		insts := m.instances(address, b.body, ctx)
		for _, in := range insts {
			ictx := child(ctx, in.vars)
			r := Resource{Address: address + in.suffix, Type: b.typ, Name: b.name, File: b.file, Line: b.body.SrcRange.Start.Line}
			uses := map[string]bool{}
			r.Attrs = m.body(b.body, ictx, uses)
			for _, meta := range []string{"count", "for_each", "provider", "depends_on", "lifecycle", "provisioner", "connection"} {
				delete(r.Attrs, meta)
			}
			if a := b.body.Attributes["availability_zone"]; a != nil {
				if _, isUnknown := r.Attrs["availability_zone"].(Unknown); isUnknown {
					r.ZoneHint = zoneHint(a.Expr, ictx)
				}
			}
			delete(uses, r.Address)
			r.Uses = slices.Sorted(maps.Keys(uses))
			m.found = append(m.found, r)

			obj := map[string]cty.Value{}
			for n := range m.attrs {
				obj[n] = cty.StringVal(ref(r.Address, n))
			}
			for n, a := range b.body.Attributes {
				if !identifying[n] {
					obj[n] = value(a.Expr, ictx)
				}
			}
			for _, nb := range b.body.Blocks {
				obj[nb.Type] = cty.DynamicVal
			}
			list = append(list, cty.ObjectVal(obj))
			byKey[in.key] = cty.ObjectVal(obj)
		}
		var v cty.Value
		switch {
		case b.body.Attributes["count"] != nil && (len(insts) != 1 || insts[0].suffix != ""):
			v = cty.TupleVal(list)
		case b.body.Attributes["for_each"] != nil && (len(insts) != 1 || insts[0].suffix != ""):
			v = cty.ObjectVal(byKey)
		case b.body.Attributes["count"] != nil || b.body.Attributes["for_each"] != nil:
			v = cty.DynamicVal
		default:
			v = list[0]
		}
		if next[b.typ] == nil {
			next[b.typ] = map[string]cty.Value{}
		}
		next[b.typ][b.name] = v
	}
	m.resV = next

	ctx = m.scope()
	for name, call := range m.calls {
		m.evaluateCall(name, call, ctx, depth)
	}
	ctx = m.scope()
	for n, e := range m.outputs {
		m.outV[n] = value(e, ctx)
	}
}

func (m *module) evaluateCall(name string, call *hclsyntax.Block, ctx *hcl.EvalContext, depth int) {
	address := m.prefix + "module." + name
	src := cty.NilVal
	if a := call.Body.Attributes["source"]; a != nil {
		src = value(a.Expr, ctx)
	}
	local := src != cty.NilVal && src.Type() == cty.String && src.IsKnown() && !src.IsNull() && !src.IsMarked() &&
		(strings.HasPrefix(src.AsString(), "./") || strings.HasPrefix(src.AsString(), "../"))
	if !local {
		m.reader.note("%s comes from elsewhere. Its content appears after you trust the project.", address)
		return
	}
	if depth > 20 {
		m.reader.note("%s is nested too deeply to read.", address)
		return
	}
	kids := map[string]*module{}
	for _, in := range m.instances(address, call.Body, ctx) {
		c := m.children[name][in.suffix]
		if c == nil {
			var err error
			c, err = m.reader.load(filepath.Join(m.dir, filepath.FromSlash(src.AsString())), address+in.suffix+".")
			if err != nil {
				m.reader.note("%s could not be read: %v.", address, err)
				return
			}
		}
		ictx := child(ctx, in.vars)
		for n, a := range call.Body.Attributes {
			if _, declared := c.vars[n]; declared {
				c.inputs[n] = value(a.Expr, ictx)
			}
		}
		c.evaluate(depth + 1)
		kids[in.suffix] = c
	}
	m.children[name] = kids
}

func (m *module) collect() []Resource {
	out := slices.Clone(m.found)
	for _, kids := range m.children {
		for _, c := range kids {
			out = append(out, c.collect()...)
		}
	}
	return out
}

func (m *module) fingerprint() string {
	var b strings.Builder
	for _, r := range m.collect() {
		fmt.Fprintf(&b, "%s %v %v\n", r.Address, r.Uses, r.Attrs)
	}
	lines := strings.Split(b.String(), "\n")
	sort.Strings(lines)
	return strings.Join(lines, "\n")
}

// body turns a configuration body into plain values, expanding dynamic blocks.
func (m *module) body(b *hclsyntax.Body, ctx *hcl.EvalContext, uses map[string]bool) map[string]any {
	out := map[string]any{}
	for n, a := range b.Attributes {
		v := value(a.Expr, ctx)
		p := plain(v)
		collectRefs(p, uses)
		m.mentioned(a.Expr, v, uses)
		out[n] = p
	}
	add := func(typ string, v any) {
		list, _ := out[typ].([]any)
		out[typ] = append(list, v)
	}
	for _, nb := range b.Blocks {
		if nb.Type != "dynamic" || len(nb.Labels) != 1 {
			add(nb.Type, m.body(nb.Body, ctx, uses))
			continue
		}
		typ, iterator := nb.Labels[0], nb.Labels[0]
		if it := nb.Body.Attributes["iterator"]; it != nil {
			if kw := hcl.ExprAsKeyword(it.Expr); kw != "" {
				iterator = kw
			}
		}
		each := nb.Body.Attributes["for_each"]
		var content *hclsyntax.Body
		for _, c := range nb.Body.Blocks {
			if c.Type == "content" {
				content = c.Body
			}
		}
		if each == nil || content == nil {
			continue
		}
		v := value(each.Expr, ctx)
		m.mentioned(each.Expr, v, uses)
		v, _ = v.UnmarkDeep()
		if !v.IsKnown() || v.IsNull() || !v.CanIterateElements() {
			add(typ, Unknown{})
			continue
		}
		for it := v.ElementIterator(); it.Next(); {
			k, val := it.Element()
			if v.Type().IsSetType() {
				k = val
			}
			add(typ, m.body(content, child(ctx, map[string]cty.Value{
				iterator: cty.ObjectVal(map[string]cty.Value{"key": k, "value": val}),
			}), uses))
		}
	}
	return out
}

// mentioned records resources named by an expression whose value stayed unknown.
func (m *module) mentioned(e hclsyntax.Expression, v cty.Value, uses map[string]bool) {
	if raw, _ := v.UnmarkDeep(); raw.IsWhollyKnown() {
		return
	}
	for _, t := range e.Variables() {
		if len(t) < 2 {
			continue
		}
		name, ok := t[1].(hcl.TraverseAttr)
		if !ok {
			continue
		}
		prefix := m.prefix + t.RootName() + "." + name.Name
		for _, r := range m.found {
			if r.Address == prefix || strings.HasPrefix(r.Address, prefix+"[") {
				uses[r.Address] = true
			}
		}
	}
}

func collectRefs(v any, uses map[string]bool) {
	switch x := v.(type) {
	case string:
		for _, g := range refPattern.FindAllStringSubmatch(x, -1) {
			uses[g[1]] = true
		}
	case []any:
		for _, e := range x {
			collectRefs(e, uses)
		}
	case map[string]any:
		for _, e := range x {
			collectRefs(e, uses)
		}
	}
}

func plain(v cty.Value) any {
	if v.IsMarked() {
		return Unknown{} // sensitive: treated as if it had never been read
	}
	if !v.IsKnown() {
		return Unknown{}
	}
	if v.IsNull() {
		return nil
	}
	t := v.Type()
	switch {
	case t == cty.String:
		return v.AsString()
	case t == cty.Number:
		f := v.AsBigFloat()
		if f.IsInt() {
			i, _ := f.Int64()
			return float64(i)
		}
		x, _ := f.Float64()
		return x
	case t == cty.Bool:
		return v.True()
	case t.IsListType() || t.IsSetType() || t.IsTupleType():
		out := []any{}
		for it := v.ElementIterator(); it.Next(); {
			_, e := it.Element()
			out = append(out, plain(e))
		}
		return out
	case t.IsMapType() || t.IsObjectType():
		out := map[string]any{}
		for it := v.ElementIterator(); it.Next(); {
			k, e := it.Element()
			out[k.AsString()] = plain(e)
		}
		return out
	}
	return Unknown{}
}

// zoneHint names a zone by position, for the common
// data.aws_availability_zones.x.names[count.index].
func zoneHint(e hclsyntax.Expression, ctx *hcl.EvalContext) string {
	var key hclsyntax.Expression
	switch x := e.(type) {
	case *hclsyntax.IndexExpr:
		key = x.Key
	case *hclsyntax.FunctionCallExpr:
		if x.Name == "element" && len(x.Args) == 2 {
			key = x.Args[1]
		}
	case *hclsyntax.ScopeTraversalExpr:
		if i, ok := x.Traversal[len(x.Traversal)-1].(hcl.TraverseIndex); ok && i.Key.Type() == cty.Number {
			n, _ := i.Key.AsBigFloat().Int64()
			return fmt.Sprintf("Zone %d", n+1)
		}
	}
	if key == nil {
		return ""
	}
	if v := value(key, ctx); !v.IsMarked() && v.IsKnown() && !v.IsNull() && v.Type() == cty.Number {
		n, _ := v.AsBigFloat().Int64()
		return fmt.Sprintf("Zone %d", n+1)
	}
	return ""
}
