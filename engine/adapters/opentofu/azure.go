package opentofu

import (
	"maps"
	"slices"
	"strconv"
	"strings"
)

var azure = &dialect{
	id: "azure", name: "Azure", kind: "cloud", prefix: "azurerm_",
	global: []string{"azurerm_role_", "azurerm_dns_", "azurerm_private_dns_", "azurerm_management_group"},
	families: map[string]entry{
		"azurerm_role_":        {"identity", "", "stateless", detail, nil},
		"azurerm_dns_":         {"network", "Name", "stateless", detail, []string{"zone_name"}},
		"azurerm_private_dns_": {"network", "Private name", "stateless", detail, nil},
	},
	catalog: map[string]entry{
		"azurerm_virtual_network":                   {"zone", "Private network", "stateless", zone, nil},
		"azurerm_subnet":                            {"zone", "Subnet", "stateless", zone, nil},
		"azurerm_linux_virtual_machine":             {"compute", "Server", "stateless", block_, nil},
		"azurerm_windows_virtual_machine":           {"compute", "Server", "stateless", block_, nil},
		"azurerm_linux_virtual_machine_scale_set":   {"compute", "Server group", "stateless", block_, nil},
		"azurerm_windows_virtual_machine_scale_set": {"compute", "Server group", "stateless", block_, nil},
		"azurerm_kubernetes_cluster":                {"compute", "Kubernetes cluster", "unknown", block_, nil},
		"azurerm_kubernetes_cluster_node_pool":      {"compute", "Kubernetes servers", "stateless", block_, nil},
		"azurerm_container_group":                   {"compute", "Container service", "stateless", block_, nil},
		"azurerm_container_app":                     {"compute", "Container service", "stateless", block_, nil},
		"azurerm_linux_web_app":                     {"compute", "Web app", "stateless", block_, nil},
		"azurerm_windows_web_app":                   {"compute", "Web app", "stateless", block_, nil},
		"azurerm_linux_function_app":                {"compute", "Function", "stateless", block_, nil},
		"azurerm_windows_function_app":              {"compute", "Function", "stateless", block_, nil},
		"azurerm_postgresql_flexible_server":        {"database", "Database", "stateful", block_, nil},
		"azurerm_mysql_flexible_server":             {"database", "Database", "stateful", block_, nil},
		"azurerm_mssql_server":                      {"database", "Database server", "stateful", block_, nil},
		"azurerm_mssql_database":                    {"database", "Database", "stateful", block_, nil},
		"azurerm_cosmosdb_account":                  {"database", "Database", "stateful", block_, nil},
		"azurerm_redis_cache":                       {"database", "Cache", "stateful", block_, nil},
		"azurerm_storage_account":                   {"storage", "Storage account", "stateful", block_, nil},
		"azurerm_managed_disk":                      {"storage", "Disk", "stateful", block_, nil},
		"azurerm_container_registry":                {"storage", "Image registry", "stateful", block_, nil},
		"azurerm_lb":                                {"balancer", "Load balancer", "stateless", block_, nil},
		"azurerm_application_gateway":               {"balancer", "Load balancer", "stateless", block_, nil},
		"azurerm_nat_gateway":                       {"gateway", "NAT gateway", "stateless", block_, nil},
		"azurerm_virtual_network_gateway":           {"gateway", "Private connection (VPN)", "stateless", block_, nil},
		"azurerm_dns_zone":                          {"network", "Domain name", "stateless", block_, nil},
		"azurerm_key_vault":                         {"identity", "Secret store", "stateful", block_, nil},
		"azurerm_resource_group":                    {"other", "Resource group", "unknown", detail, nil},

		"azurerm_network_interface":                                  {"network", "Network card", "stateless", detail, nil},
		"azurerm_public_ip":                                          {"network", "Public address", "stateless", detail, nil},
		"azurerm_network_security_group":                             {"policy", "Security group", "stateless", detail, nil},
		"azurerm_network_security_rule":                              {"policy", "Security rule", "stateless", detail, []string{"network_security_group_name"}},
		"azurerm_network_interface_security_group_association":       {"policy", "Security group link", "stateless", detail, []string{"network_interface_id"}},
		"azurerm_subnet_network_security_group_association":          {"policy", "Security group link", "stateless", detail, []string{"subnet_id"}},
		"azurerm_route_table":                                        {"network", "Route table", "stateless", detail, nil},
		"azurerm_subnet_route_table_association":                     {"network", "Route table link", "stateless", detail, []string{"subnet_id"}},
		"azurerm_subnet_nat_gateway_association":                     {"network", "NAT gateway link", "stateless", detail, []string{"nat_gateway_id"}},
		"azurerm_nat_gateway_public_ip_association":                  {"network", "Public address link", "stateless", detail, []string{"nat_gateway_id"}},
		"azurerm_virtual_network_peering":                            {"network", "Network link", "stateless", detail, []string{"virtual_network_name"}},
		"azurerm_lb_rule":                                            {"network", "Load balancer rule", "stateless", detail, []string{"loadbalancer_id"}},
		"azurerm_lb_probe":                                           {"network", "Health check", "stateless", detail, []string{"loadbalancer_id"}},
		"azurerm_lb_backend_address_pool":                            {"network", "Target group", "stateless", detail, []string{"loadbalancer_id"}},
		"azurerm_network_interface_backend_address_pool_association": {"network", "Target", "stateless", detail, []string{"network_interface_id"}},
		"azurerm_service_plan":                                       {"compute", "App hosting plan", "stateless", detail, nil},
		"azurerm_storage_container":                                  {"storage", "Storage folder", "stateful", detail, []string{"storage_account_id", "storage_account_name"}},
		"azurerm_postgresql_flexible_server_database":                {"database", "Database content", "stateful", detail, []string{"server_id"}},
		"azurerm_postgresql_flexible_server_firewall_rule":           {"policy", "Security rule", "stateless", detail, []string{"server_id"}},
		"azurerm_mysql_flexible_server_firewall_rule":                {"policy", "Security rule", "stateless", detail, []string{"server_name"}},
		"azurerm_mssql_firewall_rule":                                {"policy", "Security rule", "stateless", detail, []string{"server_id"}},
		"azurerm_virtual_machine_data_disk_attachment":               {"storage", "Disk link", "stateless", detail, []string{"virtual_machine_id"}},
		"azurerm_key_vault_secret":                                   {"identity", "Secret", "stateful", detail, []string{"key_vault_id"}},
	},
}

