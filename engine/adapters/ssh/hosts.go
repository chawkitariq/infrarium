// Package ssh reads the host aliases of the user's SSH configuration.
package ssh

import (
	"bufio"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Hosts lists aliases, without patterns. It does not run ssh, because
// evaluating a configuration can run commands written in it.
func Hosts() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return []string{}
	}
	dir := filepath.Join(home, ".ssh")
	names := map[string]bool{}
	read(filepath.Join(dir, "config"), dir, home, names, 0)
	out := []string{}
	for n := range names {
		out = append(out, n)
	}
	slices.Sort(out)
	return out
}

func read(file, dir, home string, names map[string]bool, depth int) {
	if depth > 8 {
		return
	}
	f, err := os.Open(file)
	if err != nil {
		return
	}
	defer f.Close()
	for s := bufio.NewScanner(f); s.Scan(); {
		fields := strings.Fields(strings.Replace(s.Text(), "=", " ", 1))
		if len(fields) < 2 {
			continue
		}
		switch strings.ToLower(fields[0]) {
		case "host":
			for _, h := range fields[1:] {
				if h = strings.Trim(h, `"`); !strings.ContainsAny(h, "*?!") {
					names[h] = true
				}
			}
		case "include":
			for _, p := range fields[1:] {
				p = strings.Trim(p, `"`)
				if rest, ok := strings.CutPrefix(p, "~/"); ok {
					p = filepath.Join(home, rest)
				} else if !filepath.IsAbs(p) {
					p = filepath.Join(dir, p)
				}
				files, _ := filepath.Glob(p)
				for _, x := range files {
					read(x, dir, home, names, depth+1)
				}
			}
		}
	}
}
