package aws

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"
)

// With INFRARIUM_TEST_AWS=profile, reads what a local emulator holds.
func TestReadEmulator(t *testing.T) {
	name := os.Getenv("INFRARIUM_TEST_AWS")
	if name == "" {
		t.Skip("no emulator")
	}
	only = []string{"eu-west-3", "us-east-1"}
	start := time.Now()
	a, err := Open(context.Background(), name)
	if err != nil {
		t.Fatal(err)
	}
	found, notes, err := Read(context.Background(), name)
	if err != nil {
		t.Fatal(err)
	}
	t.Log(a, time.Since(start), notes)
	for _, f := range found {
		b, _ := json.Marshal(f)
		if strings.Contains(string(b), "SECRET") {
			t.Error("a secret was read")
		}
		t.Log(string(b))
	}
}
