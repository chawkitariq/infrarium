package ssh

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestHostsAreAliasesOnly(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	dir := filepath.Join(home, ".ssh")
	_ = os.MkdirAll(filepath.Join(dir, "more"), 0o700)
	_ = os.WriteFile(filepath.Join(dir, "config"), []byte("Include more/*\nHost web db\n  HostName 192.0.2.1\nHost *\n  User x\nMatch exec \"touch ran\"\n"), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "more", "a"), []byte("Host=backup\n"), 0o600)
	if got := Hosts(); !slices.Equal(got, []string{"backup", "db", "web"}) {
		t.Errorf("got %v", got)
	}
}
