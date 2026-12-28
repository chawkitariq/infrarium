// Package opentofu reads OpenTofu and Terraform projects.
//
// The static reader never runs the tool, a provider or project code. It
// evaluates what can be known from the files alone and leaves the rest unknown.
package opentofu

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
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
	"github.com/zclconf/go-cty/cty/convert"
)

// Unknown stands for a value that only exists once the tool runs.
type Unknown struct{}

// Linked is a value that comes from other resources. Value is what is known of
// it, or Unknown.
type Linked struct {
	To    []string
	Value any
}

// origin marks a value with the resource it was read from. The mark follows the
// value through functions, conditions and modules.
type origin struct{ address string }

// Resource is one instance of a managed resource, with provider-neutral values.
type Resource struct {
	Address string
	Type    string
	Name    string
	Attrs   map[string]any
	// Uses lists addresses this resource mentions, including where the value is unknown.
	Uses []string
	// ZoneHint is set when the availability zone is picked by position from an unknown list.
	ZoneHint string
	// Region is where the provider was told to work, when the files say so.
	Region string
	// Account is set only for what was read from one.
	Account string
	// Real names what exists, once it was seen.
	Real string
	File string
	Line int

	// Set only by a comparison with what exists.
	Lifecycle string
	Observed  *time.Time
	Changing  map[string]bool
	Before    map[string]any // the shown values that the code would change
}

type StaticResult struct {
	Resources []Resource
	Notes     []string
	// Runs identifies what comparing would execute: providers, modules,
	// external programs and provisioners. Trust is given to exactly this.
	Runs string
}

const sensitiveMark = "sensitive"

// Reading one of these names from another resource means a secret, whatever the
// provider says.
var secretName = regexp.MustCompile(`(?i)password|passwd|secret|token|private_key|credential|connection_string`)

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
	setups  map[string]*hclsyntax.Body // provider blocks, by name or name.alias
	outputs map[string]hclsyntax.Expression
	hidden  map[string]bool // outputs declared sensitive
	attrs   map[string]bool
	above   []string // folders of the modules that contain this one

	regions  map[string]string // of each provider setup, own or received
	inputs   map[string]cty.Value
	localV   map[string]cty.Value
	resV     map[string]map[string]cty.Value // type -> name -> value
	outV     map[string]cty.Value
	children map[string]map[string]*module // call -> instance key -> module
	found    []Resource
}

type reader struct {
	root      string // nothing outside this folder is read
	workspace string
	fixed     map[string]bool // notes about files
	notes     map[string]bool // notes about values, made again by each pass
	files     map[string][]*file
	changed   bool
}

type file struct {
	path string
	src  []byte
	body *hclsyntax.Body
}

func newReader(root string) *reader {
	return &reader{root: root, workspace: "default", fixed: map[string]bool{}, notes: map[string]bool{}, files: map[string][]*file{}}
}

func (r *reader) note(format string, a ...any)     { r.notes[fmt.Sprintf(format, a...)] = true }
func (r *reader) fileNote(format string, a ...any) { r.fixed[fmt.Sprintf(format, a...)] = true }

const maxPasses = 60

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
	r := newReader(root)
	if b, err := os.ReadFile(filepath.Join(dir, ".terraform", "environment")); err == nil {
		if w := strings.TrimSpace(string(b)); w != "" && w != "default" {
			r.workspace = w
			r.fileNote("The workspace selected in this folder is %q.", w)
		}
	}
	m, err := r.load(dir, "", nil)
	if err != nil {
		return StaticResult{}, err
	}
	if m.inputs, err = r.rootInputs(m, dir, varFile); err != nil {
		return StaticResult{}, err
	}
	// Values depend on one another in any order, so evaluate until stable.
	for i := 0; ; i++ {
		r.changed, r.notes = false, map[string]bool{}
		m.evaluate()
		if !r.changed {
			break
		}
		if i == maxPasses {
			r.fileNote("Some values depend on one another in too long a chain. They may be incomplete.")
			break
		}
	}
	out := StaticResult{Resources: m.collect(), Runs: r.runs()}
	sort.Slice(out.Resources, func(i, j int) bool { return out.Resources[i].Address < out.Resources[j].Address })
	maps.Copy(r.notes, r.fixed)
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

