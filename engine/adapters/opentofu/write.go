package opentofu

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/hashicorp/hcl/v2"
	"github.com/hashicorp/hcl/v2/hclsyntax"
	"github.com/hashicorp/hcl/v2/hclwrite"
	tfjson "github.com/hashicorp/terraform-json"
	"github.com/zclconf/go-cty/cty"
	"github.com/zclconf/go-cty/cty/function"
	"github.com/zclconf/go-cty/cty/function/stdlib"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// WriteOptions says what to put in code, and how to reach it. Things come from
// the last reading of one account.
type WriteOptions struct {
	Provider, Account string
	Things            []model.Thing
	Variables         []string // that select the sign-in
	WorkDir           string   // private folder of the engine
}

// File is one file of the code that was written.
type File struct{ Name, Text string }

// Left is what stays seen only, with the reason.
type Left struct{ ID, Name, Why string }

// Draft is code for what exists, and what the tool's own plan says of it.
type Draft struct {
	Files  []File
	IDs    []string // of the things that are in it
	Left   []Left
	Hidden []string // values that were kept out of it, such as "aws_lambda_function.x: environment"
	At     time.Time
	// Imports counts what the plan attaches. A draft is only given when the plan
	// creates, changes and destroys nothing.
	Imports int
	Graph   model.Graph // what the code describes, compared with what exists
}

// Why a thing is left out. The words of a provider can quote a value, so they
// are not repeated.
const (
	WhyNoImport = "this kind cannot be put in code yet"
	WhyUnread   = "the tool could not read it"
	WhyRefused  = "the tool refuses the code of it"
	WhyChanges  = "its code would change something"
	WhyOwned    = "a group makes and removes it by itself"
	WhyAgain    = "it was read by an older version, so read the account again"
)

var ErrNothing = errors.New("nothing of this account can be put in code yet")

// writable lists what the code is written of, and in which file. A thing only
// refers to those above it, so that references never go in a circle.
var writable = []struct{ typ, file string }{
	{"aws_vpc", "network"}, {"aws_internet_gateway", "network"}, {"aws_subnet", "network"}, {"aws_security_group", "access"}, {"aws_nat_gateway", "network"},
	{"aws_route_table", "network"}, {"aws_route_table_association", "network"},
	{"aws_lb", "balancers"}, {"aws_lb_target_group", "balancers"}, {"aws_lb_listener", "balancers"},
	{"aws_instance", "servers"}, {"aws_ebs_volume", "servers"}, {"aws_volume_attachment", "servers"}, {"aws_eip", "servers"}, {"aws_autoscaling_group", "servers"},
	{"aws_rds_cluster", "data"}, {"aws_rds_cluster_instance", "data"}, {"aws_db_instance", "data"}, {"aws_elasticache_cluster", "data"}, {"aws_dynamodb_table", "data"},
	{"aws_s3_bucket", "data"}, {"aws_efs_file_system", "data"},
	{"aws_sqs_queue", "services"}, {"aws_sns_topic", "services"}, {"aws_ecr_repository", "services"}, {"aws_lambda_function", "services"}, {"aws_apigatewayv2_api", "services"},
	{"aws_ecs_cluster", "services"}, {"aws_ecs_service", "services"}, {"aws_eks_cluster", "services"},
	{"aws_route53_zone", "domains"}, {"aws_cloudfront_distribution", "domains"},
}

func rank(typ string) int {
	return slices.IndexFunc(writable, func(w struct{ typ, file string }) bool { return w.typ == typ })
}

