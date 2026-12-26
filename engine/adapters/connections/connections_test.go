package connections

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestNamesOfEveryProvider(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	t.Setenv("AWS_CONFIG_FILE", write("config", "[profile shop]\nregion = eu-west-3\n"))
	t.Setenv("AWS_SHARED_CREDENTIALS_FILE", filepath.Join(dir, "none"))
	t.Setenv("AZURE_CONFIG_DIR", dir)
	write("azureProfile.json", "\ufeff"+`{"installationId":"x","subscriptions":[
		{"id":"11111111-0000-0000-0000-000000000000","name":"Internal","state":"Enabled","user":{"name":"sara@example.com","type":"user"}},
		{"id":"22222222-0000-0000-0000-000000000000","name":"Same","state":"Enabled"},
		{"id":"33333333-0000-0000-0000-000000000000","name":"Same","state":"Enabled"},
		{"id":"44444444-0000-0000-0000-000000000000","name":"Closed","state":"Disabled"}]}`)
	want := []Connection{{"aws", "shop"}, {"azure", "Internal"}, {"azure", "Same (22222222-0000-0000-0000-000000000000)"}, {"azure", "Same (33333333-0000-0000-0000-000000000000)"}}
	got := All()
	if !slices.Equal(got, want) {
		t.Errorf("got %v", got)
	}
	env := Variables([]Connection{{"aws", "shop"}, {"azure", "Internal"}, {"azure", "gone"}})
	if !slices.Equal(env, []string{"AWS_PROFILE=shop", "ARM_SUBSCRIPTION_ID=11111111-0000-0000-0000-000000000000"}) {
		t.Errorf("got %v", env)
	}
	for _, c := range got {
		if strings.Contains(c.Name, "sara") {
			t.Error("the user's address was read")
		}
	}
}
