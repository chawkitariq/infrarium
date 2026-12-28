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
	names := map[string]bool{}
	sections(file("AWS_CONFIG_FILE", "config"), true, names)
	sections(file("AWS_SHARED_CREDENTIALS_FILE", "credentials"), false, names)
	out := []string{}
	for n := range names {
		out = append(out, n)
	}
	slices.Sort(out)
	return out
}

func file(env, name string) string {
	if p := os.Getenv(env); p != "" {
		return p
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".aws", name)
}

// Region is the one that a profile works in when nothing else is said, or "".
func Region(profile string) string {
	f, err := os.Open(file("AWS_CONFIG_FILE", "config"))
	if err != nil {
		return ""
	}
	defer f.Close()
	in := false
	for s := bufio.NewScanner(f); s.Scan(); {
		line := strings.TrimSpace(s.Text())
		if strings.HasPrefix(line, "[") {
			in = named(line, true) == profile
		} else if k, v, ok := strings.Cut(line, "="); in && ok && strings.TrimSpace(k) == "region" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

// named is the profile that a heading opens, or "". Only the credentials file
// names one without the word profile.
func named(line string, config bool) string {
	name, _, ok := strings.Cut(line[1:], "]")
	name = strings.TrimSpace(name)
	if !ok || !config || name == "default" {
		return name
	}
	word, rest, _ := strings.Cut(strings.ReplaceAll(name, "\t", " "), " ")
	if word != "profile" {
		return ""
	}
	return strings.Trim(strings.TrimSpace(rest), `"'`)
}

func sections(file string, config bool, names map[string]bool) {
	f, err := os.Open(file)
	if err != nil {
		return
	}
	defer f.Close()
	for s := bufio.NewScanner(f); s.Scan(); {
		line := strings.TrimSpace(s.Text())
		if strings.HasPrefix(line, "[") {
			if name := named(line, config); name != "" {
				names[name] = true
			}
		}
	}
}