var (
	// The provider repeats these, or they are another way to say the same.
	repeated = []string{"tags_all", "volume_tags", "primary_network_interface", "availability_zone_id", "name_prefix", "bucket_prefix", "identifier_prefix", "cluster_identifier_prefix", "code_sha256", "source_code_hash"}
	// These often hold a secret that nothing marks as one.
	private = regexp.MustCompile(`(?i)^(user_data|user_data_base64|environment|secret_string|custom_header|.*(password|private_key|secret|token|auth_key).*)$`)
	// The setting of a server that asks for a token is not a token.
	harmless = []string{"http_tokens"}
	// These move by themselves, so code must not bring them back.
	moving = map[string]string{"aws_autoscaling_group": "desired_capacity", "aws_ecs_service": "desired_count"}
	// Losing one of these loses data, so its code refuses to remove it.
	precious = []string{"aws_rds_cluster", "aws_rds_cluster_instance", "aws_db_instance", "aws_elasticache_cluster", "aws_dynamodb_table", "aws_s3_bucket", "aws_efs_file_system", "aws_ebs_volume"}
	// A list of these is written as blocks, so that what is empty can be left out.
	asBlocks = []string{"route", "ingress", "egress"}
	badLabel = regexp.MustCompile(`[^a-z0-9_]+`)
)

// piece is one resource while its code is being corrected.
type piece struct {
	thing       model.Thing
	label, file string
	from        string // what the tool imports
	body        *hclsyntax.Body
	src         []byte
	whole, cut  map[string]bool // names to write in full, or not at all
	ignored     map[string]bool // names whose value stays as it is, without being said
	why         string
}

func holdsSecret(n string) bool { return private.MatchString(n) && !slices.Contains(harmless, n) }

// hide keeps out every value that holds a secret, at any depth. The tool can
// only ignore a value as a whole, so the whole is kept out.
func (p *piece) hide() {
	if n := moving[p.thing.Type]; n != "" {
		p.ignored[n] = true
	}
	var holds func(v cty.Value) bool
	holds = func(v cty.Value) bool {
		if v.IsNull() || !v.CanIterateElements() {
			return false
		}
		for it := v.ElementIterator(); it.Next(); {
			k, x := it.Element()
			if k.Type() == cty.String && k.IsKnown() && holdsSecret(k.AsString()) && !empty(x) || holds(x) {
				return true
			}
		}
		return false
	}
	attributes := func(b *hclsyntax.Body, found func(name string)) {
		for n, a := range b.Attributes {
			if v, diags := a.Expr.Value(literal); !diags.HasErrors() && (holdsSecret(n) && !empty(v) || holds(v)) {
				found(n)
			}
		}
	}
	var inside func(b *hclsyntax.Body) bool
	inside = func(b *hclsyntax.Body) (yes bool) {
		attributes(b, func(string) { yes = true })
		for _, x := range b.Blocks {
			yes = yes || holdsSecret(x.Type) || inside(x.Body)
		}
		return yes
	}
	attributes(p.body, func(n string) { p.ignored[n] = true })
	for _, x := range p.body.Blocks {
		if holdsSecret(x.Type) || inside(x.Body) {
			p.ignored[x.Type] = true
		}
	}
}

func (p *piece) address() string { return p.thing.Type + "." + p.label }

func label(name string) string {
	s := strings.Trim(badLabel.ReplaceAllString(strings.ToLower(name), "_"), "_")
	if s == "" || s[0] >= '0' && s[0] <= '9' {
		s = "r_" + s
	}
	return s
}

func pieces(o WriteOptions) (list []*piece, left []Left) {
	used := map[string]bool{}
	for _, t := range o.Things {
		if t.ID == InternetID {
			continue
		}
		i := rank(t.Type)
		if i < 0 || t.Import == "" || t.MadeBy != "" {
			why := WhyNoImport
			if i >= 0 {
				why = WhyAgain
			}
			if t.MadeBy != "" {
				why = WhyOwned
			}
			left = append(left, Left{t.ID, t.Name, why})
			continue
		}
		name := t.Name
		if strings.HasPrefix(strings.ToLower(name), "arn:") || unique.MatchString(strings.ToLower(name)) {
			name = strings.TrimPrefix(t.Type, "aws_") // an identifier says nothing
		}
		p := &piece{thing: t, label: label(name), file: writable[i].file, from: t.Import, whole: map[string]bool{}, cut: map[string]bool{}, ignored: map[string]bool{}}
		for n, base := 2, p.label; used[p.address()]; n++ {
			p.label = fmt.Sprintf("%s_%d", base, n)
		}
		used[p.address()] = true
		list = append(list, p)
	}
	slices.SortStableFunc(list, func(a, b *piece) int { return cmp.Compare(rank(a.thing.Type), rank(b.thing.Type)) })
	return list, left
}

