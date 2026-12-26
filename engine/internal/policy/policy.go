// Package policy decides who may do what. It is plain code, never an AI.
package policy

import "slices"

// Caller is who is asking. An agent always acts for a person.
type Caller struct {
	Person string
	Role   string
	Actor  string // human or agent
}

// HumanOnly lists the operations refused to agents. A test keeps it equal to
// the x-human-only marks of the API contract.
var HumanOnly = []string{"removeProject", "moveProject", "trustProject", "changeItem", "removeItem", "confirmItem", "askItem"}

var allOperations = []string{"*"}

// roles is ready for teams. Today there is only the owner.
var roles = map[string][]string{"owner": allOperations}

// Allow returns "" or the reason for a refusal.
func Allow(c Caller, operation string) string {
	if c.Person == "" {
		return "Nobody is named as acting."
	}
	may := roles[c.Role]
	if !slices.Contains(may, "*") && !slices.Contains(may, operation) {
		return "This person may not do that."
	}
	if c.Actor != "human" && slices.Contains(HumanOnly, operation) {
		return "Only a human can do this. Ask the person you work for."
	}
	return ""
}
