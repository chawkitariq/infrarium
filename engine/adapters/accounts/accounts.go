// Package accounts reads what exists in the accounts of any provider, through
// the provider's own command line and the sign-ins that it keeps.
package accounts

import (
	"context"
	"errors"
	"slices"

	"github.com/chawkitariq/infrarium/engine/adapters/aws"
	"github.com/chawkitariq/infrarium/engine/adapters/cloudflare"
	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/program"
)

// Account is a place. A sign-in is only a key to it: several may open the same.
type Account struct {
	ID, Name string
	Root     bool // this key may do everything, even close the account
}

var ErrOther = errors.New("this sign-in now opens another account")

type provider struct {
	id, name, command string
	keys              func() []string
	open              func(ctx context.Context, key string) ([]Account, error)
	read              func(ctx context.Context, key, account string) ([]opentofu.Found, []string, error)
}

var providers = []provider{
	{"aws", "AWS", "aws", aws.Profiles, func(ctx context.Context, key string) ([]Account, error) {
		a, err := aws.Open(ctx, key)
		return []Account{{a.ID, a.Name, a.Root}}, err
	}, func(ctx context.Context, key, _ string) ([]opentofu.Found, []string, error) {
		return aws.Read(ctx, key)
	}},
	{"cloudflare", "Cloudflare", "cf", cloudflare.Profiles, func(ctx context.Context, key string) ([]Account, error) {
		list, err := cloudflare.Open(ctx, key)
		out := []Account{}
		for _, a := range list {
			out = append(out, Account{ID: a.ID, Name: a.Name})
		}
		return out, err
	}, cloudflare.Read},
}

// Provider is what this computer has to reach one.
type Provider struct {
	ID, Command string
	Installed   bool
	Keys        []string
}

func All() []Provider {
	out := []Provider{}
	for _, p := range providers {
		x := Provider{ID: p.id, Command: p.command, Installed: program.Find(p.command) != "", Keys: p.keys()}
		if x.Keys == nil {
			x.Keys = []string{}
		}
		out = append(out, x)
	}
	return out
}

func find(id string) (provider, bool) {
	i := slices.IndexFunc(providers, func(p provider) bool { return p.id == id })
	if i < 0 {
		return provider{}, false
	}
	return providers[i], true
}

// Name is how a provider is called.
func Name(id string) string { p, _ := find(id); return p.name }

// Open says which accounts a key opens.
func Open(ctx context.Context, id, key string) ([]Account, error) {
	p, ok := find(id)
	if !ok || !slices.Contains(p.keys(), key) {
		return nil, program.ErrSignIn
	}
	return p.open(ctx, key)
}

// Read reads one account, once it is sure that the key still opens that one.
func Read(ctx context.Context, id, key, account string) ([]opentofu.Found, []string, error) {
	p, ok := find(id)
	if !ok {
		return nil, nil, program.ErrSignIn
	}
	open, err := Open(ctx, id, key)
	if err != nil {
		return nil, nil, err
	}
	if !slices.ContainsFunc(open, func(a Account) bool { return a.ID == account }) {
		return nil, nil, ErrOther
	}
	return p.read(ctx, key, account)
}
