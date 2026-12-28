package api

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/accounts"
	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/program"
	"github.com/chawkitariq/infrarium/engine/internal/model"
	"github.com/chawkitariq/infrarium/engine/internal/store"
)

// An account is a source, like code: read again when asked, never changed.
const accountTool = "account"

const accountPath = "account:" // then the provider and the account's number

func accountOf(p store.Project) (provider, id string) {
	provider, id, _ = strings.Cut(strings.TrimPrefix(p.Path, accountPath), ":")
	return
}

func (s *Server) ListAccounts(context.Context, ListAccountsRequestObject) (ListAccountsResponseObject, error) {
	out := ListAccounts200JSONResponse{}
	for _, p := range accounts.All() {
		out = append(out, AccountAccess{Provider: p.ID, Title: accounts.Name(p.ID), Command: p.Command, Installed: p.Installed, Names: p.Keys})
	}
	return out, nil
}

func accountProblem(err error) problem {
	for _, x := range []struct {
		err  error
		code string
	}{{program.ErrMissing, "program_missing"}, {program.ErrSignIn, "sign_in_ended"}, {program.ErrDenied, "may_not_read"}, {program.ErrUnreachable, "provider_unreachable"},
		{program.ErrTime, "too_slow"}, {program.ErrPart, "read_in_part"}, {accounts.ErrOther, "other_account"}} {
		if errors.Is(err, x.err) {
			return problem{422, x.code, x.err.Error()}
		}
	}
	return problem{422, "account_failed", program.ErrFailed.Error()}
}

// readAccount tries each key in turn, so that one that ended stops nothing. A
// key that sees less than what was read before does not erase the rest.
func (s *Server) readAccount(ctx context.Context, p store.Project, before model.Graph) (model.Graph, error) {
	provider, id := accountOf(p)
	last := error(program.ErrSignIn)
	ctx, stop := context.WithTimeout(ctx, 15*time.Minute)
	defer stop()
	for _, key := range p.Connections {
		got, err := accounts.Read(ctx, provider, key.Name, id)
		if err != nil {
			if last != program.ErrPart { // it says more: what is shown is only older
				last = err
			}
			continue
		}
		g := opentofu.Observe(p.Environment, got, time.Now())
		if !loses(before, g) {
			return g, nil
		}
		last = program.ErrPart
	}
	return model.Graph{}, accountProblem(last)
}

// loses says whether things are gone while something was not read that had been:
// then nobody knows whether they still exist.
func loses(before, now model.Graph) bool {
	if slices.Contains(before.Lacks, "Regions") && !slices.Contains(now.Lacks, "Regions") {
		return false
	}
	if !slices.ContainsFunc(now.Lacks, func(x string) bool {
		return !slices.ContainsFunc(before.Lacks, func(y string) bool { return x == y || strings.HasPrefix(x, y+" ") })
	}) {
		return false
	}
	there := map[string]bool{}
	for _, t := range now.Things {
		there[t.ID] = true
	}
	return slices.ContainsFunc(before.Things, func(t model.Thing) bool { return !there[t.ID] && t.ID != opentofu.InternetID })
}

func (s *Server) alone(id string) (func(), error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.busy[id] {
		return nil, problem{409, "busy", "This is already being read."}
	}
	s.busy[id] = true
	return func() { s.mu.Lock(); delete(s.busy, id); s.mu.Unlock() }, nil
}

// ConnectAccount is a permission to read with a sign-in, so only a human gives it.
func (s *Server) ConnectAccount(ctx context.Context, r ConnectAccountRequestObject) (ConnectAccountResponseObject, error) {
	place := text(r.Body.Place)
	if place != "" {
		if x, err := s.Store.Item(place); err != nil || x.Sort != "place" {
			return nil, problem{400, "unknown_place", "That place was not found, or it comes from code."}
		}
	}
	list, err := accounts.Open(ctx, r.Body.Provider, r.Body.Name)
	if err != nil {
		return nil, accountProblem(err)
	}
	if len(list) == 0 {
		return nil, accountProblem(program.ErrDenied)
	}
	out := ConnectAccount200JSONResponse{}
	var late []accounts.Account
	var first error
	for _, a := range list {
		p, err := s.connect(ctx, r.Body.Provider, r.Body.Name, place, a, "")
		if err != nil {
			late, first = append(late, a), cmp.Or(first, err)
			continue
		}
		out = append(out, project(p))
	}
	if len(out) == 0 {
		return nil, first
	}
	for _, a := range late { // one that cannot be read hides none of the others
		p, err := s.connect(ctx, r.Body.Provider, r.Body.Name, place, a, first.Error())
		if err != nil {
			return nil, err
		}
		out = append(out, project(p))
	}
	return out, nil
}