// Write asks the tool to describe what exists, makes that readable, and has the
// tool plan it until the plan holds imports only. What cannot get there is left
// out, so what is given back is always proven. Nothing is ever applied.
func Write(ctx context.Context, o WriteOptions) (Draft, error) {
	list, left := pieces(o)
	if o.Provider != "aws" || len(list) == 0 {
		return Draft{Left: left}, ErrNothing
	}
	bin, err := FindTool("opentofu")
	if err != nil {
		return Draft{}, err
	}
	w, err := newWorkshop(o.WorkDir, bin, o.Variables)
	if err != nil {
		return Draft{}, err
	}
	defer w.close()
	region := ""
	count := map[string]int{}
	for _, p := range list {
		if in := regionOf(p.thing.ID); in != "" {
			if count[in]++; region == "" || count[in] > count[region] {
				region = in
			}
		}
	}
	main := File{"main.tf", mainFile(o.Account, cmp.Or(region, "us-east-1"))}
	if err := w.put([]File{main, {"imports.tf", imports(list)}}); err != nil {
		return Draft{}, err
	}
	if _, err := w.run(ctx, "Preparing the project", "init", "-input=false", "-no-color"); err != nil {
		return Draft{}, err
	}
	// The tool writes a first version, always with mistakes: it says so itself.
	first := filepath.Join(w.dir, "generated.tf")
	_, _ = w.run(ctx, "Writing", "plan", "-input=false", "-no-color", "-lock=false", "-generate-config-out="+first)
	if ctx.Err() != nil {
		return Draft{}, errors.New("writing the code took too long and was stopped")
	}
	src, err := os.ReadFile(first)
	if err != nil {
		return Draft{}, errors.New("the tool could not read this account")
	}
	_ = os.Remove(first)
	parsed, diags := hclsyntax.ParseConfig(src, "generated.tf", hcl.InitialPos)
	if diags.HasErrors() {
		return Draft{}, errors.New("the tool wrote code that cannot be read")
	}
	bodies := map[string]*hclsyntax.Body{}
	for _, b := range parsed.Body.(*hclsyntax.Body).Blocks {
		if len(b.Labels) == 2 {
			bodies[b.Labels[0]+"."+b.Labels[1]] = b.Body
		}
	}
	drop := func(p *piece, why string) {
		p.why = why
		left = append(left, Left{p.thing.ID, p.thing.Name, why})
	}
	for _, p := range list {
		if p.body, p.src = bodies[p.address()], src; p.body == nil {
			drop(p, WhyUnread)
		}
		for _, x := range repeated {
			p.cut[x] = true
		}
		if p.body != nil {
			p.hide()
		}
	}
	keep := func() {
		list = slices.DeleteFunc(list, func(p *piece) bool { return p.why != "" })
	}
	keep()
	for round := 0; len(list) > 0; round++ {
		files := render(list, region)
		if err := w.put(append([]File{main, {"imports.tf", imports(list)}}, files...)); err != nil {
			return Draft{}, err
		}
		problems, plan, err := w.plan(ctx)
		if err != nil {
			return Draft{}, err
		}
		if len(problems) > 0 {
			// After enough corrections, what still has a mistake is left out.
			if !correct(list, files, problems, round < 10) {
				return Draft{}, errors.New("the tool could not check the code of this account")
			}
			for _, p := range list {
				if p.why != "" {
					drop(p, p.why)
				}
			}
			keep()
			continue
		}
		d := Draft{Left: left, At: time.Now().UTC()}
		settled := true
		seen := map[string]bool{}
		for _, c := range plan.ResourceChanges {
			i := slices.IndexFunc(list, func(p *piece) bool { return p.address() == c.Address })
			if i < 0 || c.Change == nil {
				return Draft{}, errors.New("the tool planned something that was not asked")
			}
			p, a := list[i], c.Change.Actions
			seen[c.Address] = true
			if a.NoOp() && c.Change.Importing != nil {
				d.Imports++
				continue
			}
			settled = false
			if !a.Update() || round >= 10 || !p.settle(c.Change) {
				drop(p, WhyChanges)
			}
		}
		for _, p := range list {
			if !seen[p.address()] {
				settled = false
				drop(p, WhyUnread)
			}
		}
		if !settled {
			keep()
			continue
		}
		d.Left = left
		d.Files = append([]File{main}, files...)
		d.Files = append(d.Files, File{"imports.tf", imports(list)}, File{".gitignore", ignoreFile})
		if lock, err := os.ReadFile(filepath.Join(w.dir, ".terraform.lock.hcl")); err == nil {
			d.Files = append(d.Files, File{".terraform.lock.hcl", string(lock)})
		}
		for _, p := range list {
			d.IDs = append(d.IDs, p.thing.ID)
			for n := range p.ignored {
				d.Hidden = append(d.Hidden, p.address()+": "+n)
			}
		}
		slices.Sort(d.Hidden)
		static, err := ReadStatic(w.dir, w.dir, "")
		if err != nil {
			return Draft{}, err
		}
		merged, notes := merge(static.Resources, plan, d.At)
		d.Graph = BuildGraph(merged, notes)
		d.Graph.ComparedAt = &d.At
		return d, nil
	}
	return Draft{Left: left}, ErrNothing
}

