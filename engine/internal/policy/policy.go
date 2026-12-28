// Package policy decides who may do what. It is plain code, never an AI.
package policy

import "slices"

// Caller is who is asking. An agent always acts for a person.
type Caller struct {
	Person string
	Role   string
	Actor  string // human or agent
	Agent  string // the agent's own identity, when it has one
	// Places are all an agent may see and work in. Empty means everything.
	Places []string
}

// HumanOnly lists the operations refused to agents. A test keeps it equal to
// the x-human-only marks of the API contract.
var HumanOnly = []string{"connectAccount", "trustProject", "forgetKey", "keepCode", "confirmItem", "askItem", "answerRequest", "addAgent", "changeAgent", "removeAgent", "renewKey", "chooseAI", "setView", "setPrice", "removePrice"}

// limited lists all that an agent with chosen places may do. Each of these
// operations keeps to those places. Anything new is refused until it does.
var limited = []string{"getStatus", "getWorld", "explainAccess", "addItem", "changeItem", "removeItem", "getView", "sayWork", "show", "askHuman", "listRequests", "getSelf", "recordUsage", "listChanges", "proposeChange", "getChange", "closeChange", "getCosts", "checkDesign"}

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
	if len(c.Places) > 0 && !slices.Contains(limited, operation) {
		return "This agent is limited to some places, and this reaches further. Ask the person you work for."
	}
	return ""
}
