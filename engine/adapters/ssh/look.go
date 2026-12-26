package ssh

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// What a server says about itself. An empty field was not answered.
type Look struct{ System, Processors, Memory, Disk, Running string }

// The only thing ever run on a server. It reads, and writes nothing.
const question = `LC_ALL=C; export LC_ALL; echo infrarium-look-1
echo "kernel=$(uname -sm 2>/dev/null)"
sed -n 's/^PRETTY_NAME=/system=/p' /etc/os-release 2>/dev/null
echo "processors=$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
sed -n 's/^MemTotal:/memory=/p' /proc/meminfo 2>/dev/null
echo "disk=$(df -Pk / 2>/dev/null | sed -n 2p)"
echo "uptime=$(cat /proc/uptime 2>/dev/null)"`

var (
	ErrNoSSH      = errors.New("the ssh program was not found on this computer")
	ErrUnknown    = errors.New("that name is not in your SSH configuration")
	ErrKey        = errors.New("this computer does not know that server's key yet, or the key has changed. Connect once in a terminal and check it")
	ErrSignIn     = errors.New("the server refused the sign-in. It must work in a terminal without asking for a password")
	ErrTime       = errors.New("the server did not answer in time")
	ErrNoAnswer   = errors.New("the server could not be reached")
	ErrNotUnderst = errors.New("the server answered, but not in a way Infrarium understands")
)

// options make the connection do one thing only, whatever the configuration
// says: no question, no new key accepted, nothing forwarded or kept open.
var options = []string{
	"BatchMode=yes", "StrictHostKeyChecking=yes", "UpdateHostKeys=no", "ConnectTimeout=10", "ConnectionAttempts=1", "NumberOfPasswordPrompts=0",
	"ClearAllForwardings=yes", "ForwardAgent=no", "ForwardX11=no", "Tunnel=no", "PermitLocalCommand=no", "RemoteCommand=none", "RequestTTY=no",
	"ControlMaster=no", "ControlPath=none", "ControlPersist=no", "LogLevel=ERROR",
}

// Ask connects to one alias the user chose, with their own ssh program and keys.
func Ask(ctx context.Context, alias string) (Look, error) {
	// A name starting with a dash would be read as an option.
	if !slices.Contains(Hosts(), alias) || strings.HasPrefix(alias, "-") {
		return Look{}, ErrUnknown
	}
	bin, err := exec.LookPath("ssh")
	if err != nil {
		return Look{}, ErrNoSSH
	}
	ctx, stop := context.WithTimeout(ctx, 25*time.Second)
	defer stop()
	args := []string{"-T"}
	for _, o := range options {
		args = append(args, "-o", o)
	}
	cmd := exec.CommandContext(ctx, bin, append(args, "--", alias, question)...)
	cmd.WaitDelay = 2 * time.Second
	for _, k := range []string{"HOME", "PATH", "USER", "LOGNAME", "SSH_AUTH_SOCK", "SystemRoot", "SystemDrive", "USERPROFILE", "USERNAME", "USERDOMAIN", "ProgramData", "LOCALAPPDATA", "APPDATA", "TEMP", "TMP"} {
		if v, there := os.LookupEnv(k); there {
			cmd.Env = append(cmd.Env, k+"="+v)
		}
	}
	out, said := &limited{left: 64 << 10}, &limited{left: 16 << 10}
	cmd.Stdout, cmd.Stderr = out, said
	hide(cmd)
	err = cmd.Run()
	if look, ok := parse(out.String()); ok {
		return look, nil // some systems lack a part of the question
	}
	if err == nil {
		return Look{}, ErrNotUnderst
	}
	return Look{}, reason(ctx, said.String(), err)
}

func reason(ctx context.Context, said string, err error) error {
	switch {
	case ctx.Err() != nil, strings.Contains(said, "timed out"):
		return ErrTime
	case strings.Contains(said, "Host key verification failed"), strings.Contains(said, "host key is known"):
		return ErrKey
	case strings.Contains(said, "Permission denied"), strings.Contains(said, "Too many authentication failures"):
		return ErrSignIn
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() != 255 {
		return ErrNotUnderst
	}
	return ErrNoAnswer // what ssh said may name addresses and files, so it is not repeated
}

type limited struct {
	bytes.Buffer
	left int
}

func (l *limited) Write(p []byte) (int, error) {
	n := min(len(p), l.left)
	l.left -= n
	l.Buffer.Write(p[:n])
	return len(p), nil
}

// parse trusts nothing: numbers must be numbers, and the one free text is short and plain.
func parse(out string) (Look, bool) {
	_, out, ok := strings.Cut(strings.ReplaceAll(out, "\r", ""), "infrarium-look-1\n")
	if !ok {
		return Look{}, false
	}
	said := map[string]string{}
	for line := range strings.Lines(out) {
		if k, v, ok := strings.Cut(strings.TrimSpace(line), "="); ok && said[k] == "" {
			said[k] = v
		}
	}
	plain := func(s string) string {
		s = strings.Map(func(r rune) rune {
			if unicode.IsPrint(r) {
				return r
			}
			return -1
		}, strings.Trim(s, `"'`))
		if r := []rune(s); len(r) > 60 {
			s = string(r[:60])
		}
		return strings.TrimSpace(s)
	}
	number := func(s string) (float64, bool) {
		f, err := strconv.ParseFloat(s, 64)
		return f, err == nil && f > 0 && f < 1e15
	}
	l := Look{System: plain(said["system"])}
	if l.System == "" {
		l.System = plain(said["kernel"])
	}
	if n, ok := number(said["processors"]); ok {
		l.Processors = strconv.Itoa(int(n))
	}
	if f := strings.Fields(said["memory"]); len(f) > 0 {
		if kb, ok := number(f[0]); ok {
			l.Memory = size(kb)
		}
	}
	if f := strings.Fields(said["disk"]); len(f) >= 6 { // device, total, used, free, percent, folder
		total, ok1 := number(f[1])
		if used, ok2 := number(f[2]); ok1 && ok2 && used <= total {
			l.Disk = fmt.Sprintf("%s, %.0f%% used", size(total), 100*used/total)
		}
	}
	if f := strings.Fields(said["uptime"]); len(f) > 0 {
		if s, ok := number(f[0]); ok {
			l.Running = strconv.Itoa(int(s) / 86400)
		}
	}
	return l, true
}

func size(kb float64) string {
	if gb := kb / (1 << 20); gb >= 10 {
		return fmt.Sprintf("%.0f GB", gb)
	} else if gb >= 1 {
		return fmt.Sprintf("%.1f GB", gb)
	}
	return fmt.Sprintf("%.0f MB", kb/(1<<10))
}
