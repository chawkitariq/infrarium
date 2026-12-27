package api

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/chawkitariq/infrarium/engine/internal/world"
)

// What is only true now is kept in memory: where the person is, and what each
// agent says it does.

const workFades = 5 * time.Minute

func (s *Server) GetView(ctx context.Context, _ GetViewRequestObject) (GetViewResponseObject, error) {
	s.now.Lock()
	v := s.view
	s.now.Unlock()
	w, _, _, err := s.visible(ctx)
	if err != nil {
		return nil, err
	}
	out := GetView200JSONResponse{}
	if v.Place != nil && exists(w, *v.Place) { // never names what this agent does not see
		out.Place = v.Place
	}
	if v.Selected != nil && there(w, *v.Selected) {
		out.Selected = v.Selected
	}
	return out, nil
}

func (s *Server) SetView(_ context.Context, r SetViewRequestObject) (SetViewResponseObject, error) {
	if len(text(r.Body.Place)) > 1000 || len(text(r.Body.Selected)) > 1000 {
		return nil, problem{400, "invalid", "That is not an id."}
	}
	s.now.Lock()
	defer s.now.Unlock()
	s.view = *r.Body
	return SetView200JSONResponse(s.view), nil
}

func (s *Server) working() []Work {
	s.now.Lock()
	defer s.now.Unlock()
	out := []Work{}
	for id, w := range s.work {
		if time.Since(w.At) > workFades {
			delete(s.work, id)
			continue
		}
		out = append(out, w)
	}
	slices.SortFunc(out, func(a, b Work) int { return strings.Compare(a.Agent, b.Agent) })
	return out
}

func (s *Server) ListWork(context.Context, ListWorkRequestObject) (ListWorkResponseObject, error) {
	return ListWork200JSONResponse(s.working()), nil
}

func (s *Server) SayWork(ctx context.Context, r SayWorkRequestObject) (SayWorkResponseObject, error) {
	c, title := who(ctx), text(&r.Body.Title)
	if c.Agent == "" {
		return nil, problem{400, "no_agent", "Only an agent with its own access can say what it does."}
	}
	if len([]rune(title)) > 120 || strings.ContainsFunc(title, unicode.IsControl) {
		return nil, problem{400, "invalid_text", "Write a shorter text, without special characters."}
	}
	about := text(r.Body.About)
	if about != "" {
		w, _, _, err := s.visible(ctx)
		if err != nil {
			return nil, err
		}
		if !there(w, about) {
			return nil, problem{404, "not_found", "Nothing has this id."}
		}
	}
	s.now.Lock()
	if title == "" {
		delete(s.work, c.Agent)
	} else {
		x := Work{Agent: c.Agent, Title: title, At: time.Now()}
		if about != "" {
			x.About = &about
		}
		s.work[c.Agent] = x
	}
	s.now.Unlock()
	// Not a change: the event only tells the window to look.
	mine := []Work{}
	for _, x := range s.working() {
		if x.Agent == c.Agent {
			mine = append(mine, x)
		}
	}
	return SayWork200JSONResponse(mine), s.record(ctx, "work.said", about, title)
}

// there also knows the details, which a panel can show.
func there(w world.World, x string) bool {
	return exists(w, x) || slices.ContainsFunc(w.Things, func(t world.Thing) bool { return t.ID == x })
}
