// Package cloudflare reads an account with cf, the command line of Cloudflare,
// and the sign-ins that it keeps.
package cloudflare

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/program"
)

type Account struct{ ID, Name string }

// All that is ever asked. Each only reads.
var questions = map[string]int{ // with how many answers fit on a page
	"accounts list": 50, "zones list": 50, "dns records list": 500, "workers list": 100, "pages list": 10, "r2 buckets list": 1000, "d1 list": 1000,
	"kv namespaces list": 100, "queues list": 100, "tunnels list": 100,
}

var (
	settings = []string{"DO_NOT_TRACK=1", "CI=true", "NO_COLOR=1"}
	profile  = regexp.MustCompile(`^[\w][\w.-]{0,100}$`)
	id       = regexp.MustCompile(`^[0-9a-f]{32}$`)
	pages    = regexp.MustCompile(`"total_pages":\s*(\d+)`)
	off      = regexp.MustCompile(`"code":\s*10042\b|[Pp]lease enable R2`) // not switched on is not a failure
	ended    = regexp.MustCompile(`(?i)profile .{0,150}not found|(token|session|login)\b.{0,40}expired`)
	pause    = 2 * time.Second
	cursor   = regexp.MustCompile(`"cursor":\s*"([\w=+/.-]+)"`)
)

