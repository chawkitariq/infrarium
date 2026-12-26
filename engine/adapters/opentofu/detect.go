package opentofu

import (
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

type Environment struct {
	Name      string
	Directory string // relative to the project, with forward slashes
	VarFile   string // relative to Directory
	Resources int
	Problem   string // why it cannot be read
}

type Detection struct {
	Path         string
	Tool         string // "opentofu", "terraform" or "unknown"
	Environments []Environment
}

var skipDirs = map[string]bool{"node_modules": true, "vendor": true, "dist": true}

// Detect looks for root modules without running anything.
func Detect(path string) (Detection, error) {
	path, err := filepath.EvalSymlinks(path)
	if err != nil {
		return Detection{}, err
	}
	d := Detection{Path: path, Tool: "unknown", Environments: []Environment{}}
	var dirs []string
	json := map[string]bool{} // read later, with a note that says what is missing
	varFiles := map[string][]string{}
	err = filepath.WalkDir(path, func(p string, e fs.DirEntry, err error) error {
		if err != nil {
			if e != nil && e.IsDir() && p != path {
				return fs.SkipDir
			}
			return err
		}
		rel, _ := filepath.Rel(path, p)
		if e.IsDir() {
			if p != path && (strings.HasPrefix(e.Name(), ".") || skipDirs[e.Name()] || strings.Count(rel, string(filepath.Separator)) > 4) {
				return fs.SkipDir
			}
			return nil
		}
		dir := filepath.Dir(p)
		switch n := e.Name(); {
		case isCode(n) || isJSONCode(n):
			if strings.HasSuffix(n, ".tofu") {
				d.Tool = "opentofu"
			}
			json[dir] = json[dir] || isJSONCode(n)
			if !slices.Contains(dirs, dir) {
				dirs = append(dirs, dir)
			}
		case n == ".terraform.lock.hcl" && d.Tool == "unknown":
			if src, err := os.ReadFile(p); err == nil {
				if strings.Contains(string(src), "registry.opentofu.org/") {
					d.Tool = "opentofu"
				} else if strings.Contains(string(src), "registry.terraform.io/") {
					d.Tool = "terraform"
				}
			}
		case isVarFile(n):
			varFiles[dir] = append(varFiles[dir], p)
		}
		return nil
	})
	if err != nil {
		return d, err
	}

	r := newReader(path)
	used, strong, any := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, dir := range dirs {
		any[dir] = json[dir]
		files, err := r.parse(dir)
		if err != nil {
			any[dir] = true // still offered: importing it explains the error
			continue
		}
		for _, f := range files {
			for _, b := range f.body.Blocks {
				switch b.Type {
				case "provider":
					strong[dir] = true
				case "terraform":
					for _, x := range b.Body.Blocks {
						strong[dir] = strong[dir] || x.Type == "backend" || x.Type == "cloud"
					}
				case "resource":
					any[dir] = true
				case "module":
					any[dir] = true
					if a := b.Body.Attributes["source"]; a != nil {
						if v := value(a.Expr, nil); v.Type().FriendlyName() == "string" && v.IsKnown() && !v.IsNull() && strings.HasPrefix(v.AsString(), ".") {
							used[filepath.Join(dir, filepath.FromSlash(v.AsString()))] = true
						}
					}
				}
			}
		}
	}
	for _, dir := range dirs {
		if !strong[dir] && (!any[dir] || used[dir]) {
			continue
		}
		rel, _ := filepath.Rel(path, dir)
		name := filepath.Base(dir)
		if rel == "." {
			name = "default"
		}
		add := func(name, vars string) {
			env := Environment{Name: name, Directory: filepath.ToSlash(rel), VarFile: vars}
			if res, err := ReadStatic(path, dir, vars); err == nil {
				env.Resources = len(res.Resources)
			} else {
				env.Problem = err.Error()
			}
			d.Environments = append(d.Environments, env)
		}
		var vars []string
		vars = append(vars, varFiles[dir]...)
		for vd, list := range varFiles {
			if filepath.Dir(vd) == dir && !slices.Contains(dirs, vd) {
				vars = append(vars, list...)
			}
		}
		slices.Sort(vars)
		for _, v := range vars {
			vr, _ := filepath.Rel(dir, v)
			add(strings.TrimSuffix(strings.TrimSuffix(filepath.Base(v), ".json"), ".tfvars"), filepath.ToSlash(vr))
		}
		if len(vars) == 0 {
			add(name, "")
		}
	}
	tellApart(d.Environments)
	return d, nil
}

// tellApart adds the directory to a name that several environments share.
func tellApart(all []Environment) {
	times := map[string]int{}
	for _, e := range all {
		times[e.Name]++
	}
	for i, e := range all {
		if times[e.Name] < 2 || e.Directory == "." {
			continue
		}
		all[i].Name = e.Directory
		if e.VarFile != "" {
			all[i].Name += "/" + e.Name
		}
	}
}

// isVarFile finds files that must be named to be used, one for each environment.
func isVarFile(name string) bool {
	name = strings.TrimSuffix(name, ".json")
	return strings.HasSuffix(name, ".tfvars") && name != "terraform.tfvars" && !strings.HasSuffix(name, ".auto.tfvars")
}