// connect adds a key to an account, and reads the account if it is new. With a
// problem it is not read: that was tried.
func (s *Server) connect(ctx context.Context, provider, name, place string, a accounts.Account, trouble string) (store.Project, error) {
	path := accountPath + provider + ":" + a.ID
	h := sha256.Sum256([]byte(path))
	id := "prj_" + hex.EncodeToString(h[:8])
	done, err := s.alone(id)
	if err != nil {
		return store.Project{}, err
	}
	defer done()
	p, err := s.Store.Project(id)
	fresh := errors.Is(err, store.ErrNotFound)
	if fresh {
		p = store.Project{ID: id, Name: accounts.Name(provider), Environment: a.Name, Path: path, Tool: accountTool}
		others, err := s.Store.Projects()
		if err != nil {
			return p, err
		}
		if slices.ContainsFunc(others, func(o store.Project) bool { return o.Tool == p.Tool && title(o) == title(p) }) { // names are not unique
			p.Environment += " " + a.ID[len(a.ID)-4:]
		}
	} else if err != nil {
		return p, err
	}
	key := store.Connection{Provider: provider, Name: name, Root: a.Root}
	had := len(p.Connections) > 0
	keys := append([]store.Connection{key}, slices.DeleteFunc(slices.Clone(p.Connections), func(c store.Connection) bool { return c.Name == name })...)
	slices.SortStableFunc(keys, func(x, y store.Connection) int { // the key that may do less is used first
		if x.Root == y.Root {
			return 0
		} else if x.Root {
			return 1
		}
		return -1
	})
	p.Connections = keys
	var g model.Graph
	if !fresh && !had {
		if g, err = s.Store.Graph(id); err != nil {
			g = model.Graph{}
		}
	}
	if (fresh || !had) && trouble == "" {
		if g, err = s.readAccount(ctx, p, g); err != nil {
			return p, err
		}
	}
	s.edits.Lock()
	defer s.edits.Unlock()
	person := who(ctx).Person
	if fresh {
		err = s.edited(ctx, "account.connected", id, title(p), store.Edit{Imported: id}, func() error {
			if _, _, err := s.Store.AddProject(p); err != nil {
				return err
			}
			if err := s.Store.Trust(id, person, "", keys); err != nil {
				return err
			}
			if place != "" {
				if err := s.Store.MoveProject(id, place); err != nil {
					return err
				}
			}
			if trouble != "" {
				if err := s.Store.SetProblem(id, trouble); err != nil {
					return err
				}
			}
			return s.Store.SaveGraph(id, g)
		})
	} else {
		if err = s.Store.Trust(id, person, "", keys); err == nil && !had {
			if err = s.saveGraph(ctx, id, g); err == nil {
				err = s.Store.SetProblem(id, trouble)
			}
		}
		if err == nil {
			err = s.record(ctx, "account.key_added", id, title(p))
		}
	}
	if err != nil {
		return p, err
	}
	return s.Store.Project(id)
}

// refreshAccount keeps what was read before when it cannot be read again.
func (s *Server) refreshAccount(ctx context.Context, p store.Project) error {
	done, err := s.alone(p.ID)
	if err != nil {
		return err
	}
	defer done()
	before, err := s.Store.Graph(p.ID)
	if err != nil {
		before = model.Graph{} // damaged: anything is better
	}
	g, err := s.readAccount(ctx, p, before)
	if err != nil {
		if e := s.Store.SetProblem(p.ID, err.Error()); e != nil {
			return e
		}
		return err
	}
	s.edits.Lock()
	defer s.edits.Unlock()
	if _, err := s.Store.Project(p.ID); err != nil { // forgotten meanwhile
		return err
	}
	if err := s.saveGraph(ctx, p.ID, g); err != nil {
		return err
	}
	if err := s.Store.SetProblem(p.ID, ""); err != nil {
		return err
	}
	s.forgetDraft(p.ID)
	return s.record(ctx, "account.read", p.ID, title(p))
}

// ForgetKey stops the use of one sign-in. The others still open the account.
func (s *Server) ForgetKey(ctx context.Context, r ForgetKeyRequestObject) (ForgetKeyResponseObject, error) {
	s.edits.Lock()
	defer s.edits.Unlock()
	p, err := s.Store.Project(r.ProjectID)
	if err != nil {
		return nil, err
	}
	if p.Tool != accountTool {
		return nil, problem{400, "invalid", "This is not an account."}
	}
	left := slices.DeleteFunc(slices.Clone(p.Connections), func(c store.Connection) bool { return c.Name == r.Body.Name })
	if len(left) == len(p.Connections) {
		return nil, problem{404, "not_found", "This account is not read with that sign-in."}
	}
	if len(left) == 0 {
		return nil, problem{409, "last_key", "It is the only one that opens this account. Connect another one first."}
	}
	if err := s.Store.Trust(p.ID, who(ctx).Person, "", left); err != nil {
		return nil, err
	}
	if p, err = s.Store.Project(p.ID); err != nil {
		return nil, err
	}
	return ForgetKey200JSONResponse(project(p)), s.record(ctx, "account.key_removed", p.ID, title(p))
}

func notAccount(p store.Project) error {
	if p.Tool == accountTool {
		return problem{400, "not_code", "This is an account, not code. It can be read again."}
	}
	return nil
}