func regionOf(id string) string {
	i := strings.LastIndex(id, "@")
	if i < 0 {
		return ""
	}
	return id[i+1:]
}

const ignoreFile = `# The state may hold secrets. It never goes in Git.
.terraform/
*.tfstate
*.tfstate.*
*.tfplan
`

func mainFile(account, region string) string {
	return fmt.Sprintf(`terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

# This code can only reach this account. Which sign-in opens it stays on your computer.
provider "aws" {
  region              = %q
  allowed_account_ids = [%q]
}
`, region, account)
}

// Save puts the code in a new or empty folder, or one where it already is, and
// in a new Git history unless that folder belongs to one. It says whether the
// code is in a history that it made.
func Save(ctx context.Context, files []File, dir string) (bool, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false, ErrFolder
	}
	there, err := os.ReadDir(dir)
	if err != nil {
		return false, ErrFolder
	}
	for _, x := range there {
		i := slices.IndexFunc(files, func(f File) bool { return f.Name == x.Name() })
		if x.Name() == ".git" && len(there) > 1 {
			continue
		}
		if i < 0 {
			return false, ErrFolder
		}
		if b, err := os.ReadFile(filepath.Join(dir, x.Name())); err != nil || string(b) != files[i].Text {
			return false, ErrFolder
		}
	}
	if len(there) > len(files) {
		return true, nil // an earlier try stopped after this
	}
	for _, f := range files {
		if err := os.WriteFile(filepath.Join(dir, f.Name), []byte(f.Text), 0o644); err != nil {
			return false, ErrFolder
		}
	}
	git := func(args ...string) error {
		p, err := exec.LookPath("git")
		if err != nil {
			return err
		}
		cmd := exec.CommandContext(ctx, p, args...)
		cmd.Dir, cmd.Env = dir, append(environment(nil), "GIT_TERMINAL_PROMPT=0")
		return cmd.Run()
	}
	if git("rev-parse", "--git-dir") == nil || git("init", "-q") != nil || git("add", "-A") != nil {
		return false, nil
	}
	say := []string{"commit", "-q", "--no-verify", "--no-gpg-sign", "-m", "Write the code of what exists. Nothing real changes"}
	if git(say...) == nil {
		return true, nil
	}
	// Git does not know the person yet.
	return git(append([]string{"-c", "user.name=Infrarium", "-c", "user.email=infrarium@localhost"}, say...)...) == nil, nil
}

var ErrFolder = errors.New("choose a new or an empty folder")

