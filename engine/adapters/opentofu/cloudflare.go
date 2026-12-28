package opentofu

var cloudflare = &dialect{
	id: "cloudflare", name: "Cloudflare", kind: "cloud", prefix: "cloudflare_",
	families: map[string]entry{
		"cloudflare_zone_":                          {"policy", "Domain setting", "stateless", detail, []string{"zone_id"}},
		"cloudflare_r2_bucket_":                     {"policy", "Bucket setting", "stateless", detail, []string{"bucket_name"}},
		"cloudflare_zero_trust_tunnel_cloudflared_": {"network", "Tunnel setting", "stateless", detail, []string{"tunnel_id"}},
		"cloudflare_zero_trust_access_":             {"identity", "", "stateless", detail, nil},
		"cloudflare_workers_":                       {"policy", "Function setting", "stateless", detail, []string{"script", "script_name", "service"}},
		"cloudflare_load_balancer_":                 {"network", "Load balancer setting", "stateless", detail, nil},
	},
	catalog: map[string]entry{
		"cloudflare_zone":                          {"network", "Domain name", "stateless", block_, nil},
		"cloudflare_load_balancer":                 {"balancer", "Load balancer", "stateless", block_, nil},
		"cloudflare_workers_script":                {"compute", "Function", "stateless", block_, nil},
		"cloudflare_worker":                        {"compute", "Function", "stateless", block_, nil},
		"cloudflare_pages_project":                 {"compute", "Web app", "stateless", block_, nil},
		"cloudflare_r2_bucket":                     {"storage", "Bucket", "stateful", block_, nil},
		"cloudflare_d1_database":                   {"database", "Database", "stateful", block_, nil},
		"cloudflare_workers_kv_namespace":          {"database", "Table", "stateful", block_, nil},
		"cloudflare_queue":                         {"other", "Queue", "stateful", block_, nil},
		"cloudflare_zero_trust_tunnel_cloudflared": {"gateway", "Private tunnel", "stateless", block_, nil},

		"cloudflare_dns_record":     {"network", "Name", "stateless", detail, []string{"zone_id"}},
		"cloudflare_record":         {"network", "Name", "stateless", detail, []string{"zone_id"}},
		"cloudflare_ruleset":        {"policy", "Security rule", "stateless", detail, []string{"zone_id"}},
		"cloudflare_page_rule":      {"policy", "Domain setting", "stateless", detail, []string{"zone_id"}},
		"cloudflare_pages_domain":   {"network", "Name", "stateless", detail, []string{"project_name"}},
		"cloudflare_queue_consumer": {"network", "Queue reader", "stateless", detail, []string{"queue_id"}},
		"cloudflare_workers_route":  {"network", "Route", "stateless", detail, []string{"zone_id"}},
	},
}

// cloudflareTraffic follows a domain to what answers for it. Only a proxied
// name carries traffic; the others just give an address.
func cloudflareTraffic(b *builder) {
	serves := func(zones []string, to any, label string) {
		for _, z := range zones {
			b.link(InternetID, z, "routes_to", "")
			for _, t := range b.refs(to) {
				if b.things[t].Prominence == block_ {
					b.link(z, t, "routes_to", label)
				}
			}
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		zones := b.refs(r.Attrs["zone_id"], "cloudflare_zone")
		switch r.Type {
		case "cloudflare_dns_record", "cloudflare_record":
			if on, _ := bare(r.Attrs["proxied"]).(bool); on {
				name, _ := b.text(r.Attrs["name"])
				serves(zones, []any{r.Attrs["content"], r.Attrs["value"]}, name)
			}
		case "cloudflare_workers_route":
			pattern, _ := b.text(r.Attrs["pattern"])
			serves(zones, []any{r.Attrs["script"], r.Attrs["script_name"]}, pattern)
		case "cloudflare_workers_custom_domain":
			name, _ := b.text(r.Attrs["hostname"])
			serves(zones, r.Attrs["service"], name)
		case "cloudflare_load_balancer":
			for _, z := range zones {
				b.link(InternetID, z, "routes_to", "")
				b.link(z, a, "routes_to", "")
			}
		}
	}
}
