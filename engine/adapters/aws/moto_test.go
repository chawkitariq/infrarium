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
	if os.Getenv("INFRARIUM_TEST_AWS_ENDPOINT") == "" {
		t.Fatal("give the address of the emulator in INFRARIUM_TEST_AWS_ENDPOINT")
	}
	start := time.Now()
	a, err := Open(context.Background(), name)
	if err != nil {
		t.Fatal(err)
	}
	more = []string{"--endpoint-url", os.Getenv("INFRARIUM_TEST_AWS_ENDPOINT")} // else some questions go to another address
	got, err := Read(context.Background(), name, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	t.Log(a, time.Since(start), got.Notes)
	if len(got.Lacks) > 0 {
		t.Error("not read: ", got.Lacks)
	}
	for _, f := range got.Found {
		b, _ := json.Marshal(f)
		if strings.Contains(string(b), "SECRET") {
			t.Error("a secret was read")
		}
		t.Log(string(b))
	}
}
