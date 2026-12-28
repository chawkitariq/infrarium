// Package program runs the command line tools of providers, with the sign-ins
// that the person already has. Callers name every command they may run.
package program

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// What can go wrong, in words that can be shown. What a tool says about it may
// name people and addresses, so it is never repeated.
var (
	ErrMissing     = errors.New("the program was not found on this computer")
	ErrSignIn      = errors.New("the sign-in has ended or was refused")
	ErrDenied      = errors.New("this sign-in may not read it")
	ErrUnreachable = errors.New("the provider could not be reached")
	ErrTime        = errors.New("it did not answer in time")
	ErrPart        = errors.New("a part of it could not be read this time")
	ErrFailed      = errors.New("the program answered with an error")
)

// places are where installers put a program that this process may not know yet,
// because it was installed after the app was opened.
func places(name string) []string {
	files, roaming := os.Getenv("ProgramFiles"), os.Getenv("APPDATA")
	if files == "" { // not Windows
		return nil
	}
	return map[string][]string{
		"aws":  {filepath.Join(files, "Amazon", "AWSCLIV2", "aws.exe")},
		"cf":   {filepath.Join(roaming, "npm", "cf.cmd")},
		"node": {filepath.Join(files, "nodejs", "node.exe")},
	}[name]
}

// Find gives the full path of a program, or "".
func Find(name string) string {
	if p, err := exec.LookPath(name); err == nil && filepath.IsAbs(p) {
		return p
	}
	for _, p := range places(name) {
		if s, err := os.Stat(p); err == nil && !s.IsDir() {
			return p
		}
	}
	return ""
}

// Everything else in the environment stays out. A key in a variable would
// silently win over the sign-in that the person chose.
var kept = []string{"HOME", "PATH", "PATHEXT", "COMSPEC", "USER", "LOGNAME", "SystemRoot", "SystemDrive", "USERPROFILE", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH",
	"ProgramData", "ProgramFiles", "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "TMPDIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
	"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS", "AWS_CA_BUNDLE"}

func environment(more []string) []string {
	var out []string
	for _, k := range kept {
		if v, there := os.LookupEnv(k); there {
			if k == "PATH" {
				if node := Find("node"); node != "" { // cf is started by it
					v += string(os.PathListSeparator) + filepath.Dir(node)
				}
			}
			out = append(out, k+"="+v)
		}
	}
	return append(append(out, "NoDefaultCurrentDirectoryInExePath=1"), more...)
}

// On Windows some tools are scripts, read by a shell. Nothing it could
// understand as an order goes into an argument.
var risky = regexp.MustCompile("[\"'`%^&|<>!;\\r\\n]")

// Run gives what the program wrote. said is what it wrote beside its answer.
func Run(ctx context.Context, bin string, env []string, args ...string) (out []byte, said string, err error) {
	if script := strings.ToLower(filepath.Ext(bin)); script == ".cmd" || script == ".bat" {
		for _, a := range args {
			if risky.MatchString(a) {
				return nil, "", ErrFailed
			}
		}
	}
	ctx, stop := context.WithTimeout(ctx, time.Minute)
	defer stop()
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.WaitDelay = 2 * time.Second
	cmd.Env = environment(env)
	// An empty folder: a file in the current one could change what the tool does,
	// or on Windows be run in the place of another program.
	empty, err := os.MkdirTemp("", "infrarium-")
	if err != nil {
		return nil, "", ErrFailed
	}
	defer os.Remove(empty)
	cmd.Dir = empty
	answer, beside := &limited{left: 64 << 20}, &limited{left: 64 << 10}
	cmd.Stdout, cmd.Stderr = answer, beside
	hide(cmd)
	err = cmd.Run()
	switch {
	case ctx.Err() != nil:
		return nil, "", ErrTime
	case answer.cut:
		return nil, "", ErrFailed
	}
	return answer.Bytes(), beside.String(), err
}

type limited struct {
	bytes.Buffer
	left int
	cut  bool
}

func (l *limited) Write(p []byte) (int, error) {
	n := min(len(p), l.left)
	l.cut = l.cut || n < len(p)
	l.left -= n
	l.Buffer.Write(p[:n])
	return len(p), nil
}