func imports(list []*piece) string {
	f := hclwrite.NewEmptyFile()
	f.Body().AppendUnstructuredTokens(comment("# These attach what already exists to this code. Nothing is created.\n"))
	for _, p := range list {
		b := f.Body().AppendNewBlock("import", nil).Body()
		b.SetAttributeTraversal("to", hcl.Traversal{hcl.TraverseRoot{Name: p.thing.Type}, hcl.TraverseAttr{Name: p.label}})
		id := p.from
		if in := regionOf(p.thing.ID); in != "" {
			id += "@" + in
		}
		b.SetAttributeValue("id", cty.StringVal(id))
	}
	return string(f.Bytes())
}

func comment(s string) hclwrite.Tokens {
	return hclwrite.Tokens{{Type: hclsyntax.TokenComment, Bytes: []byte(s)}}
}

// render writes the code of every piece, in files named after what they hold.
func render(list []*piece, region string) []File {
	refs := map[string]*piece{} // by the identifiers that others use
	for _, p := range list {
		for _, x := range []string{p.from, strings.TrimPrefix(p.thing.Real, p.thing.Type+"/")} {
			if unique.MatchString(x) || strings.HasPrefix(x, "arn:") {
				refs[x] = p
			}
		}
	}
	var files []File
	for _, w := range writable {
		if !slices.ContainsFunc(files, func(f File) bool { return f.Name == w.file+".tf" }) {
			files = append(files, File{Name: w.file + ".tf"})
		}
	}
	for _, p := range list {
		var b bytes.Buffer
		fmt.Fprintf(&b, "resource %q %q {\n", p.thing.Type, p.label)
		p.write(&b, p.body, "", region, refs)
		if c := content[p.thing.Type]; p.ignored[c[0]] {
			fmt.Fprintf(&b, "%s = %q\n", c[0], c[1])
		}
		if slices.Contains(precious, p.thing.Type) {
			b.WriteString("lifecycle {\n# It holds data. Take this line out only to remove it on purpose.\nprevent_destroy = true\n")
		} else if len(p.ignored) > 0 {
			b.WriteString("lifecycle {\n")
		}
		if len(p.ignored) > 0 {
			var names []string
			for n := range p.ignored {
				names = append(names, n)
			}
			slices.Sort(names)
			fmt.Fprintf(&b, "# Kept as it is, and not written here: it may hold a secret, move by itself, or be known only by the provider.\nignore_changes = [%s]\n", strings.Join(names, ", "))
		}
		if len(p.ignored) > 0 || slices.Contains(precious, p.thing.Type) {
			b.WriteString("}\n")
		}
		b.WriteString("}\n\n")
		i := slices.IndexFunc(files, func(f File) bool { return f.Name == p.file+".tf" })
		files[i].Text += b.String()
	}
	files = slices.DeleteFunc(files, func(f File) bool { return f.Text == "" })
	for i := range files {
		files[i].Text = strings.TrimRight(string(hclwrite.Format([]byte(files[i].Text))), "\n") + "\n"
	}
	return files
}

var literal = &hcl.EvalContext{Functions: map[string]function.Function{"jsonencode": stdlib.JSONEncodeFunc}}

