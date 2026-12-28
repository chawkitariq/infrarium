package opentofu

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/hashicorp/hcl/v2/hclsyntax"
	tfjson "github.com/hashicorp/terraform-json"
)

// CompareOptions describes a plan that is only ever read, never applied.
type CompareOptions struct {
	Root, Directory, VarFile string
	Tool                     string   // from detection
	Variables                []string // that select the user's connections
	WorkDir                  string   // private folder of the engine
}

// FindTool picks the program the project already uses. It never substitutes one
// for the other, since that could make the state unreadable to the original.
func FindTool(tool string) (string, error) {
	names := map[string][]string{"opentofu": {"tofu"}, "terraform": {"terraform"}}[tool]
	if names == nil {
		names = []string{"tofu", "terraform"}
	}
	for _, n := range names {
		if p := lookUp(n); p != "" {
			return p, nil
		}
	}
	return "", fmt.Errorf("this project needs %s, which was not found on this computer", strings.Join(names, " or "))
}

// lookUp also finds what winget installed since this program started, or that
// Windows does not look for by itself.
func lookUp(name string) string {
	if p, err := exec.LookPath(name); err == nil {
		return p
	}
	if home := os.Getenv("LOCALAPPDATA"); home != "" {
		if p, err := exec.LookPath(filepath.Join(home, "Microsoft", "WinGet", "Links", name+".exe")); err == nil {
			return p
		}
	}
	return ""
}

// Version asks a tool for its version, or returns "".
func Version(ctx context.Context, name string) string {
	p := lookUp(name)
	if p == "" {
		return ""
	}
	cmd := exec.CommandContext(ctx, p, "version", "-json")
	cmd.Env = append(environment(nil), "CHECKPOINT_DISABLE=1")
	cmd.Dir = os.TempDir()
	out, err := cmd.Output()
	if err != nil {
		return "unknown"
	}
	var v struct {
		Version string `json:"terraform_version"`
	}
	if json.Unmarshal(out, &v) != nil || v.Version == "" {
		return "unknown"
	}
	return v.Version
}

var passed = []string{"PATH", "HOME", "USER", "LANG", "TMPDIR", "TEMP", "TMP", "SystemRoot", "SystemDrive", "ComSpec", "PATHEXT",
	"USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy",
	"http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AZURE_CONFIG_DIR", "SSH_AUTH_SOCK",
	"TF_CLI_CONFIG_FILE"}

// environment starts from nothing, so that secrets lying in the engine's own
// environment do not reach project code by accident.
func environment(connections []string) []string {
	var env []string
	for _, n := range passed {
		if v, ok := os.LookupEnv(n); ok {
			env = append(env, n+"="+v)
		}
	}
	for _, kv := range os.Environ() {
		if strings.HasPrefix(kv, "TF_VAR_") {
			env = append(env, kv)
		}
	}
	return append(env, connections...)
}

// Compare plans in a private copy and merges what it learned into the static
// reading. The user's folder, state and lock are not written to.
func Compare(ctx context.Context, o CompareOptions, static []Resource) ([]Resource, []string, error) {
	tool, err := FindTool(o.Tool)
	if err != nil {
		return nil, nil, err
	}
	if err := os.MkdirAll(filepath.Join(o.WorkDir, "providers"), 0o700); err != nil {
		return nil, nil, err
	}
	work, err := os.MkdirTemp(o.WorkDir, "compare-")
	if err != nil {
		return nil, nil, err
	}
	defer removeSoon(work) // created just above; it may hold secrets
	project := filepath.Join(work, "project")
	c := copier{root: o.Root, to: project, data: filepath.Dir(o.WorkDir)}
	if err := c.copy(); err != nil {
		return nil, nil, fmt.Errorf("could not make a private copy: %w", err)
	}
	workspace, err := adoptBackend(filepath.Join(o.Root, filepath.FromSlash(o.Directory)), filepath.Join(project, filepath.FromSlash(o.Directory)), project)
	if err != nil {
		return nil, nil, err
	}
	dir := filepath.Join(project, filepath.FromSlash(o.Directory))
	env := toolEnvironment(o.WorkDir, o.Variables)
	run := func(step string, args ...string) ([]byte, error) { return runTool(ctx, tool, dir, env, step, args...) }
	initArgs := []string{"init", "-input=false", "-no-color"}
	if _, err := os.Stat(filepath.Join(dir, ".terraform.lock.hcl")); err == nil {
		initArgs = append(initArgs, "-lockfile=readonly")
	}
	if _, err := run("Preparing the project", initArgs...); err != nil {
		return nil, nil, err
	}
	// The tool quietly creates a missing workspace, which would write to the
	// user's state storage. It also switches to another one when it can.
	if now, _ := os.ReadFile(filepath.Join(dir, ".terraform", "environment")); workspace != "" && strings.TrimSpace(string(now)) != workspace {
		return nil, nil, fmt.Errorf("the workspace %q selected in this folder does not exist where the state is kept. Nothing was compared", workspace)
	}
	planFile := filepath.Join(work, "plan")
	// -lock=false: taking the lock would write to the user's state storage.
	args := []string{"plan", "-input=false", "-no-color", "-lock=false", "-out=" + planFile}
	if o.VarFile != "" {
		args = append(args, "-var-file="+filepath.FromSlash(o.VarFile))
	}
	if _, err := run("Comparing", args...); err != nil {
		return nil, nil, err
	}
	out, err := run("Reading the comparison", "show", "-json", planFile)
	if err != nil {
		return nil, nil, err
	}
	var plan tfjson.Plan
	if err := json.Unmarshal(out, &plan); err != nil {
		return nil, nil, errors.New("the comparison could not be read")
	}
	merged, notes := merge(static, &plan, time.Now().UTC())
	if plan.PriorState == nil || plan.PriorState.Values == nil {
		notes = append(notes, "No record of existing resources was found, so everything looks new. If this project is already deployed, run \"init\" in its folder with your usual settings, then compare again.")
	}
	if o.VarFile != "" {
		notes = append(notes, "Compared with the state this folder is set up for, using the values in "+o.VarFile+". If each environment has its own state, check that the right one is set up.")
	}
	return merged, notes, nil
}

