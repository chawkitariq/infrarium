package opentofu

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime"
	"runtime/debug"
	"time"
)

// A project folder is not trusted yet when it is read, and a hostile file can
// exhaust a parser. So reading happens in a child process with a time and a
// memory limit: whatever goes wrong there, the engine keeps running.

const (
	childVariable = "INFRARIUM_READER"

	readMemory = 1 << 30
	readOutput = 128 << 20
)

// A variable only so that tests need not wait as long.
var readTime = 30 * time.Second

type childRequest struct{ Root, Dir, VarFile string } // Dir is empty to detect

type childAnswer struct {
	Error     string
	Detection Detection
	Read      StaticResult
}

// RunChild turns this process into the reader when it was started as one. Call
// it first in main, and in TestMain.
func RunChild() {
	if os.Getenv(childVariable) == "" {
		return
	}
	debug.SetMaxStack(256 << 20)
	go func() {
		for range time.Tick(20 * time.Millisecond) {
			var m runtime.MemStats
			if runtime.ReadMemStats(&m); m.HeapAlloc > readMemory {
				os.Exit(3)
			}
		}
	}()
	var q childRequest
	var a childAnswer
	err := json.NewDecoder(os.Stdin).Decode(&q)
	if err == nil && q.Dir == "" {
		a.Detection, err = Detect(q.Root)
	} else if err == nil {
		a.Read, err = ReadStatic(q.Root, q.Dir, q.VarFile)
		for i := range a.Read.Resources {
			for k, v := range a.Read.Resources[i].Attrs {
				a.Read.Resources[i].Attrs[k] = pack(v)
			}
		}
	}
	if err != nil {
		a = childAnswer{Error: err.Error()}
	}
	if json.NewEncoder(os.Stdout).Encode(a) != nil {
		os.Exit(4)
	}
	os.Exit(0)
}

// ErrTooComplex means that reading was stopped by a limit.
var ErrTooComplex = errors.New("this folder is too large or too complex to read safely")

type limited struct {
	bytes.Buffer
	left int
}

func (l *limited) Write(p []byte) (int, error) {
	if l.left -= len(p); l.left < 0 {
		return 0, io.ErrShortWrite
	}
	return l.Buffer.Write(p)
}

func ask(ctx context.Context, q childRequest) (childAnswer, error) {
	var a childAnswer
	self, err := os.Executable()
	if err != nil {
		return a, err
	}
	in, _ := json.Marshal(q)
	ctx, cancel := context.WithTimeout(ctx, readTime)
	defer cancel()
	cmd := exec.CommandContext(ctx, self)
	cmd.Env = []string{childVariable + "=1", "SystemRoot=" + os.Getenv("SystemRoot")}
	cmd.Stdin = bytes.NewReader(in)
	out := &limited{left: readOutput}
	cmd.Stdout = out // what it says on a crash could quote the files, so stderr is dropped
	cmd.WaitDelay = time.Second
	if cmd.Run() != nil {
		return a, ErrTooComplex
	}
	if err := json.Unmarshal(out.Bytes(), &a); err != nil {
		return a, ErrTooComplex
	}
	if a.Error != "" {
		return a, errors.New(a.Error)
	}
	for i := range a.Read.Resources {
		for k, v := range a.Read.Resources[i].Attrs {
			a.Read.Resources[i].Attrs[k] = unpack(v)
		}
	}
	return a, nil
}

// DetectSafely is Detect in a child process.
func DetectSafely(ctx context.Context, path string) (Detection, error) {
	a, err := ask(ctx, childRequest{Root: path})
	return a.Detection, err
}

// ReadSafely is ReadStatic in a child process.
func ReadSafely(ctx context.Context, root, dir, varFile string) (StaticResult, error) {
	a, err := ask(ctx, childRequest{Root: root, Dir: dir, VarFile: varFile})
	return a.Read, err
}

// pack and unpack carry Unknown and Linked through JSON. Ordinary maps are
// wrapped as well, so that no key in a project can imitate them.
func pack(v any) any {
	switch x := v.(type) {
	case Unknown:
		return map[string]any{"u": true}
	case Linked:
		return map[string]any{"to": x.To, "v": pack(x.Value)}
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = pack(e)
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for k, e := range x {
			out[k] = pack(e)
		}
		return map[string]any{"m": out}
	}
	return v
}

func unpack(v any) any {
	switch x := v.(type) {
	case []any:
		for i, e := range x {
			x[i] = unpack(e)
		}
	case map[string]any:
		if m, ok := x["m"].(map[string]any); ok {
			for k, e := range m {
				m[k] = unpack(e)
			}
			return m
		}
		if to, ok := x["to"].([]any); ok {
			l := Linked{Value: unpack(x["v"])}
			for _, t := range to {
				l.To = append(l.To, fmt.Sprint(t))
			}
			return l
		}
		return Unknown{}
	}
	return v
}