// azureZones nests subnets in networks. Azure does not call a subnet public or
// private, so neither do we.
func azureZones(b *builder) {
	for _, a := range b.order {
		if r := b.byAddr[a]; r.Type == "azurerm_subnet" {
			b.things[a].Tier = "unknown"
			if v := b.refs(r.Attrs["virtual_network_name"], "azurerm_virtual_network"); len(v) == 1 {
				b.things[a].Parent = v[0]
			}
		}
	}
}

// Where resources say which subnet they are in.
var (
	azureSubnetAttrs = []string{"subnet_id", "subnet_ids", "vnet_subnet_id", "delegated_subnet_id", "default_node_pool", "network_interface",
		"gateway_ip_configuration", "frontend_ip_configuration", "ip_configuration", "infrastructure_subnet_id"}
	azureNetworked = []string{"azurerm_linux_virtual_machine", "azurerm_windows_virtual_machine", "azurerm_linux_virtual_machine_scale_set",
		"azurerm_windows_virtual_machine_scale_set", "azurerm_application_gateway"}
)

// azureCards lists the network cards of a server, which carry its addresses.
func azureCards(b *builder, r *Resource) []string {
	return b.refs(r.Attrs["network_interface_ids"], "azurerm_network_interface")
}

func azureNetworkOf(b *builder, r *Resource) (subnets []string, network string, expected bool) {
	found := map[string]bool{}
	sources := []*Resource{r}
	for _, c := range azureCards(b, r) {
		sources = append(sources, b.byAddr[c])
	}
	for _, src := range sources {
		for _, n := range azureSubnetAttrs {
			for _, s := range b.refs(src.Attrs[n], "azurerm_subnet") {
				found[s] = true
			}
		}
	}
	return slices.Sorted(maps.Keys(found)), "", slices.Contains(azureNetworked, r.Type)
}

// azureTraffic follows public addresses and load balancers to what they serve.
func azureTraffic(b *builder) {
	serverOf := map[string][]string{} // network card -> servers
	for _, a := range b.order {
		for _, c := range azureCards(b, b.byAddr[a]) {
			serverOf[c] = append(serverOf[c], a)
		}
	}
	served := map[string][]string{} // target group -> servers
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "azurerm_network_interface_backend_address_pool_association":
			for _, pool := range b.refs(r.Attrs["backend_address_pool_id"], "azurerm_lb_backend_address_pool") {
				for _, c := range b.refs(r.Attrs["network_interface_id"], "azurerm_network_interface") {
					served[pool] = append(served[pool], serverOf[c]...)
				}
			}
		case "azurerm_linux_virtual_machine_scale_set", "azurerm_windows_virtual_machine_scale_set":
			for _, pool := range b.refs(r.Attrs["network_interface"], "azurerm_lb_backend_address_pool") {
				served[pool] = append(served[pool], a)
			}
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "azurerm_lb", "azurerm_application_gateway":
			if len(b.refs(r.Attrs["frontend_ip_configuration"], "azurerm_public_ip")) > 0 {
				b.link(InternetID, a, "routes_to", "")
			}
		case "azurerm_lb_rule":
			port, _ := b.text(r.Attrs["backend_port"])
			for _, lb := range b.refs(r.Attrs["loadbalancer_id"], "azurerm_lb") {
				for _, pool := range b.refs(r.Attrs["backend_address_pool_ids"], "azurerm_lb_backend_address_pool") {
					for _, t := range served[pool] {
						b.link(lb, t, "routes_to", port)
					}
				}
			}
		}
	}
}