func isJSONCode(name string) bool {
	return strings.HasSuffix(name, ".tf.json") || strings.HasSuffix(name, ".tofu.json")
}

const maxFile = 10 << 20

// readFile reads an ordinary file inside the project, following links that stay inside.
func (r *reader) readFile(path string) ([]byte, error) {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return nil, err
	}
	if !inside(r.root, real) {
		return nil, fmt.Errorf("%s is outside the project folder", filepath.Base(path))
	}
	info, err := os.Stat(real)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > maxFile {
		return nil, fmt.Errorf("%s is not an ordinary file, or is too large", filepath.Base(path))
	}
	return os.ReadFile(real)
}

// runs hashes the parts of the code that decide what a comparison executes.
func (r *reader) runs() string {
	var parts []string
	for _, files := range r.files {
		for _, f := range files {
			var walk func(b *hclsyntax.Body, within string)
			walk = func(b *hclsyntax.Body, within string) {
				for _, x := range b.Blocks {
					whole := x.Type == "terraform" || x.Type == "provider" || x.Type == "provisioner" || x.Type == "connection" ||
						(x.Type == "data" && len(x.Labels) == 2 && x.Labels[0] == "external")
					if whole {
						parts = append(parts, within+string(x.Range().SliceBytes(f.src)))
						continue
					}
					if x.Type == "module" {
						for _, n := range []string{"source", "version"} {
							if a := x.Body.Attributes[n]; a != nil {
								parts = append(parts, "module "+string(a.SrcRange.SliceBytes(f.src)))
							}
						}
					}
					walk(x.Body, x.Type)
				}
			}
			walk(f.body, "")
		}
	}
	sort.Strings(parts)
	h := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(h[:])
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
		if isJSONCode(n) {
			r.fileNote("%s uses the JSON syntax, which is not read yet.", n)
		}
		if e.IsDir() || !isCode(n) || (strings.HasSuffix(n, ".tf") && names[strings.TrimSuffix(n, ".tf")+".tofu"]) {
			continue
		}
		base := strings.TrimSuffix(strings.TrimSuffix(n, ".tf"), ".tofu")
		if base == "override" || strings.HasSuffix(base, "_override") {
			r.fileNote("%s changes other files in a way that is not read yet.", n)
			continue
		}
		path := filepath.Join(real, n)
		src, err := r.readFile(path)
		if err != nil {
			r.fileNote("%v, so it was not read.", err)
			continue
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
		files = append(files, &file{path: filepath.ToSlash(rel), src: src, body: f.Body.(*hclsyntax.Body)})
	}
	r.files[dir] = files
	return files, nil
}

func (r *reader) load(dir, prefix string, above []string) (*module, error) {
	files, err := r.parse(dir)
	if err != nil {
		return nil, err
	}
	m := &module{reader: r, prefix: prefix, dir: dir, above: append(slices.Clone(above), filepath.Clean(dir)),
		vars: map[string]*hclsyntax.Block{}, locals: map[string]hclsyntax.Expression{},
		calls: map[string]*hclsyntax.Block{}, setups: map[string]*hclsyntax.Body{}, outputs: map[string]hclsyntax.Expression{}, hidden: map[string]bool{},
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
			case b.Type == "provider" && len(b.Labels) == 1:
				name := b.Labels[0]
				if a := b.Body.Attributes["alias"]; a != nil {
					if v, _ := open(value(a.Expr, nil)); v.Type() == cty.String && v.IsKnown() && !v.IsNull() {
						name += "." + v.AsString()
					}
				}
				m.setups[name] = b.Body
			case b.Type == "output" && len(b.Labels) == 1:
				if a := b.Body.Attributes["value"]; a != nil {
					m.hidden[b.Labels[0]] = isTrue(b.Body.Attributes["sensitive"])
					m.outputs[b.Labels[0]] = a.Expr
				}
			}
		}
	}
	return m, nil
}

