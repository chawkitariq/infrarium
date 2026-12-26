// Package aws reads the names of the user's AWS profiles.
package aws

import (
	"bufio"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Profiles returns profile names only. Keys are skipped, never kept in memory
// beyond the line being read.
func Profiles() []string {
	home, _ := os.UserHomeDir()
	path := func(env, name string) string {
		if p := os.Getenv(env); p != "" {
			return p
		}
		return filepath.Join(home, ".aws", name)
	}
	names := map[string]bool{}
	for _, f := range []string{path("AWS_CONFIG_FILE", "config"), path("AWS_SHARED_CREDENTIALS_FILE", "credentials")} {
		sections(f, names)
	}
	out := []string{}
	for n := range names {
		out = append(out, n)
	}
	slices.Sort(out)
	return out
}

func sections(file string, names map[string]bool) {
	f, err := os.Open(file)
	if err != nil {
		return
	}
	defer f.Close()
	for s := bufio.NewScanner(f); s.Scan(); {
		line := strings.TrimSpace(s.Text())
		if !strings.HasPrefix(line, "[") {
			continue
		}
		name, _, ok := strings.Cut(line[1:], "]")
		if !ok {
			continue
		}
		name = strings.TrimSpace(name)
		if strings.HasPrefix(name, "sso-session") || strings.HasPrefix(name, "services") {
			continue
		}
		if name = strings.TrimSpace(strings.TrimPrefix(name, "profile ")); name != "" {
			names[name] = true
		}
	}
}
