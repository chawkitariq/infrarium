package aws

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
)

// With the emulator of TestReadEmulator, and a tool and a provider that this
// computer can get, writes the code of what is there and proves it.
func TestWriteEmulator(t *testing.T) {
	name := os.Getenv("INFRARIUM_TEST_AWS")
	if name == "" || opentofu.Version(t.Context(), "tofu") == "" {
		t.Skip("no emulator, or no OpenTofu")
	}
	only, more = []string{"eu-west-3"}, []string{"--endpoint-url", os.Getenv("INFRARIUM_TEST_AWS_ENDPOINT")}
	a, err := Open(context.Background(), name)
	if err != nil {
		t.Fatal(err)
	}
	got, err := Read(context.Background(), name, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	g := opentofu.Observe(a.Name, got, time.Now())
	d, err := opentofu.Write(t.Context(), opentofu.WriteOptions{Provider: "aws", Account: a.ID, Things: g.Things, Variables: []string{"AWS_PROFILE=" + name}, WorkDir: t.TempDir()})
	for _, f := range d.Files {
		t.Logf("--- %s\n%s", f.Name, f.Text)
		if strings.Contains(f.Text, "SECRET") {
			t.Error("a secret is in the code")
		}
	}
	t.Log(d.Left, d.Hidden)
	if err != nil {
		t.Fatal(err)
	}
	if d.Imports < 15 || d.Imports != len(d.IDs) {
		t.Error(d.Imports, len(d.IDs))
	}
	real := map[string]bool{}
	for _, x := range g.Things {
		real[x.Real] = true
	}
	for _, x := range d.Graph.Things {
		if x.ID != "internet" && (x.Real == "" || !real[x.Real]) {
			t.Error("not recognized as the same:", x.ID, x.Real, x.Lifecycle)
		}
	}
	t.Log(d.Graph.Notes)
}