func (p *piece) write(b *bytes.Buffer, body *hclsyntax.Body, path, region string, refs map[string]*piece) {
	names := []string{}
	for n := range body.Attributes {
		names = append(names, n)
	}
	first := func(n string) int { return slices.Index([]string{"name", "identifier", "bucket", "function_name"}, n) }
	slices.SortFunc(names, func(x, y string) int { return cmp.Or(-cmp.Compare(first(x), first(y)), cmp.Compare(x, y)) })
	for _, n := range names {
		at := path + n
		top, _, _ := strings.Cut(at, "/")
		if p.cut[at] || p.ignored[top] || holdsSecret(n) {
			continue
		}
		a := body.Attributes[n]
		v, diags := a.Expr.Value(literal)
		if diags.HasErrors() || v.IsNull() || path == "" && n == "region" && v.RawEquals(cty.StringVal(region)) {
			continue
		}
		if !p.whole[top] && empty(v) {
			continue
		}
		if slices.Contains(asBlocks, n) && v.CanIterateElements() && v.LengthInt() > 0 {
			for it := v.ElementIterator(); it.Next(); {
				_, e := it.Element()
				if !e.Type().IsObjectType() {
					continue
				}
				fmt.Fprintf(b, "%s {\n", n)
				for _, k := range slices.Sorted(keys(e.Type().AttributeTypes())) {
					if x := e.GetAttr(k); (!empty(x) || !x.IsNull() && x.Type() == cty.Number) && !p.cut[at+"/"+k] {
						fmt.Fprintf(b, "%s = %s\n", k, p.refer(string(hclwrite.TokensForValue(x).Bytes()), refs))
					}
				}
				b.WriteString("}\n")
			}
			continue
		}
		fmt.Fprintf(b, "%s = %s\n", n, p.refer(string(a.Expr.Range().SliceBytes(p.src)), refs))
	}
	for _, x := range body.Blocks {
		at := path + x.Type
		top, _, _ := strings.Cut(at, "/")
		if p.cut[at] || p.ignored[top] || holdsSecret(x.Type) {
			continue
		}
		var inner bytes.Buffer
		p.write(&inner, x.Body, at+"/", region, refs)
		if inner.Len() == 0 && !p.whole[top] {
			continue
		}
		b.WriteString(x.Type)
		for _, l := range x.Labels {
			fmt.Fprintf(b, " %q", l)
		}
		fmt.Fprintf(b, " {\n%s}\n", inner.String())
	}
}

func keys[V any](m map[string]V) func(func(string) bool) {
	return func(yield func(string) bool) {
		for k := range m {
			if !yield(k) {
				return
			}
		}
	}
}

// refer names what is also in this code, instead of repeating its identifier.
func (p *piece) refer(text string, refs map[string]*piece) string {
	tokens, diags := hclsyntax.LexExpression([]byte(text), "", hcl.Pos{Line: 1, Column: 1})
	if diags.HasErrors() {
		return text
	}
	var b strings.Builder
	done := 0
	for i := 0; i+3 < len(tokens); i++ {
		if tokens[i].Type != hclsyntax.TokenOQuote || tokens[i+1].Type != hclsyntax.TokenQuotedLit || tokens[i+2].Type != hclsyntax.TokenCQuote {
			continue
		}
		if next := tokens[i+3].Type; next == hclsyntax.TokenEqual || next == hclsyntax.TokenColon {
			continue // the name of a value, not a value
		}
		x := string(tokens[i+1].Bytes)
		to := refs[x]
		if to == nil || rank(to.thing.Type) >= rank(p.thing.Type) {
			continue
		}
		b.WriteString(text[done:tokens[i].Range.Start.Byte] + to.address())
		if strings.HasPrefix(x, "arn:") {
			b.WriteString(".arn")
		} else {
			b.WriteString(".id")
		}
		done = tokens[i+2].Range.End.Byte
	}
	return b.String() + text[done:]
}

func empty(v cty.Value) bool {
	switch t := v.Type(); {
	case v.IsNull() || !v.IsKnown():
		return true
	case t == cty.String:
		return v.AsString() == ""
	case t == cty.Bool:
		return v.False()
	case t == cty.Number:
		return v.RawEquals(cty.Zero)
	case v.CanIterateElements():
		return v.LengthInt() == 0
	}
	return false
}

// mistake is one thing that the tool refuses.
type mistake struct {
	Severity, Summary, Detail, Address string
	Range                              *struct {
		Filename string
		Start    struct{ Line int }
	}
}

// Several names for the same thing: one is enough.
var either = regexp.MustCompile("only one of `([a-z0-9_,]+)`|conflicts with ([a-z0-9_]+)")

// Content that no provider gives back, so it is not in the code. The value only
// lets the tool read the rest, and is never used.
var content = map[string][2]string{"aws_lambda_function": {"filename", "not-managed-here.zip"}}

var argument = regexp.MustCompile(`"([a-z][a-z0-9_]*)"`)

