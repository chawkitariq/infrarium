// Package model holds the generic nouns of Infrarium: things and links.
// It must not name a provider or a tool.
package model

import "time"

type Provenance string

const (
	Live      Provenance = "live"
	Delayed   Provenance = "delayed"
	Declared  Provenance = "declared"
	Planned   Provenance = "planned"
	Simulated Provenance = "simulated"
	Estimated Provenance = "estimated"
)

// Names of facts that say who can reach a thing.
const (
	AlsoOpenTo     = "Also open to"
	OpenToInternet = "Open to the internet"
)

// Fact is a value that may be shown. It cannot exist without a provenance.
type Fact struct {
	Name       string     `json:"name"`
	Value      string     `json:"value"`
	Provenance Provenance `json:"provenance"`
	ObservedAt *time.Time `json:"observedAt,omitempty"`
}

type Thing struct {
	ID         string     `json:"id"`
	Address    string     `json:"address"`
	Parent     string     `json:"parent,omitempty"`
	Owner      string     `json:"owner,omitempty"`
	Kind       string     `json:"kind"`
	Provider   string     `json:"provider"`
	Type       string     `json:"type"`
	Label      string     `json:"label"`
	Name       string     `json:"name"`
	Zone       string     `json:"zone,omitempty"`
	Tier       string     `json:"tier,omitempty"`
	DataClass  string     `json:"dataClass"`
	Lifecycle  string     `json:"lifecycle"`
	Prominence string     `json:"prominence"`
	Provenance Provenance `json:"provenance"`
	File       string     `json:"file,omitempty"`
	Line       int        `json:"line,omitempty"`
	Facts      []Fact     `json:"facts"`
	Was        []Fact     `json:"was,omitempty"` // the values that a change replaces
	// Location says where it is, from the widest place to the narrowest.
	Location []Step `json:"location,omitempty"`
	// Real names what exists, so that the same thing read from code and from an
	// account is drawn once. Answers lists its addresses on the internet.
	Real    string   `json:"real,omitempty"`
	Answers []string `json:"answers,omitempty"`
	// Import is how a tool for code asks for it, to attach what exists.
	Import string `json:"import,omitempty"`
	// MadeBy names what makes and removes it by itself, such as a group of servers.
	MadeBy string `json:"madeBy,omitempty"`
}

// Toward is a link to something that another source may know.
type Toward struct {
	From  string `json:"from"`
	To    string `json:"to"` // an address on the internet
	Label string `json:"label,omitempty"`
}

// Step is one level of a location, such as a cloud, a region or a site.
type Step struct {
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Provider string `json:"provider,omitempty"`
}

type Link struct {
	From       string     `json:"from"`
	To         string     `json:"to"`
	Kind       string     `json:"kind"`
	Label      string     `json:"label,omitempty"`
	Provenance Provenance `json:"provenance"`
}

// Graph is what an adapter returns. Resources counts what the code manages, so
// that a reader can check that nothing was dropped.
type Graph struct {
	Resources  int        `json:"resources"`
	Things     []Thing    `json:"things"`
	Links      []Link     `json:"links"`
	Notes      []string   `json:"notes"`
	ReadAt     time.Time  `json:"readAt"`
	ComparedAt *time.Time `json:"comparedAt,omitempty"`
	Toward     []Toward   `json:"toward,omitempty"`
	Lacks      []string   `json:"lacks,omitempty"` // what could not be read in an account
}

// Place is one level of the whole infrastructure: a cloud, an account, a
// region, a site, or a group with any name. Places hold places, to any depth.
type Place struct {
	ID       string `json:"id"`
	Parent   string `json:"parent,omitempty"` // empty at the top
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Provider string `json:"provider,omitempty"`
	// Origin is "hand" for what a person or an agent declared, "code" for what
	// was read from a project.
	Origin string `json:"origin"`
	// Suggested is true until a human confirms what an agent declared.
	Suggested bool `json:"suggested"`
}