func toolEnvironment(work string, variables []string) []string {
	return append(environment(variables), "TF_IN_AUTOMATION=1", "CHECKPOINT_DISABLE=1", "TF_INPUT=0",
		"TF_PLUGIN_CACHE_DIR="+filepath.Join(work, "providers"), "TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE=1")
}

func runTool(ctx context.Context, tool, dir string, env []string, step string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, tool, args...)
	cmd.Dir, cmd.Env = dir, env
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	cmd.WaitDelay = 5 * time.Second // providers can outlive the tool
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("%s took too long and was stopped", step)
		}
		return nil, fmt.Errorf("%s failed: %s", step, summary(stderr.Bytes()))
	}
	return stdout.Bytes(), nil
}

func removeSoon(work string) {
	for range 20 { // on Windows, a program that just ended can hold a file for a moment
		if os.RemoveAll(work) == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// adoptBackend gives the private copy the state settings that the user's own
// "init" saved, and refuses when the copy could not find the same state.
func adoptBackend(from, to, project string) (workspace string, err error) {
	var saved struct {
		Backend *struct {
			Type   string
			Config map[string]any
		}
	}
	if err := os.MkdirAll(filepath.Join(to, ".terraform"), 0o700); err != nil {
		return "", err
	}
	if b, err := os.ReadFile(filepath.Join(from, ".terraform", "terraform.tfstate")); err == nil {
		if json.Unmarshal(b, &saved) != nil {
			return "", errors.New("the state settings of this folder cannot be read")
		}
		if err := os.WriteFile(filepath.Join(to, ".terraform", "terraform.tfstate"), b, 0o600); err != nil {
			return "", err
		}
	}
	typ, path, dirs, err := codeBackend(from)
	if err != nil {
		return "", fmt.Errorf("where this project keeps its state cannot be read: %w", err)
	}
	if saved.Backend != nil {
		typ = saved.Backend.Type
		path, _ = saved.Backend.Config["path"].(string)
		dirs, _ = saved.Backend.Config["workspace_dir"].(string)
	}
	switch typ {
	case "cloud", "remote":
		return "", errors.New("this project runs its plans in a remote service, which comparing could trigger. That is not supported yet")
	case "local":
		for _, p := range []string{path, dirs} {
			if p != "" && !filepath.IsAbs(p) && !inside(project, filepath.Join(to, filepath.FromSlash(p))) {
				return "", errors.New("the state of this project is kept outside the chosen folder. Import the folder that contains both")
			}
		}
	}
	b, err := os.ReadFile(filepath.Join(from, ".terraform", "environment"))
	if err != nil {
		return "", nil
	}
	if workspace = strings.TrimSpace(string(b)); workspace == "" || workspace == "default" {
		return "", nil
	}
	return workspace, os.WriteFile(filepath.Join(to, ".terraform", "environment"), []byte(workspace), 0o600)
}

// codeBackend reads where the code says its state is kept.
func codeBackend(dir string) (typ, path, workspaces string, err error) {
	if dir, err = filepath.EvalSymlinks(dir); err != nil {
		return "", "", "", err
	}
	files, err := newReader(dir).parse(dir)
	if err != nil {
		return "", "", "", err
	}
	text := func(b *hclsyntax.Body, name string) string {
		if a := b.Attributes[name]; a != nil {
			if s, ok := plain(value(a.Expr, nil)).(string); ok {
				return s
			}
		}
		return ""
	}
	for _, f := range files {
		for _, t := range f.body.Blocks {
			if t.Type != "terraform" {
				continue
			}
			for _, b := range t.Body.Blocks {
				if b.Type == "cloud" {
					return "cloud", "", "", nil
				}
				if b.Type == "backend" && len(b.Labels) == 1 {
					typ, path, workspaces = b.Labels[0], text(b.Body, "path"), text(b.Body, "workspace_dir")
				}
			}
		}
	}
	return typ, path, workspaces, nil
}

var errorLine = regexp.MustCompile(`(?m)^(?:│ )?Error: (.+?)\r?$`)

// Titles written by the tool itself. Any other title comes from a provider and
// can quote a value, so it is not repeated.
var knownTitles = map[string]bool{}

func init() {
	for _, t := range strings.Split(`Backend configuration changed
Backend initialization required, please run "tofu init"
Call to unknown function
Error acquiring the state lock
Error in function call
Error refreshing state: AccessDenied
Failed to get existing workspaces
Failed to install provider
Failed to load plugin schemas
Failed to load state
Failed to query available provider packages
Failed to resolve provider packages
Inconsistent dependency lock file
Incorrect attribute value type
Invalid count argument
Invalid expression
Invalid for_each argument
Invalid function argument
Invalid index
Invalid provider configuration
Invalid reference
Invalid value for input variable
Invalid value for variable
Missing required argument
Missing required provider configuration
Module not found
Module not installed
No configuration files
No valid credential sources found
No value for required variable
Provider produced inconsistent final plan
Provider requirements cannot be satisfied by locked dependencies
Reference to undeclared input variable
Reference to undeclared local value
Reference to undeclared module
Reference to undeclared resource
Resource instance managed by newer provider version
Resource postcondition failed
Resource precondition failed
Unreadable module directory
Unsupported OpenTofu Core version
Unsupported Terraform Core version
Unsupported argument
Unsupported attribute
Unsupported block type
Variables not allowed
error configuring S3 Backend: no valid credential sources for S3 Backend found.`, "\n") {
		knownTitles[t] = true
	}
}

func summary(stderr []byte) string {
	var out []string
	hidden := false
	for _, m := range errorLine.FindAllStringSubmatch(string(stderr), -1) {
		if t := strings.TrimSpace(m[1]); !knownTitles[t] {
			hidden = true
		} else if len(out) < 3 && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	if hidden || len(out) == 0 {
		out = append(out, "Run a plan in the project's folder to see the full reason. It is not repeated here, because it can contain secrets")
	}
	return strings.Join(out, ". ")
}

const (
	maxCopyFiles = 300_000
	maxCopyBytes = 4 << 30
)

type copier struct {
	root, to string
	data     string // the engine's own folder, never copied
	files    int
	bytes    int64
}

// copy keeps everything a plan could read, so that the result is the same as in
// the project itself. Only Git's data and the tool's own folder are left out.
func (c *copier) copy() error {
	root, err := filepath.EvalSymlinks(c.root)
	if err != nil {
		return err
	}
	data, err := filepath.EvalSymlinks(c.data)
	if err != nil {
		return err
	}
	if inside(root, data) || inside(data, root) {
		return errors.New("the chosen folder contains Infrarium's own data. Choose a smaller folder")
	}
	return filepath.WalkDir(root, func(p string, e fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		target := filepath.Join(c.to, rel)
		if e.IsDir() {
			if p != root && (e.Name() == ".git" || e.Name() == ".terraform") {
				return fs.SkipDir
			}
			return os.MkdirAll(target, 0o700)
		}
		if e.Type()&fs.ModeSymlink != 0 {
			real, err := filepath.EvalSymlinks(p)
			if err != nil {
				return nil // a broken link is broken for the tool as well
			}
			if info, err := os.Stat(real); err != nil {
				return err
			} else if info.IsDir() {
				if in, _ := filepath.Rel(root, real); inside(root, real) {
					real = filepath.Join(c.to, in)
				}
				return os.Symlink(real, target)
			}
		}
		return c.file(p, target)
	})
}

func (c *copier) file(from, to string) error {
	info, err := os.Stat(from)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	c.files++
	c.bytes += info.Size()
	if c.files > maxCopyFiles || c.bytes > maxCopyBytes {
		return errors.New("the chosen folder is too large. Choose the project's own folder")
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600|info.Mode().Perm()&0o100)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