func (r *reader) rootInputs(m *module, dir, varFile string) (map[string]cty.Value, error) {
	in := map[string]cty.Value{}
	var paths, auto []string
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		switch n := e.Name(); {
		case n == "terraform.tfvars" || n == "terraform.tfvars.json":
			paths = append(paths, filepath.Join(dir, n)) // sorted, as the tool does
		case strings.HasSuffix(n, ".auto.tfvars") || strings.HasSuffix(n, ".auto.tfvars.json"):
			auto = append(auto, filepath.Join(dir, n))
		}
	}
	paths = append(paths, auto...)
	if varFile != "" {
		paths = append(paths, filepath.Join(dir, varFile))
	}
	for i, p := range paths {
		src, err := r.readFile(p)
		if err != nil {
			if varFile != "" && i == len(paths)-1 && errors.Is(err, os.ErrNotExist) {
				return nil, fmt.Errorf("variable file %s was not found", varFile)
			}
			return nil, fmt.Errorf("variable file: %w", err)
		}
		parse := hclparse.NewParser().ParseHCL
		if strings.HasSuffix(p, ".json") {
			parse = hclparse.NewParser().ParseJSON
		}
		f, diags := parse(src, filepath.Base(p))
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

func isTrue(a *hclsyntax.Attribute) bool {
	if a == nil {
		return false
	}
	v, d := a.Expr.Value(nil)
	return !d.HasErrors() && v.Type() == cty.Bool && v.IsKnown() && !v.IsNull() && !v.IsMarked() && v.True()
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
		if isTrue(b.Body.Attributes["sensitive"]) {
			v = v.Mark(sensitiveMark)
		}
		vars[n] = v
	}
	root := map[string]cty.Value{
		"var":       cty.ObjectVal(vars),
		"local":     cty.ObjectVal(m.localV),
		"path":      cty.ObjectVal(map[string]cty.Value{"module": cty.StringVal("."), "root": cty.StringVal("."), "cwd": cty.StringVal(".")}),
		"terraform": cty.ObjectVal(map[string]cty.Value{"workspace": cty.StringVal(m.reader.workspace)}),
		"tofu":      cty.ObjectVal(map[string]cty.Value{"workspace": cty.StringVal(m.reader.workspace)}),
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
		v, secret := open(v)
		if d.HasErrors() || secret || !v.IsKnown() || v.IsNull() {
			return unknown()
		}
		v, err := convert.Convert(v, cty.Number)
		if err != nil {
			return unknown()
		}
		n, _ := v.AsBigFloat().Int64()
		if n > maxInstances {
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
		// Only the keys must be known. Values keep their own marks.
		v, secret := open(v)
		if d.HasErrors() || secret || !v.IsKnown() || v.IsNull() || !v.CanIterateElements() {
			return unknown()
		}
		var out []instance
		for it := v.ElementIterator(); it.Next(); {
			k, val := it.Element()
			if v.Type().IsSetType() {
				k = val
			}
			k, secret := open(k)
			if secret || k.Type() != cty.String || !k.IsKnown() || k.IsNull() || len(out) >= maxInstances {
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

const maxInstances = 5000

// open removes the marks of a value, but not of what it contains, and says
// whether it was sensitive.
func open(v cty.Value) (cty.Value, bool) {
	secret := v.HasMark(sensitiveMark)
	v, _ = v.Unmark()
	return v, secret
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

// evaluateLocals works in order of dependency. Locals that depend on themselves
// stay unknown.
func (m *module) evaluateLocals() {
	old, ctx := m.localV, m.scope()
	m.localV = map[string]cty.Value{}
	started := map[string]bool{}
	var visit func(name string) cty.Value
	visit = func(name string) cty.Value {
		if v, done := m.localV[name]; done {
			return v
		}
		if started[name] {
			return cty.DynamicVal
		}
		started[name] = true
		needs := map[string]cty.Value{}
		for _, t := range m.locals[name].Variables() {
			if t.RootName() != "local" || len(t) < 2 {
				continue
			}
			if a, ok := t[1].(hcl.TraverseAttr); ok && m.locals[a.Name] != nil && needs[a.Name] == cty.NilVal {
				needs[a.Name] = visit(a.Name)
			}
		}
		v := value(m.locals[name], child(ctx, map[string]cty.Value{"local": cty.ObjectVal(needs)}))
		m.localV[name] = v
		return v
	}
	for _, n := range slices.Sorted(maps.Keys(m.locals)) {
		visit(n)
		m.compare(old[n], m.localV[n])
	}
}

// compare asks for another pass when a value is not what it was.
func (m *module) compare(old, now cty.Value) {
	if old == cty.NilVal || !old.RawEquals(now) {
		m.reader.changed = true
	}
}

func (m *module) evaluate() {
	m.evaluateLocals()
	ctx := m.scope()

	regions := maps.Clone(m.regions)
	if regions == nil {
		regions = map[string]string{}
	}
	for name, body := range m.setups {
		regions[name] = ""
		if a := body.Attributes["region"]; a != nil {
			if v, secret := open(value(a.Expr, ctx)); !secret && v.Type() == cty.String && v.IsKnown() && !v.IsNull() {
				regions[name] = v.AsString()
			}
		}
	}

	m.found = nil
	next := map[string]map[string]cty.Value{}
	for _, b := range m.res {
		address := m.prefix + b.typ + "." + b.name
		var list []cty.Value
		byKey := map[string]cty.Value{}
		insts := m.instances(address, b.body, ctx)
		setup, _, _ := strings.Cut(b.typ, "_")
		if a := b.body.Attributes["provider"]; a != nil {
			setup = setupName(a.Expr)
		}
		for _, in := range insts {
			ictx := child(ctx, in.vars)
			r := Resource{Address: address + in.suffix, Type: b.typ, Name: b.name, Region: regions[setup], File: b.file, Line: b.body.SrcRange.Start.Line}
			uses := map[string]bool{}
			r.Attrs = m.body(b.body, ictx, uses)
			for _, meta := range []string{"count", "for_each", "provider", "depends_on", "lifecycle", "provisioner", "connection"} {
				delete(r.Attrs, meta)
			}
			if a := b.body.Attributes["availability_zone"]; a != nil {
				if _, isUnknown := bare(r.Attrs["availability_zone"]).(Unknown); isUnknown {
					r.ZoneHint = zoneHint(a.Expr, ictx)
				}
			}
			delete(uses, r.Address)
			r.Uses = slices.Sorted(maps.Keys(uses))
			m.found = append(m.found, r)

			obj := map[string]cty.Value{}
			for n := range m.attrs {
				obj[n] = cty.DynamicVal
			}
			obj["id"], obj["arn"] = cty.UnknownVal(cty.String), cty.UnknownVal(cty.String)
			for n, a := range b.body.Attributes {
				obj[n] = value(a.Expr, ictx)
			}
			for _, nb := range b.body.Blocks {
				obj[nb.Type] = cty.DynamicVal
			}
			for n, v := range obj {
				v = v.Mark(origin{r.Address})
				if secretName.MatchString(n) {
					v = v.Mark(sensitiveMark)
				}
				obj[n] = v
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
		m.compare(m.resV[b.typ][b.name], v)
	}
	m.resV = next

	ctx = m.scope()
	for name, call := range m.calls {
		m.evaluateCall(name, call, ctx, regions)
	}
	ctx = m.scope()
	for n, e := range m.outputs {
		v := value(e, ctx)
		if m.hidden[n] {
			v = v.Mark(sensitiveMark)
		}
		m.compare(m.outV[n], v)
		m.outV[n] = v
	}
}

func (m *module) evaluateCall(name string, call *hclsyntax.Block, ctx *hcl.EvalContext, regions map[string]string) {
	address := m.prefix + "module." + name
	src := cty.NilVal
	if a := call.Body.Attributes["source"]; a != nil {
		src, _ = open(value(a.Expr, ctx))
	}
	local := src != cty.NilVal && src.Type() == cty.String && src.IsKnown() && !src.IsNull() &&
		(strings.HasPrefix(src.AsString(), "./") || strings.HasPrefix(src.AsString(), "../"))
	if !local {
		m.reader.note("%s comes from elsewhere. Its content appears after you trust the project.", address)
		return
	}
	dir := filepath.Join(m.dir, filepath.FromSlash(src.AsString()))
	if slices.Contains(m.above, dir) {
		m.reader.note("%s contains itself, so it was not read.", address)
		return
	}
	// A module receives the plain setups, and the ones it is given by name.
	given := map[string]string{}
	for name, region := range regions {
		if !strings.Contains(name, ".") {
			given[name] = region
		}
	}
	if a := call.Body.Attributes["providers"]; a != nil {
		if o, ok := a.Expr.(*hclsyntax.ObjectConsExpr); ok {
			for _, item := range o.Items {
				key := item.KeyExpr
				if k, ok := key.(*hclsyntax.ObjectConsKeyExpr); ok {
					key = k.Wrapped
				}
				given[setupName(key)] = regions[setupName(item.ValueExpr)]
			}
		}
	}
	kids := map[string]*module{}
	for _, in := range m.instances(address, call.Body, ctx) {
		c := m.children[name][in.suffix]
		if c == nil {
			var err error
			c, err = m.reader.load(dir, address+in.suffix+".", m.above)
			if err != nil {
				m.reader.note("%s could not be read: %v.", address, err)
				return
			}
		}
		ictx := child(ctx, in.vars)
		for n, a := range call.Body.Attributes {
			if _, declared := c.vars[n]; declared {
				v := value(a.Expr, ictx)
				m.compare(c.inputs[n], v)
				c.inputs[n] = v
			}
		}
		c.regions = given
		c.evaluate()
		kids[in.suffix] = c
	}
	m.children[name] = kids
}

// setupName reads a mention of a provider setup, such as aws or aws.paris.
func setupName(e hclsyntax.Expression) string {
	t, d := hcl.AbsTraversalForExpr(e)
	if d.HasErrors() {
		return ""
	}
	name := t.RootName()
	if len(t) > 1 {
		if a, ok := t[1].(hcl.TraverseAttr); ok {
			name += "." + a.Name
		}
	}
	return name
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
		v, secret := open(v)
		if secret || !v.IsKnown() || v.IsNull() || !v.CanIterateElements() {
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
	case Linked:
		for _, a := range x.To {
			uses[a] = true
		}
		collectRefs(x.Value, uses)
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

// bare returns the value without the resources it came from.
func bare(v any) any {
	if l, ok := v.(Linked); ok {
		return l.Value
	}
	return v
}

func plain(v cty.Value) any {
	v, marks := v.Unmark()
	var to []string
	for k := range marks {
		if o, ok := k.(origin); ok {
			to = append(to, o.address)
		}
	}
	var out any = Unknown{} // sensitive: treated as if it had never been read
	if _, secret := marks[sensitiveMark]; !secret {
		out = plainValue(v)
	}
	if len(to) == 0 {
		return out
	}
	slices.Sort(to)
	return Linked{To: to, Value: out}
}

func plainValue(v cty.Value) any {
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
	if v, secret := open(value(key, ctx)); !secret && v.IsKnown() && !v.IsNull() && v.Type() == cty.Number {
		n, _ := v.AsBigFloat().Int64()
		return fmt.Sprintf("Zone %d", n+1)
	}
	return ""
}
