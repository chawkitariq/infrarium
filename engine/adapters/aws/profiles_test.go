package aws

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestProfilesAreNamesOnly(t *testing.T) {
	dir := t.TempDir()
	config, keys := filepath.Join(dir, "config"), filepath.Join(dir, "credentials")
	_ = os.WriteFile(config, []byte("[default]\nregion = eu-west-3\n[profile shop]\n[sso-session work]\n[profile \"my company\"]\nregion = eu-west-1\n[bare]\n"), 0o600)
	_ = os.WriteFile(keys, []byte("[my company]\n[old]\naws_secret_access_key = SEEDED-SECRET\n"), 0o600)
	t.Setenv("AWS_CONFIG_FILE", config)
	t.Setenv("AWS_SHARED_CREDENTIALS_FILE", keys)
	if got := Profiles(); !slices.Equal(got, []string{"default", "my company", "old", "shop"}) {
		t.Errorf("got %v", got)
	}
	if r := Region("my company"); r != "eu-west-1" {
		t.Error(r)
	}
}