// opening is one source and port that a security group lets in.
type opening struct{ from, port string }

// azureAccess reads security groups. One can protect a subnet and another the
// network card inside it; then both must agree, so only what both clearly let
// in is drawn.
func azureAccess(b *builder) {
	onCard, onSubnet := map[string][]string{}, map[string][]string{}
	rules := map[string][]azureRule{}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "azurerm_network_interface_security_group_association":
			for _, c := range b.refs(r.Attrs["network_interface_id"], "azurerm_network_interface") {
				onCard[c] = append(onCard[c], b.refs(r.Attrs["network_security_group_id"], "azurerm_network_security_group")...)
			}
		case "azurerm_subnet_network_security_group_association":
			for _, s := range b.refs(r.Attrs["subnet_id"], "azurerm_subnet") {
				onSubnet[s] = append(onSubnet[s], b.refs(r.Attrs["network_security_group_id"], "azurerm_network_security_group")...)
			}
		case "azurerm_network_security_group":
			for _, x := range list(r.Attrs["security_rule"]) {
				if m, ok := x.(map[string]any); ok {
					rules[a] = append(rules[a], readAzureRule(b, a, m))
				} else {
					b.note("%s: some of its rules are not known from the files.", a)
				}
			}
		case "azurerm_network_security_rule":
			groups := b.refs(r.Attrs["network_security_group_name"], "azurerm_network_security_group")
			if name, ok := b.text(r.Attrs["network_security_group_name"]); ok && len(groups) == 0 {
				for _, g := range b.order {
					if x, _ := b.text(b.byAddr[g].Attrs["name"]); x == name && b.byAddr[g].Type == "azurerm_network_security_group" {
						groups = append(groups, g)
					}
				}
			}
			if len(groups) == 0 {
				b.note("%s: which security group it belongs to is not known from the files.", a)
			}
			for _, g := range groups {
				rules[g] = append(rules[g], readAzureRule(b, a, r.Attrs))
			}
		case "azurerm_postgresql_flexible_server_firewall_rule", "azurerm_mysql_flexible_server_firewall_rule", "azurerm_mssql_firewall_rule":
			azureDatabaseRule(b, a, r)
		}
	}
	open := map[string]map[opening]string{} // group -> what it lets in -> which rule says so
	for g, list := range rules {
		open[g] = azureOpenings(b, list)
	}
	for _, a := range b.order {
		if b.things[a].Prominence != block_ || dialectOf(b.byAddr[a].Type) != azure {
			continue
		}
		subnets, _, _ := azureNetworkOf(b, b.byAddr[a])
		var layers [][]string
		var cards, nets []string
		for _, c := range azureCards(b, b.byAddr[a]) {
			cards = append(cards, onCard[c]...)
		}
		cards = append(cards, b.refs(b.byAddr[a].Attrs["network_interface"], "azurerm_network_security_group")...)
		for _, s := range subnets {
			nets = append(nets, onSubnet[s]...)
		}
		for _, l := range [][]string{cards, nets} {
			if len(l) > 0 {
				layers = append(layers, l)
			}
		}
		if len(layers) == 0 {
			continue
		}
		all := func(l []string) map[opening]string {
			out := map[opening]string{}
			for _, g := range l {
				maps.Copy(out, open[g])
			}
			return out
		}
		first := all(layers[0])
		if len(layers) == 2 {
			second, agreed := all(layers[1]), map[opening]string{}
			for o, origin := range first {
				if second[o] != "" {
					agreed[o] = origin
				}
			}
			if len(agreed) != len(first) || len(agreed) != len(second) {
				b.note("%s: two security groups protect it and they differ. Only what both clearly let in is shown.", a)
			}
			first = agreed
		}
		for o, origin := range first {
			b.allow([]string{a}, rule{origin: origin, port: o.port, ranges: []string{o.from}})
		}
	}
}

type azureRule struct {
	origin         string
	inbound, allow bool
	protocol       string // "*" for all
	priority       float64
	sources, ports []string
	unclear        bool
}

