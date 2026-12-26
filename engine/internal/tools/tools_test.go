package tools

import (
	"context"
	"encoding/json"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/policy"
)

// Agent first: whatever the API offers, an agent has too, unless only a human may do it.
func TestEveryOperationHasATool(t *testing.T) {
	contract, err := os.ReadFile("../../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	covered := map[string]bool{}
	for _, x := range All {
		for _, op := range x.Covers {
			covered[op] = true
		}
		if len(x.Description) < 40 || x.Title == "" || x.Schema == nil {
			t.Error(x.Name, "is not explained")
		}
	}
	all := map[string]bool{}
	for _, m := range regexp.MustCompile(`operationId: (\w+)`).FindAllStringSubmatch(string(contract), -1) {
		op := m[1]
		all[op] = true
		_, excused := NotTools[op]
		reserved := slices.Contains(policy.HumanOnly, op)
		if n := btoi(covered[op]) + btoi(excused) + btoi(reserved); n != 1 {
			t.Errorf("%s: tool %v, excused %v, human only %v", op, covered[op], excused, reserved)
		}
	}
	for op := range covered {
		if !all[op] {
			t.Error("a tool names an unknown operation:", op)
		}
	}
}

func btoi(b bool) int {
	if b {
		return 1
	}
	return 0
}

func TestUnknownArgumentsAreRefused(t *testing.T) {
	none := func(context.Context, string, string, any, any) error { t.Error("the engine was called"); return nil }
	for _, x := range All {
		if _, err := x.Run(t.Context(), none, json.RawMessage(`{"withn":"plc_1"}`)); err == nil {
			t.Error(x.Name)
		}
	}
}

func TestLongWorldsAreCut(t *testing.T) {
	call := func(_ context.Context, _, path string, _, out any) error {
		if w, ok := out.(*api.World); ok {
			for range 5000 {
				w.Things = append(w.Things, api.WorldThing{ID: "thg_1", Name: "a\nb", Prominence: "block"})
			}
		}
		return nil
	}
	for _, x := range [][2]string{{"world_overview", "{}"}, {"world_search", `{"text":"a"}`}} {
		y, _ := Find(x[0])
		out, err := y.Run(t.Context(), call, json.RawMessage(x[1]))
		if err != nil || strings.Count(out, "\n") > maxLines+20 || strings.Contains(out, "a\nb") {
			t.Error(x[0], err, len(out))
		}
	}
}
