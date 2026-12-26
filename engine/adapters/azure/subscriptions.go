// Package azure reads the names of the Azure subscriptions the user signed in to.
package azure

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
)

type subscription struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	State string `json:"state"`
}

// The Azure command line keeps this list beside its sign-in, in another file.
// It also holds the user's address, which is not read.
func subscriptions() []subscription {
	dir := os.Getenv("AZURE_CONFIG_DIR")
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil
		}
		dir = filepath.Join(home, ".azure")
	}
	b, err := os.ReadFile(filepath.Join(dir, "azureProfile.json"))
	if err != nil {
		return nil
	}
	var f struct {
		Subscriptions []subscription `json:"subscriptions"`
	}
	if json.Unmarshal(bytes.TrimPrefix(b, []byte("\ufeff")), &f) != nil {
		return nil
	}
	return slices.DeleteFunc(f.Subscriptions, func(s subscription) bool { return s.ID == "" || (s.State != "" && s.State != "Enabled") })
}

// Names lists subscriptions by name. Two with the same name show their
// identifier, so that a choice is never ambiguous.
func Names() []string {
	out := []string{}
	for _, s := range subscriptions() {
		out = append(out, label(s))
	}
	slices.Sort(out)
	return out
}

func label(s subscription) string {
	n := 0
	for _, o := range subscriptions() {
		if o.Name == s.Name {
			n++
		}
	}
	if n > 1 || s.Name == "" {
		return s.Name + " (" + s.ID + ")"
	}
	return s.Name
}

// Identifier returns the identifier of a subscription listed by Names, or "".
func Identifier(name string) string {
	for _, s := range subscriptions() {
		if label(s) == name {
			return s.ID
		}
	}
	return ""
}
