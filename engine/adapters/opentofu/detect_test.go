package opentofu

import (
	"path/filepath"
	"testing"
)

func TestDetectFindsEnvironmentsNotModules(t *testing.T) {
	dir, err := filepath.Abs("../../../fixtures/shop-website")
	if err != nil {
		t.Fatal(err)
	}
	d, err := Detect(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(d.Environments) != 2 || d.Environments[0].VarFile != "env/production.tfvars" || d.Environments[1].Name != "staging" {
		t.Errorf("found %+v", d.Environments)
	}
	if d.Environments[0].Resources != 33 {
		t.Errorf("production has %d resources", d.Environments[0].Resources)
	}
	if empty, err := Detect(t.TempDir()); err != nil || len(empty.Environments) != 0 {
		t.Errorf("an empty folder gave %+v, %v", empty, err)
	}
}
