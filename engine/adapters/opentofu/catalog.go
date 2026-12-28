package opentofu

import (
	"strings"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// entry describes how a resource type appears in the world.
type entry struct {
	kind, label, data, prominence string
	owner                         []string // attributes naming the thing a detail belongs to
}

const (
	zone   = "zone"
	block_ = "block"
	detail = "detail"
)

func lookup(typ string) entry {
	if d := dialectOf(typ); d != nil {
		if e, ok := d.catalog[typ]; ok {
			return e
		}
		for prefix, e := range d.families {
			if strings.HasPrefix(typ, prefix) {
				if e.label == "" {
					e.label = human(strings.TrimPrefix(typ, prefix), "Access ")
				}
				return e
			}
		}
	}
	name := typ
	if _, rest, ok := strings.Cut(typ, "_"); ok {
		name = rest
	}
	// Still shown, as an "other" block whose data class is unknown.
	return entry{"other", human(name, ""), "unknown", block_, nil}
}

// About says what a type of resource is, in the words shared by all providers.
// known is false when only its name is understood.
func About(typ string) (t model.Thing, known bool) {
	e := lookup(typ)
	t = model.Thing{Type: typ, Kind: e.kind, Label: e.label, DataClass: e.data, Prominence: e.prominence}
	if d := dialectOf(typ); d != nil {
		t.Provider = d.id
	} else {
		t.Provider, _, _ = strings.Cut(typ, "_")
	}
	return t, e.kind != "other" || e.data != "unknown"
}

// usual is the resource that a person means when they only say what they want.
var usual = map[string]map[string]string{
	"aws":        {"compute": "aws_instance", "database": "aws_db_instance", "storage": "aws_s3_bucket", "balancer": "aws_lb"},
	"azure":      {"compute": "azurerm_linux_virtual_machine", "database": "azurerm_postgresql_flexible_server", "storage": "azurerm_storage_account", "balancer": "azurerm_lb"},
	"cloudflare": {"compute": "cloudflare_workers_script", "database": "cloudflare_d1_database", "storage": "cloudflare_r2_bucket", "balancer": "cloudflare_load_balancer"},
}

// Usual gives that type of resource, or nothing when no choice is obvious.
func Usual(provider, kind string) string { return usual[provider][kind] }

func human(s, prefix string) string {
	s = prefix + strings.ReplaceAll(s, "_", " ")
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// shown is the allow-list of attributes that may leave this package, with the
// words used for them. Everything else is dropped, whatever its name.
var shown = map[string]string{
	"instance_type": "Size", "instance_class": "Size", "node_type": "Size", "engine": "Engine",
	"engine_version": "Version", "allocated_storage": "Storage (GB)", "size": "Size",
	"multi_az": "Standby copy", "storage_encrypted": "Encrypted", "encrypted": "Encrypted",
	"publicly_accessible": model.OpenToInternet, "cidr_block": "Addresses", "availability_zone": "Zone",
	"instance_state": "State", "port": "Port", "protocol": "Protocol", "ip_protocol": "Protocol", "from_port": "From port", "to_port": "To port",
	"load_balancer_type": "Type", "internal": "Internal only", "desired_capacity": "Wanted", "min_size": "Minimum",
	"max_size": "Maximum", "desired_count": "Wanted", "runtime": "Runtime", "memory_size": "Memory (MB)",
	"timeout": "Timeout (s)", "launch_type": "Runs on", "billing_mode": "Billing", "deletion_protection": "Deletion protection",
	"backup_retention_period": "Backups kept (days)", "skip_final_snapshot": "Skips final backup",
	"destination_cidr_block": "Destination", "type": "Type", "storage_type": "Disk type", "num_cache_nodes": "Nodes", "num_cache_clusters": "Nodes", "proxied": "Goes through the proxy", "force_destroy": "Can be destroyed with its content",
}

var shownOrder = []string{"instance_state", "engine", "engine_version", "instance_type", "instance_class", "node_type", "type",
	"load_balancer_type", "internal", "desired_capacity", "min_size", "max_size", "desired_count", "launch_type", "runtime",
	"memory_size", "timeout", "num_cache_nodes", "num_cache_clusters", "allocated_storage", "storage_type", "size", "billing_mode", "multi_az", "storage_encrypted", "encrypted",
	"publicly_accessible", "proxied", "deletion_protection", "backup_retention_period", "skip_final_snapshot", "force_destroy",
	"cidr_block", "destination_cidr_block", "availability_zone", "protocol", "ip_protocol", "port", "from_port", "to_port"}
