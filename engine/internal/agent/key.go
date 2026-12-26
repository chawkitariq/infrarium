package agent

import (
	"encoding/json"
	"errors"
	"os"
	"strings"

	"github.com/zalando/go-keyring"
)

const service = "Infrarium AI key"

var (
	errNoStore = Problem{"no_store", "This computer has no safe place for the key that Infrarium can use. Put the key in an environment variable, and give its name."}
	errNoKey   = Problem{"no_key", "The key of this agent was not found. Give it again."}
)

// kept ties a key to the address it was given for, so that a changed setting
// can never send it somewhere else.
type kept struct{ Address, Key string }

// SaveKey puts a key in the system's own store, and nowhere else.
func SaveKey(id, address, key string) error {
	key = strings.TrimSpace(key)
	if key == "" || len(key) > 1000 || strings.ContainsAny(key, " \r\n\t") {
		return Problem{"bad_key", "That does not look like a key."}
	}
	b, _ := json.Marshal(kept{address, key})
	if keyring.Set(service, id, string(b)) != nil {
		return errNoStore
	}
	return nil
}

// ForgetKey is not an error when there is none.
func ForgetKey(id string) error {
	if err := keyring.Delete(service, id); err != nil && !errors.Is(err, keyring.ErrNotFound) {
		return errNoStore
	}
	return nil
}

// FindKey follows a reference: system, env:NAME or none.
func FindKey(id, address, reference string) (string, error) {
	if reference == "none" {
		return "", nil
	}
	if name, ok := strings.CutPrefix(reference, "env:"); ok {
		if k := strings.TrimSpace(os.Getenv(name)); k != "" {
			return k, nil
		}
		return "", Problem{"no_variable", "The environment variable " + name + " is empty, or did not exist when Infrarium started."}
	}
	s, err := keyring.Get(service, id)
	if errors.Is(err, keyring.ErrNotFound) {
		return "", errNoKey
	}
	if err != nil {
		return "", errNoStore
	}
	var k kept
	if json.Unmarshal([]byte(s), &k) != nil || k.Address != address {
		return "", errNoKey
	}
	return k.Key, nil
}
