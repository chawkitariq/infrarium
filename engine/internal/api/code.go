package api

import (
	"context"
	"errors"
	"path/filepath"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/connections"
	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/internal/store"
	"github.com/chawkitariq/infrarium/engine/internal/world"
)

func draft(d opentofu.Draft, account string) CodeDraft {
	out := CodeDraft{Files: make([]struct {
		Name string `json:"name"`
		Text string `json:"text"`
	}, 0), Things: []string{}, Untold: append([]string{}, d.Hidden...), WrittenAt: d.At}
	for _, f := range d.Files {
		out.Files = append(out.Files, struct {
			Name string `json:"name"`
			Text string `json:"text"`
		}{f.Name, f.Text})
	}
	for _, id := range d.IDs {
		out.Things = append(out.Things, world.ThingID(account, id))
	}
	out.Left = make([]struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Why  string `json:"why"`
	}, len(d.Left))
	for i, l := range d.Left {
		out.Left[i].ID, out.Left[i].Name, out.Left[i].Why = world.ThingID(account, l.ID), l.Name, l.Why
	}
	return out
}

func (s *Server) account(id string) (store.Project, error) {
	p, err := s.Store.Project(id)
	if err == nil && p.Tool != accountTool {
		err = problem{400, "has_code", "This is already code."}
	}
	return p, err
}

func (s *Server) GetCode(_ context.Context, r GetCodeRequestObject) (GetCodeResponseObject, error) {
	if _, err := s.account(r.ProjectID); err != nil {
		return nil, err
	}
	s.mu.Lock()
	d := s.drafts[r.ProjectID]
	s.mu.Unlock()
	return GetCode200JSONResponse(draft(d, r.ProjectID)), nil
}

func (s *Server) WriteCode(ctx context.Context, r WriteCodeRequestObject) (WriteCodeResponseObject, error) {
	p, err := s.account(r.ProjectID)
	if err != nil {
		return nil, err
	}
	provider, id := accountOf(p)
	if provider != "aws" {
		return nil, problem{422, "cannot_write", "Code can only be written for AWS accounts for now."}
	}
	if opentofu.Version(ctx, "tofu") == "" {
		return nil, problem{422, "tofu_missing", "OpenTofu was not found on this computer."}
	}
	if len(p.Connections) == 0 {
		return nil, problem{422, "sign_in_ended", "Nothing opens this account any more."}
	}
	done, err := s.alone(p.ID)
	if err != nil {
		return nil, err
	}
	defer done()
	g, err := s.Store.Graph(p.ID)
	if err != nil {
		return nil, err
	}
	key := connections.Connection{Provider: provider, Name: p.Connections[0].Name}
	if !connections.Exists(key) {
		return nil, problem{422, "connection_gone", "The connection " + key.Name + " is no longer on this computer. Choose another one."}
	}
	run, cancel := context.WithTimeout(ctx, 30*time.Minute)
	defer cancel()
	d, err := opentofu.Write(run, opentofu.WriteOptions{Provider: provider, Account: id, Things: g.Things, Variables: connections.Variables([]connections.Connection{key}), WorkDir: s.WorkDir})
	if errors.Is(err, opentofu.ErrNothing) {
		return nil, problem{422, "nothing_to_write", "Nothing of this account can be put in code yet."}
	}
	if err != nil {
		return nil, problem{422, "code_failed", "The code could not be written: " + err.Error()}
	}
	if _, err := s.Store.Project(p.ID); err != nil { // forgotten meanwhile
		return nil, err
	}
	s.mu.Lock()
	s.drafts[p.ID] = d
	s.mu.Unlock()
	return WriteCode200JSONResponse(draft(d, p.ID)), s.record(ctx, "code.written", p.ID, title(p))
}

// KeepCode puts the code in the person's folder. What exists is attached to it
// the first time that the person approves a change of it, never here.
func (s *Server) KeepCode(ctx context.Context, r KeepCodeRequestObject) (KeepCodeResponseObject, error) {
	p, err := s.account(r.ProjectID)
	if err != nil {
		return nil, err
	}
	done, err := s.alone(p.ID)
	if err != nil {
		return nil, err
	}
	defer done()
	s.mu.Lock()
	d, there := s.drafts[p.ID]
	s.mu.Unlock()
	if !there {
		return nil, problem{404, "no_code", "No code was written for this account yet."}
	}
	dir := filepath.Clean(r.Body.Folder)
	if !filepath.IsAbs(dir) {
		return nil, problem{400, "invalid_path", "Give the full path of a folder."}
	}
	history, err := opentofu.Save(ctx, d.Files, dir)
	if err != nil {
		return nil, problem{400, "folder_not_empty", "Choose a new or an empty folder."}
	}
	in, err := s.ImportProject(ctx, ImportProjectRequestObject{Body: &ImportRequest{Path: dir, Directory: "."}})
	if err != nil {
		return nil, err
	}
	id := in.(ImportProject200JSONResponse).ID
	code, res, _, err := s.current(ctx, id)
	if err != nil {
		return nil, err
	}
	s.edits.Lock()
	defer s.edits.Unlock()
	// The person approved this very code, which Infrarium wrote.
	var with []store.Connection
	if len(p.Connections) > 0 {
		with = []store.Connection{{Provider: p.Connections[0].Provider, Name: p.Connections[0].Name}}
	}
	if err := s.Store.Trust(id, who(ctx).Person, res.Runs, with); err != nil {
		return nil, err
	}
	if err := s.saveGraph(ctx, id, d.Graph); err != nil {
		return nil, err
	}
	s.forgetDraft(p.ID)
	if err := s.record(ctx, "code.kept", id, title(code)); err != nil {
		return nil, err
	}
	if code, err = s.Store.Project(id); err != nil {
		return nil, err
	}
	return KeepCode200JSONResponse{Project: project(code), History: history}, nil
}

// forgetDraft is for when the account is read again or forgotten: what was
// proven before says nothing of what is there now.
func (s *Server) forgetDraft(id string) {
	s.mu.Lock()
	delete(s.drafts, id)
	s.mu.Unlock()
}
