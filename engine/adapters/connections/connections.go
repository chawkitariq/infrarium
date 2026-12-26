// Package connections lists the sign-ins the user already has, for every
// provider in the same way. It returns names, never keys.
package connections

import (
	"slices"

	"github.com/chawkitariq/infrarium/engine/adapters/aws"
	"github.com/chawkitariq/infrarium/engine/adapters/azure"
)

type provider struct {
	id    string
	names func() []string
	// variables select the connection for the tools that use it.
	variables func(name string) []string
}

var providers = []provider{
	{"aws", aws.Profiles, func(n string) []string { return []string{"AWS_PROFILE=" + n} }},
	{"azure", azure.Names, func(n string) []string { return []string{"ARM_SUBSCRIPTION_ID=" + azure.Identifier(n)} }},
}

type Connection struct{ Provider, Name string }

func All() []Connection {
	out := []Connection{}
	for _, p := range providers {
		for _, n := range p.names() {
			out = append(out, Connection{p.id, n})
		}
	}
	return out
}

func Exists(c Connection) bool { return slices.Contains(All(), c) }

func Variables(list []Connection) []string {
	var out []string
	for _, c := range list {
		for _, p := range providers {
			if p.id == c.Provider && Exists(c) {
				out = append(out, p.variables(c.Name)...)
			}
		}
	}
	return out
}
