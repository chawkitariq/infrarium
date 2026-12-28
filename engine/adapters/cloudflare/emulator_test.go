package cloudflare

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// With INFRARIUM_TEST_CF set to the address of a local stand-in, uses the real cf.
func TestReadEmulator(t *testing.T) {
	at := os.Getenv("INFRARIUM_TEST_CF")
	if at == "" {
		t.Skip("no emulator")
	}
	settings = append(settings, "CLOUDFLARE_API_BASE_URL="+at)
	list, err := Open(context.Background(), "default")
	if err != nil || len(list) != 1 {
		t.Fatal(Profiles(), list, err)
	}
	found, notes, err := Read(context.Background(), "default", list[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	t.Log(notes)
	for _, f := range found {
		b, _ := json.Marshal(f)
		if strings.Contains(string(b), "SECRET") {
			t.Error("a secret was read")
		}
		t.Log(string(b))
	}
}