func readAzureRule(b *builder, origin string, m map[string]any) azureRule {
	out := azureRule{origin: origin}
	word := func(k string) string { s, ok := b.text(m[k]); out.unclear = out.unclear || !ok; return s }
	out.inbound = !strings.EqualFold(word("direction"), "Outbound")
	out.allow = !strings.EqualFold(word("access"), "Deny")
	priority, known := bare(m["priority"]).(float64)
	out.priority, out.unclear = priority, out.unclear || !known
	out.protocol = strings.ToLower(word("protocol"))
	texts := func(keys ...string) (found []string) {
		for _, k := range keys {
			for _, v := range list(m[k]) {
				if s, ok := b.text(v); !ok {
					out.unclear = true
				} else if s != "" {
					found = append(found, s)
				}
			}
		}
		return found
	}
	for _, s := range texts("source_address_prefix", "source_address_prefixes") {
		switch strings.ToLower(s) {
		case "*", "any", "internet":
			s = "0.0.0.0/0"
		case "virtualnetwork":
			s = "its own network"
		case "azureloadbalancer":
			s = "the health checks of load balancers"
		}
		out.sources = append(out.sources, s)
	}
	for _, p := range texts("destination_port_range", "destination_port_ranges") {
		if p == "*" {
			p = "every port"
		}
		out.ports = append(out.ports, p)
	}
	for _, p := range texts("source_port_range", "source_port_ranges") {
		out.unclear = out.unclear || p != "*"
	}
	for _, d := range texts("destination_address_prefix", "destination_address_prefixes") {
		out.unclear = out.unclear || (d != "*" && !strings.EqualFold(d, "VirtualNetwork") && !everyone(d)) // only part of what it protects
	}
	for _, k := range []string{"source_application_security_group_ids", "destination_application_security_group_ids"} {
		out.unclear = out.unclear || len(list(m[k])) > 0
	}
	return out
}

// azureOpenings applies priorities: the first rule that matches decides.
func azureOpenings(b *builder, rules []azureRule) map[opening]string {
	out := map[opening]string{}
	for _, r := range rules {
		if !r.inbound || (!r.allow && !r.unclear) {
			continue
		}
		if r.unclear {
			b.note("%s: who it lets in is not fully known from the files.", r.origin)
			continue
		}
		for _, s := range r.sources {
			for _, p := range r.ports {
				closed, doubt := false, false
				for _, d := range rules {
					if !d.inbound || (d.allow && !d.unclear) || (d.priority > r.priority && !d.unclear) {
						continue
					}
					if d.unclear {
						doubt = true
						continue
					}
					if d.protocol != "*" && r.protocol != "*" && d.protocol != r.protocol {
						continue // closes something else
					}
					everyone := slices.Contains(d.sources, "0.0.0.0/0")
					if s == "0.0.0.0/0" && !everyone {
						continue // closed to a few, still open to the rest
					}
					whole := slices.Contains(d.ports, "every port") || slices.Contains(d.ports, p)
					source := (everyone || slices.Contains(d.sources, s)) && (d.protocol == "*" || d.protocol == r.protocol)
					closed = closed || (whole && source)
					doubt = doubt || slices.ContainsFunc(d.ports, func(q string) bool { return overlap(p, q) })
				}
				switch {
				case closed:
				case doubt:
					b.note("%s: another rule may close it, so it is not shown as open.", r.origin)
				default:
					out[opening{s, p}] = r.origin
				}
			}
		}
	}
	return out
}

// overlap says whether two port ranges share a port. When in doubt, they do.
func overlap(x, y string) bool {
	span := func(s string) (int, int, bool) {
		from, to, ranged := strings.Cut(s, "-")
		if !ranged {
			to = from
		}
		a, err1 := strconv.Atoi(from)
		z, err2 := strconv.Atoi(to)
		return a, z, err1 == nil && err2 == nil
	}
	a, z, ok1 := span(x)
	c, w, ok2 := span(y)
	return !ok1 || !ok2 || (a <= w && c <= z)
}

// azureDatabaseRule reads the address ranges a managed database accepts.
func azureDatabaseRule(b *builder, a string, r *Resource) {
	port := map[string]string{"azurerm_postgresql_flexible_server_firewall_rule": "5432", "azurerm_mysql_flexible_server_firewall_rule": "3306",
		"azurerm_mssql_firewall_rule": "1433"}[r.Type]
	var servers []string
	for _, s := range b.refs([]any{r.Attrs["server_id"], r.Attrs["server_name"]}) {
		if b.things[s].Kind == "database" {
			servers = append(servers, s)
		}
	}
	from, ok1 := b.text(r.Attrs["start_ip_address"])
	to, ok2 := b.text(r.Attrs["end_ip_address"])
	out := rule{origin: a, port: port, unclear: !ok1 || !ok2}
	switch {
	case out.unclear:
	case from == "0.0.0.0" && to == "255.255.255.255":
		out.ranges = []string{"0.0.0.0/0"}
	case from == "0.0.0.0" && to == from:
		out.ranges = []string{"every service in Azure, including those of other customers"}
	case from == to:
		out.ranges = []string{from}
	default:
		out.ranges = []string{from + " to " + to}
	}
	b.allow(servers, out)
}