// correct changes what the tool pointed at. It says false when it pointed at
// nothing that can be corrected.
func correct(list []*piece, files []File, all []mistake, again bool) bool {
	did := false
	now := map[string]bool{} // what this very call left out
	for _, m := range all {
		var p *piece
		path := ""
		if m.Range != nil {
			p, path = pointed(list, files, m.Range.Filename, m.Range.Start.Line)
		}
		if p == nil {
			if i := slices.IndexFunc(list, func(p *piece) bool { return p.address() == m.Address }); i >= 0 {
				p = list[i]
			}
		}
		if p == nil && m.Range != nil && m.Range.Filename == "imports.tf" { // it no longer exists, or may not be read
			for _, x := range list {
				if lines := strings.Split(imports(list), "\n"); m.Range.Start.Line <= len(lines) && strings.Contains(strings.Join(lines[max(0, m.Range.Start.Line-2):min(len(lines), m.Range.Start.Line+2)], "\n"), " = "+x.address()+"\n") {
					x.why, did = WhyUnread, true
				}
			}
			continue
		}
		if p == nil || p.why != "" {
			continue
		}
		did = true
		if !again {
			p.why = WhyRefused
			continue
		}
		missing := strings.Contains(m.Summary+m.Detail, "is required")
		name := ""
		if x := argument.FindStringSubmatch(m.Detail + m.Summary); x != nil {
			name = x[1]
		}
		top, _, _ := strings.Cut(path, "/")
		if x := either.FindStringSubmatch(m.Detail); x != nil {
			some := strings.Split(x[1]+x[2], ",")
			if slices.ContainsFunc(some, func(n string) bool { return now[p.address()+" "+n] }) {
				continue // the other one was just left out
			}
			if i := slices.IndexFunc(some, func(n string) bool { return !p.cut[n] }); len(some) > 1 && i >= 0 {
				p.cut[some[i]], now[p.address()+" "+some[i]] = true, true
				continue
			}
		}
		if c, there := content[p.thing.Type]; there && strings.Contains(m.Detail, "`"+c[0]) && strings.Contains(m.Detail, "must be specified") && !p.ignored[c[0]] {
			p.ignored[c[0]] = true
			continue
		}
		switch {
		case missing && !p.whole[cmp.Or(top, name)] && cmp.Or(top, name) != "":
			p.whole[cmp.Or(top, name)] = true
		case !missing && path != "" && !p.cut[path]:
			p.cut[path], now[p.address()+" "+path] = true, true
		case !missing && path == "" && name != "" && !p.cut[name]:
			p.cut[name], now[p.address()+" "+name] = true, true
		default:
			p.why = WhyRefused
		}
	}
	return did
}

// pointed finds the resource and the value that a line of the code belongs to.
func pointed(list []*piece, files []File, file string, line int) (*piece, string) {
	i := slices.IndexFunc(files, func(f File) bool { return f.Name == file })
	if i < 0 {
		return nil, ""
	}
	parsed, _ := hclsyntax.ParseConfig([]byte(files[i].Text), file, hcl.InitialPos)
	if parsed == nil {
		return nil, ""
	}
	holds := func(r hcl.Range) bool { return r.Start.Line <= line && line <= r.End.Line }
	var inside func(b *hclsyntax.Body, path string) string
	inside = func(b *hclsyntax.Body, path string) string {
		for n, a := range b.Attributes {
			if holds(a.Range()) {
				return path + n
			}
		}
		for _, x := range b.Blocks {
			if holds(x.Range()) {
				return cmp.Or(inside(x.Body, path+x.Type+"/"), path+x.Type)
			}
		}
		return ""
	}
	for _, b := range parsed.Body.(*hclsyntax.Body).Blocks {
		if holds(b.Range()) && len(b.Labels) == 2 {
			for _, p := range list {
				if p.address() == b.Labels[0]+"."+b.Labels[1] {
					return p, inside(b.Body, "")
				}
			}
		}
	}
	return nil, ""
}

