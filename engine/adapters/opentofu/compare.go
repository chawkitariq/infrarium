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
	"strings"
	"time"

	tfjson "github.com/hashicorp/terraform-json"
)

// CompareOptions describes a plan that is only ever read, never applied.
type CompareOptions struct {
	Root, Directory, VarFile string
	Tool                     string // from detection
	AWSProfile               string
	WorkDir                  string // private folder of the engine
}

// FindTool picks the program the project already uses. It never substitutes one
// for the other, since that could make the state unreadable to the original.
func FindTool(tool string) (string, error) {
	names := map[string][]string{"opentofu": {"tofu"}, "terraform": {"terraform"}}[tool]
	if names == nil {
		names = []string{"tofu", "terraform"}
	}
	for _, n := range names {
		if p, err := exec.LookPath(n); err == nil {
			return p, nil
		}
	}
	return "", fmt.Errorf("this project needs %s, which was not found on this computer", strings.Join(names, " or "))
}

// Version asks a tool for its version, or returns "".
func Version(ctx context.Context, name string) string {
	p, err := exec.LookPath(name)
	if err != nil {
		return ""
	}
	cmd := exec.CommandContext(ctx, p, "version", "-json")
	cmd.Env = append(environment(""), "CHECKPOINT_DISABLE=1")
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
	"http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "SSH_AUTH_SOCK",
	"TF_CLI_CONFIG_FILE"}

// environment starts from nothing, so that secrets lying in the engine's own
// environment do not reach project code by accident.
func environment(profile string) []string {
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
	if profile != "" {
		env = append(env, "AWS_PROFILE="+profile)
	}
	return env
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
	defer os.RemoveAll(work) // created just above; it may hold secrets
	project := filepath.Join(work, "project")
	if err := copyProject(o.Root, project); err != nil {
		return nil, nil, fmt.Errorf("could not make a private copy: %w", err)
	}
	dir := filepath.Join(project, filepath.FromSlash(o.Directory))
	env := append(environment(o.AWSProfile), "TF_IN_AUTOMATION=1", "CHECKPOINT_DISABLE=1", "TF_INPUT=0",
		"TF_PLUGIN_CACHE_DIR="+filepath.Join(o.WorkDir, "providers"), "TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE=1")

	// The copy leaves .terraform behind, and with it the selected workspace.
	if b, err := os.ReadFile(filepath.Join(o.Root, filepath.FromSlash(o.Directory), ".terraform", "environment")); err == nil {
		if name := strings.TrimSpace(string(b)); name != "" {
			env = append(env, "TF_WORKSPACE="+name)
		}
	}

	run := func(step string, args ...string) ([]byte, error) {
		cmd := exec.CommandContext(ctx, tool, args...)
		cmd.Dir, cmd.Env = dir, env
		var stdout, stderr bytes.Buffer
		cmd.Stdout, cmd.Stderr = &stdout, &stderr
		if err := cmd.Run(); err != nil {
			if ctx.Err() != nil {
				return nil, fmt.Errorf("%s took too long and was stopped", step)
			}
			return nil, fmt.Errorf("%s failed: %s", step, summary(stderr.Bytes()))
		}
		return stdout.Bytes(), nil
	}
	initArgs := []string{"init", "-input=false", "-no-color"}
	if _, err := os.Stat(filepath.Join(dir, ".terraform.lock.hcl")); err == nil {
		initArgs = append(initArgs, "-lockfile=readonly")
	}
	if _, err := run("Preparing the project", initArgs...); err != nil {
		return nil, nil, err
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
	return merged, notes, nil
}

var errorLine = regexp.MustCompile(`Error: (.+)`)

// summary keeps only the titles of errors. Details can quote values.
func summary(stderr []byte) string {
	var out []string
	for _, m := range errorLine.FindAllStringSubmatch(string(stderr), 3) {
		out = append(out, strings.TrimSpace(m[1]))
	}
	if len(out) == 0 {
		return "the tool gave no reason"
	}
	return strings.Join(out, "; ")
}

func copyProject(from, to string) error {
	return filepath.WalkDir(from, func(p string, e fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(from, p)
		target := filepath.Join(to, rel)
		if e.IsDir() {
			if p != from && (e.Name() == ".git" || e.Name() == ".terraform" || skipDirs[e.Name()]) {
				return fs.SkipDir
			}
			return os.MkdirAll(target, 0o700)
		}
		if !e.Type().IsRegular() { // links could lead outside the project
			return nil
		}
		in, err := os.Open(p)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, in); err != nil {
			out.Close()
			return err
		}
		return out.Close()
	})
}
