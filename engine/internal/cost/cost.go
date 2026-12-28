// Package cost holds what a thing costs each month, and how that is known. It
// names no provider: each adapter gives the prices of its own.
package cost

import "github.com/chawkitariq/infrarium/engine/internal/model"

// Hours is the length of a month in every calculation.
const Hours = 730

// Asked is a thing whose price is wanted, with what is around it.
type Asked struct {
	Thing   model.Thing
	Region  string
	Zones   int     // of a load balancer: in how many subnets it is
	Traffic float64 // GB sent to the internet each month by each public load balancer
	Sent    float64 // GB that the things counted before already send
}

// Cost of one thing. Without Monthly it is not known, and Why says the reason.
type Cost struct {
	Monthly  *float64 `json:"monthly,omitempty"`
	Currency string   `json:"currency,omitempty"`
	Source   string   `json:"source"` // official, own or none
	Date     string   `json:"date,omitempty"`
	// Assumes and Why are words of the contract, which each screen translates.
	Assumes []string `json:"assumes"`
	Why     string   `json:"why,omitempty"`
	Sent    float64  `json:"-"` // GB to the internet that this price includes
}

func Unknown(why string) Cost { return Cost{Source: "none", Why: why, Assumes: []string{}} }

// Fact gives a fact of a thing, or "".
func Fact(t model.Thing, name string) string {
	for _, f := range t.Facts {
		if f.Name == name {
			return f.Value
		}
	}
	return ""
}