// settle corrects the code of a piece that would change something, with what
// the plan says is there now. It says false when it has nothing left to try.
func (p *piece) settle(c *tfjson.Change) bool {
	before, after := asMap(c.Before), asMap(c.After)
	secret, unknown := asMap(c.BeforeSensitive), asMap(c.AfterUnknown)
	did := false
	for n := range after {
		if n == "tags_all" || same(before[n], after[n]) {
			continue
		}
		if unknown[n] == true { // only the provider gives it, after the change
			continue
		}
		switch {
		case p.ignored[n]:
			return false
		case p.cut[n] || holdsSecret(n) || hidden(secret[n]) || unsaid(before[n]) || p.whole[n]:
			// Not said in the code, and the code says that it is not. What is not
			// known now cannot be written either.
			if !(holdsSecret(n) || hidden(secret[n]) || unsaid(before[n])) {
				return false
			}
			p.ignored[n] = true
		default:
			p.whole[n] = true
		}
		did = true
	}
	for n := range before { // the plan leaves out what it does not know yet
		if _, there := after[n]; !there && unknown[n] != true && !p.whole[n] && before[n] != nil && !p.cut[n] {
			p.whole[n], did = true, true
		}
	}
	return did
}

// unsaid tells whether the provider gave no value at all.
func unsaid(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case []any:
		return len(x) > 0 && !slices.ContainsFunc(x, func(e any) bool { return !unsaid(e) })
	case map[string]any:
		for _, e := range x {
			if !unsaid(e) {
				return false
			}
		}
		return len(x) > 0
	}
	return false
}

func same(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return bytes.Equal(x, y)
}

// workshop is a private folder where the tool plans code, and never applies it.
type workshop struct {
	bin, root, dir string
	env            []string
	written        []string
}

func newWorkshop(at, bin string, variables []string) (*workshop, error) {
	if err := os.MkdirAll(filepath.Join(at, "providers"), 0o700); err != nil {
		return nil, err
	}
	root, err := os.MkdirTemp(at, "write-")
	if err != nil {
		return nil, err
	}
	w := &workshop{bin: bin, root: root, dir: filepath.Join(root, "code")}
	w.env = toolEnvironment(at, variables)
	return w, os.Mkdir(w.dir, 0o700)
}

func (w *workshop) close() { removeSoon(w.root) }

func (w *workshop) put(files []File) error {
	for _, n := range w.written {
		_ = os.Remove(filepath.Join(w.dir, n))
	}
	w.written = nil
	for _, f := range files {
		if err := os.WriteFile(filepath.Join(w.dir, f.Name), []byte(f.Text), 0o600); err != nil {
			return err
		}
		w.written = append(w.written, f.Name)
	}
	return nil
}

func (w *workshop) run(ctx context.Context, step string, args ...string) ([]byte, error) {
	return runTool(ctx, w.bin, w.dir, w.env, step, args...)
}

// plan gives what the tool refuses, or else its plan.
func (w *workshop) plan(ctx context.Context) ([]mistake, *tfjson.Plan, error) {
	file := filepath.Join(w.root, "plan")
	cmd := exec.CommandContext(ctx, w.bin, "plan", "-json", "-input=false", "-lock=false", "-out="+file)
	cmd.Dir, cmd.Env, cmd.WaitDelay = w.dir, w.env, 5*time.Second
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return nil, nil, errors.New("checking the code took too long and was stopped")
	}
	var found []mistake
	lines := bufio.NewScanner(bytes.NewReader(out))
	lines.Buffer(nil, 64<<20)
	for lines.Scan() {
		var x struct{ Diagnostic *mistake }
		if json.Unmarshal(lines.Bytes(), &x) == nil && x.Diagnostic != nil && x.Diagnostic.Severity == "error" {
			found = append(found, *x.Diagnostic)
		}
	}
	if len(found) > 0 {
		return found, nil, nil
	}
	if err != nil {
		return nil, nil, errors.New("the tool could not check the code")
	}
	b, err := w.run(ctx, "Reading the plan", "show", "-json", file)
	if err != nil {
		return nil, nil, err
	}
	var plan tfjson.Plan
	if json.Unmarshal(b, &plan) != nil {
		return nil, nil, errors.New("the plan could not be read")
	}
	return nil, &plan, nil
}