// Profiles asks cf for the names of its sign-ins. It answers without any network.
func Profiles() []string {
	bin := program.Find("cf")
	if bin == "" {
		return nil
	}
	ctx, stop := context.WithTimeout(context.Background(), 10*time.Second)
	defer stop()
	b, _, err := program.Run(ctx, bin, settings, "auth", "list")
	var list []struct{ Name string }
	if err != nil || json.Unmarshal(b, &list) != nil {
		return nil
	}
	out := []string{}
	for _, p := range list {
		if profile.MatchString(p.Name) {
			out = append(out, p.Name)
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

type reader struct {
	bin, profile, account string
	turn                  chan struct{}
	mu                    sync.Mutex
	found                 []opentofu.Found
	notes                 map[string]bool
	stop, why             error
	lacks                 map[string]bool
	answered              int
}

func newReader(name, account string) (*reader, error) {
	bin := program.Find("cf")
	if bin == "" {
		return nil, program.ErrMissing
	}
	if !profile.MatchString(name) {
		return nil, program.ErrSignIn
	}
	return &reader{bin: bin, profile: name, account: account, turn: make(chan struct{}, 6), notes: map[string]bool{}, lacks: map[string]bool{}}, nil
}

// ask reads every page of a list.
func ask[T any](ctx context.Context, r *reader, question string, args ...string) ([]T, error) {
	size, known := questions[question]
	if !known {
		return nil, errors.New("this is never asked: " + question)
	}
	r.turn <- struct{}{}
	defer func() { <-r.turn }()
	env := slices.Clone(settings)
	if r.account != "" {
		env = append(env, "CLOUDFLARE_ACCOUNT_ID="+r.account)
	}
	var out []T
	next := ""
	for page := 1; page <= 200; page++ {
		all := append(strings.Fields(question), args...)
		all = append(all, "--per-page", strconv.Itoa(size), "--profile", r.profile)
		if next != "" {
			all = append(all, "--cursor", next)
		} else if page > 1 {
			all = append(all, "--page", strconv.Itoa(page))
		}
		b, said, err := program.Run(ctx, r.bin, env, all...)
		if err != nil && off.MatchString(said+string(b)) {
			return nil, nil
		}
		if err != nil {
			return out, reason(said+string(b), err)
		}
		var some []T
		if json.Unmarshal(b, &some) != nil {
			var in struct{ Buckets []T } // the one list that comes with a name
			if json.Unmarshal(b, &in) != nil {
				return out, program.ErrFailed
			}
			some = in.Buckets
		}
		out = append(out, some...)
		last := 0
		if m := pages.FindStringSubmatch(said); m != nil {
			last, _ = strconv.Atoi(m[1])
		}
		next = ""
		if m := cursor.FindStringSubmatch(said); m != nil {
			next = m[1]
		}
		switch {
		case len(some) == 0, next == "" && last > 0 && page >= last, next == "" && last == 0 && len(some) < size:
			return out, nil
		}
	}
	return out, errors.New("the list is too long to be read whole")
}

func reason(said string, err error) error {
	has := func(some ...string) bool {
		return slices.ContainsFunc(some, func(x string) bool { return strings.Contains(said, x) })
	}
	switch {
	case errors.Is(err, program.ErrTime):
		return err
	case has("Not logged in", "auth login", "auth create", `"status":401`, "Invalid access token") || ended.MatchString(said):
		return program.ErrSignIn
	case has(`"status":403`, "Authentication error", "permission", "not entitled"):
		return program.ErrDenied
	case has("fetch failed", "ENOTFOUND", "ECONNREFUSED", "ETIMEDOUT", "network"):
		return program.ErrUnreachable
	}
	return program.ErrFailed
}

// Open says which accounts a sign-in opens.
func Open(ctx context.Context, name string) ([]Account, error) {
	r, err := newReader(name, "")
	if err != nil {
		return nil, err
	}
	list, err := ask[Account](ctx, r, "accounts list")
	return slices.DeleteFunc(list, func(a Account) bool { return !id.MatchString(a.ID) }), err
}

func get[T any](ctx context.Context, r *reader, what, question string, args ...string) []T {
	out, err := ask[T](ctx, r, question, args...)
	if errors.Is(err, program.ErrFailed) || errors.Is(err, program.ErrUnreachable) { // it is often better a moment later
		time.Sleep(pause)
		out, err = ask[T](ctx, r, question, args...)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if err == nil {
		r.answered++
	} else {
		r.lacks[what] = true
		if r.why == nil || errors.Is(r.why, program.ErrDenied) {
			r.why = err
		}
		if errors.Is(err, program.ErrSignIn) {
			r.stop = err
		}
		r.notes[what+" could not be read: "+err.Error()+"."] = true
	}
	return out
}

func (r *reader) add(typ, id string, values map[string]any, also ...string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.found = append(r.found, opentofu.Found{Type: "cloudflare_" + typ, ID: id, Values: values, Also: also})
}

// Read reads one account. Nothing is changed there.
func Read(ctx context.Context, name, account string) (opentofu.Reading, error) {
	r, err := newReader(name, account)
	if err != nil {
		return opentofu.Reading{}, err
	}
	if !id.MatchString(account) {
		return opentofu.Reading{}, program.ErrFailed
	}
	type named struct{ ID, Name, Title, UUID string }
	var all sync.WaitGroup
	all.Go(func() {
		for _, z := range get[named](ctx, r, "Domains", "zones list", "--account-id", account) {
			if !id.MatchString(z.ID) {
				continue
			}
			r.add("zone", z.ID, map[string]any{"name": z.Name})
			all.Go(func() {
				for _, d := range get[struct {
					ID, Type, Name, Content string
					Proxied                 bool
				}](ctx, r, "Names of "+z.Name, "dns records list", "--zone", z.ID) {
					// The others hold texts, some of them secret, and lead nowhere.
					if d.Type == "A" || d.Type == "AAAA" || d.Type == "CNAME" {
						r.add("dns_record", d.ID, map[string]any{"zone_id": z.ID, "name": d.Name, "type": d.Type, "content": d.Content, "proxied": d.Proxied})
					}
				}
			})
		}
	})
	all.Go(func() {
		for _, w := range get[struct {
			ID, Name   string
			References struct {
				Domains []struct {
					Hostname string
					ZoneID   string `json:"zone_id"`
				}
			}
		}](ctx, r, "Functions", "workers list") {
			r.add("workers_script", w.Name, map[string]any{"script_name": w.Name, "account_id": account})
			for _, d := range w.References.Domains {
				r.add("workers_custom_domain", d.Hostname, map[string]any{"zone_id": d.ZoneID, "hostname": d.Hostname, "service": w.Name})
			}
		}
	})
	all.Go(func() {
		for _, p := range get[struct{ Name, Subdomain string }](ctx, r, "Web apps", "pages list") {
			r.add("pages_project", p.Name, map[string]any{"name": p.Name, "account_id": account}, p.Subdomain)
		}
	})
	all.Go(func() {
		for _, b := range get[named](ctx, r, "Buckets", "r2 buckets list") {
			r.add("r2_bucket", b.Name, map[string]any{"name": b.Name, "account_id": account})
		}
	})
	all.Go(func() {
		for _, d := range get[named](ctx, r, "Databases", "d1 list") {
			r.add("d1_database", d.UUID, map[string]any{"name": d.Name})
		}
	})
	all.Go(func() {
		for _, k := range get[named](ctx, r, "Tables", "kv namespaces list") {
			r.add("workers_kv_namespace", k.ID, map[string]any{"title": k.Title})
		}
	})
	all.Go(func() {
		for _, q := range get[struct {
			ID   string `json:"queue_id"`
			Name string `json:"queue_name"`
		}](ctx, r, "Queues", "queues list") {
			r.add("queue", q.ID, map[string]any{"name": q.Name})
		}
	})
	all.Go(func() {
		for _, t := range get[named](ctx, r, "Tunnels", "tunnels list", "--is-deleted=false") {
			r.add("zero_trust_tunnel_cloudflared", t.ID, map[string]any{"name": t.Name}, t.ID+".cfargotunnel.com")
		}
	})
	all.Wait()
	if r.stop != nil {
		return opentofu.Reading{}, r.stop
	}
	if ctx.Err() != nil {
		return opentofu.Reading{}, program.ErrTime
	}
	if r.answered == 0 && r.why != nil {
		return opentofu.Reading{}, r.why
	}
	notes := []string{"Routes from a domain to a function are not read yet, only its own domains."}
	for n := range r.notes {
		notes = append(notes, n)
	}
	slices.Sort(notes)
	slices.SortFunc(r.found, func(a, b opentofu.Found) int { return strings.Compare(a.Type+a.ID, b.Type+b.ID) })
	return opentofu.Reading{Found: r.found, Notes: notes, Lacks: slices.Sorted(maps.Keys(r.lacks))}, nil
}
