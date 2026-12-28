package opentofu

import (
	"maps"
	"slices"
)

var aws = &dialect{
	id: "aws", name: "AWS", kind: "cloud", prefix: "aws_",
	global: []string{"aws_iam_", "aws_route53_", "aws_cloudfront_", "aws_organizations_"},
	families: map[string]entry{
		"aws_s3_bucket_": {"policy", "Bucket setting", "stateless", detail, []string{"bucket"}},
		"aws_iam_":       {"identity", "", "stateless", detail, nil},
	},
	catalog: map[string]entry{
		"aws_vpc":                           {"zone", "Private network (VPC)", "stateless", zone, nil},
		"aws_subnet":                        {"zone", "Subnet", "stateless", zone, nil},
		"aws_instance":                      {"compute", "Server", "stateless", block_, nil},
		"aws_spot_instance_request":         {"compute", "Spot server", "stateless", block_, nil},
		"aws_autoscaling_group":             {"compute", "Server group", "stateless", block_, nil},
		"aws_ecs_cluster":                   {"compute", "Container cluster", "stateless", block_, nil},
		"aws_ecs_service":                   {"compute", "Container service", "stateless", block_, nil},
		"aws_eks_cluster":                   {"compute", "Kubernetes cluster", "unknown", block_, nil},
		"aws_eks_node_group":                {"compute", "Kubernetes servers", "stateless", block_, nil},
		"aws_lambda_function":               {"compute", "Function", "stateless", block_, nil},
		"aws_db_instance":                   {"database", "Database", "stateful", block_, nil},
		"aws_rds_cluster":                   {"database", "Database cluster", "stateful", block_, nil},
		"aws_rds_cluster_instance":          {"database", "Database server", "stateful", block_, nil},
		"aws_dynamodb_table":                {"database", "Table", "stateful", block_, nil},
		"aws_elasticache_cluster":           {"database", "Cache", "stateful", block_, nil},
		"aws_elasticache_replication_group": {"database", "Cache", "stateful", block_, nil},
		"aws_s3_bucket":                     {"storage", "Bucket", "stateful", block_, nil},
		"aws_efs_file_system":               {"storage", "Shared files", "stateful", block_, nil},
		"aws_ebs_volume":                    {"storage", "Disk", "stateful", block_, nil},
		"aws_ecr_repository":                {"storage", "Image registry", "stateful", block_, nil},
		"aws_lb":                            {"balancer", "Load balancer", "stateless", block_, nil},
		"aws_alb":                           {"balancer", "Load balancer", "stateless", block_, nil},
		"aws_elb":                           {"balancer", "Load balancer", "stateless", block_, nil},
		"aws_nat_gateway":                   {"gateway", "NAT gateway", "stateless", block_, nil},
		"aws_api_gateway_rest_api":          {"gateway", "API gateway", "stateless", block_, nil},
		"aws_apigatewayv2_api":              {"gateway", "API gateway", "stateless", block_, nil},
		"aws_cloudfront_distribution":       {"gateway", "Content delivery", "stateless", block_, nil},
		"aws_route53_zone":                  {"network", "Domain name", "stateless", block_, nil},
		"aws_sqs_queue":                     {"other", "Queue", "stateful", block_, nil},
		"aws_sns_topic":                     {"other", "Notifications", "stateless", block_, nil},
		"aws_kms_key":                       {"identity", "Encryption key", "stateful", block_, nil},
		"aws_secretsmanager_secret":         {"identity", "Secret", "stateful", block_, nil},

		"aws_internet_gateway":                {"gateway", "Internet gateway", "stateless", detail, []string{"vpc_id"}},
		"aws_eip":                             {"network", "Public address", "stateless", detail, nil},
		"aws_route_table":                     {"network", "Route table", "stateless", detail, []string{"vpc_id"}},
		"aws_route":                           {"network", "Route", "stateless", detail, []string{"route_table_id"}},
		"aws_route_table_association":         {"network", "Route table link", "stateless", detail, []string{"subnet_id", "gateway_id"}},
		"aws_security_group":                  {"policy", "Security group", "stateless", detail, []string{"vpc_id"}},
		"aws_security_group_rule":             {"policy", "Security rule", "stateless", detail, []string{"security_group_id"}},
		"aws_vpc_security_group_ingress_rule": {"policy", "Security rule (in)", "stateless", detail, []string{"security_group_id"}},
		"aws_vpc_security_group_egress_rule":  {"policy", "Security rule (out)", "stateless", detail, []string{"security_group_id"}},
		"aws_network_acl":                     {"policy", "Network rules", "stateless", detail, []string{"vpc_id"}},
		"aws_lb_listener":                     {"network", "Listener", "stateless", detail, []string{"load_balancer_arn"}},
		"aws_lb_listener_rule":                {"network", "Listener rule", "stateless", detail, []string{"listener_arn"}},
		"aws_lb_target_group":                 {"network", "Target group", "stateless", detail, []string{"vpc_id"}},
		"aws_lb_target_group_attachment":      {"network", "Target", "stateless", detail, []string{"target_group_arn"}},
		"aws_db_subnet_group":                 {"network", "Database subnets", "stateless", detail, nil},
		"aws_elasticache_subnet_group":        {"network", "Cache subnets", "stateless", detail, nil},
		"aws_db_parameter_group":              {"other", "Database settings", "stateless", detail, nil},
		"aws_launch_template":                 {"compute", "Server template", "stateless", detail, nil},
		"aws_key_pair":                        {"identity", "SSH public key", "stateless", detail, nil},
		"aws_route53_record":                  {"network", "Name", "stateless", detail, []string{"zone_id"}},
		"aws_volume_attachment":               {"storage", "Disk link", "stateless", detail, []string{"instance_id"}},
		"aws_secretsmanager_secret_version":   {"identity", "Secret value", "stateful", detail, []string{"secret_id"}},
	},
}

// awsZones nests subnets in their networks and decides which ones reach the internet, from the routes alone.
func awsZones(b *builder) {
	tableTier := map[string]string{}
	consider := func(table string, route map[string]any) {
		dest := first(route, "destination_cidr_block", "cidr_block", "destination_ipv6_cidr_block", "ipv6_cidr_block")
		if dest == nil {
			return // a prefix list or a local route
		}
		if s, ok := b.text(dest); ok && !everyone(s) {
			return
		}
		switch {
		case len(b.refs(route["gateway_id"], "aws_internet_gateway")) > 0:
			tableTier[table] = "public"
		case tableTier[table] == "public":
		case len(b.refs(route["nat_gateway_id"], "aws_nat_gateway")) > 0:
			tableTier[table] = "private"
		case tableTier[table] != "private":
			tableTier[table] = "unknown" // it leads somewhere we do not understand
		}
	}
	lost := false // a route whose table is not known could belong to any of them
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_route_table":
			if tableTier[a] == "" {
				tableTier[a] = "isolated"
			}
			for _, x := range list(r.Attrs["route"]) {
				if m, ok := x.(map[string]any); ok {
					consider(a, m)
				} else {
					tableTier[a] = "unknown"
				}
			}
		case "aws_route":
			tables := b.refs(r.Attrs["route_table_id"], "aws_route_table")
			for _, t := range tables {
				consider(t, r.Attrs)
			}
			lost = lost || len(tables) == 0
		}
	}
	for _, a := range b.order {
		if b.byAddr[a].Type == "aws_subnet" {
			b.things[a].Tier = "unknown"
		}
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		if r.Type != "aws_route_table_association" {
			continue
		}
		for _, s := range b.refs(r.Attrs["subnet_id"], "aws_subnet") {
			for _, t := range b.refs(r.Attrs["route_table_id"], "aws_route_table") {
				b.things[s].Tier = tableTier[t]
				if lost && tableTier[t] == "isolated" {
					b.things[s].Tier = "unknown"
				}
			}
		}
	}
	names := map[string]string{"public": "Public subnet", "private": "Private subnet", "isolated": "Isolated subnet"}
	for _, a := range b.order {
		if t := b.things[a]; t.Type == "aws_subnet" && names[t.Tier] != "" {
			t.Label = names[t.Tier]
		}
	}
	for _, a := range b.order {
		if r := b.byAddr[a]; r.Type == "aws_subnet" {
			if v := b.refs(r.Attrs["vpc_id"], "aws_vpc"); len(v) == 1 {
				b.things[a].Parent = v[0]
			}
		}
	}
}

// Where resources say which subnets, groups and networks they use. Any other
// mention, such as an environment variable, says nothing about placement.
var (
	awsSubnetAttrs = []string{"subnet_id", "subnet_ids", "subnets", "vpc_zone_identifier", "vpc_config", "vpc_options", "network_configuration",
		"network_interface", "network_interfaces", "subnet_mapping", "db_subnet_group_name", "subnet_group_name"}
	awsGroupAttrs = []string{"vpc_security_group_ids", "security_groups", "security_group_ids", "vpc_config", "vpc_options", "network_configuration",
		"network_interfaces"}
	// These always live in a network, even when the code does not say which.
	awsNetworked = map[string]bool{"aws_instance": true, "aws_spot_instance_request": true, "aws_autoscaling_group": true, "aws_ecs_service": true,
		"aws_eks_cluster": true, "aws_eks_node_group": true, "aws_db_instance": true, "aws_rds_cluster": true, "aws_rds_cluster_instance": true,
		"aws_elasticache_cluster": true, "aws_elasticache_replication_group": true, "aws_lb": true, "aws_alb": true, "aws_elb": true,
		"aws_nat_gateway": true}
)

func awsNetworkOf(b *builder, r *Resource) (subnets []string, network string, expected bool) {
	found := map[string]bool{}
	expected = awsNetworked[r.Type]
	for _, n := range awsSubnetAttrs {
		v, has := r.Attrs[n]
		expected = expected || (has && v != nil)
		for _, s := range b.refs(v, "aws_subnet") {
			found[s] = true
		}
		for _, g := range b.refs(v, "aws_db_subnet_group", "aws_elasticache_subnet_group") {
			for _, s := range b.refs(b.byAddr[g].Attrs["subnet_ids"], "aws_subnet") {
				found[s] = true
			}
		}
	}
	if v := b.refs(r.Attrs["vpc_id"], "aws_vpc"); len(v) == 1 {
		network = v[0]
	}
	return slices.Sorted(maps.Keys(found)), network, expected
}

// awsTraffic follows load balancers to what they serve.
func awsTraffic(b *builder) {
	targets := map[string][]string{}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_lb_target_group_attachment":
			for _, g := range b.refs(r.Attrs["target_group_arn"], "aws_lb_target_group") {
				targets[g] = append(targets[g], b.refs(r.Attrs["target_id"])...)
			}
		case "aws_autoscaling_group", "aws_ecs_service":
			v := []any{r.Attrs["target_group_arns"], r.Attrs["load_balancer"]}
			for _, g := range b.refs(v, "aws_lb_target_group") {
				targets[g] = append(targets[g], a)
			}
		case "aws_autoscaling_attachment":
			for _, g := range b.refs(r.Attrs["lb_target_group_arn"], "aws_lb_target_group") {
				targets[g] = append(targets[g], b.refs(r.Attrs["autoscaling_group_name"], "aws_autoscaling_group")...)
			}
		}
	}
	balancers := []string{"aws_lb", "aws_alb", "aws_elb"}
	send := func(lb string, actions any) {
		for _, g := range b.refs(actions, "aws_lb_target_group") {
			for _, t := range targets[g] {
				port, _ := b.text(b.byAddr[g].Attrs["port"])
				b.link(lb, t, "routes_to", port)
			}
		}
	}
	listenerLB := map[string]string{}
	for _, a := range b.order {
		r := b.byAddr[a]
		if slices.Contains(balancers, r.Type) && isFalse(r.Attrs["internal"]) {
			b.link(InternetID, a, "routes_to", "")
		}
		if r.Type == "aws_cloudfront_distribution" {
			b.link(InternetID, a, "routes_to", "")
			for _, o := range list(r.Attrs["origin"]) {
				if m, ok := o.(map[string]any); ok {
					o = m["domain_name"]
				}
				b.serves(a, o, "")
			}
		}
		if r.Type == "aws_elb" {
			for _, t := range b.refs(r.Attrs["instances"]) {
				b.link(a, t, "routes_to", "")
			}
		}
		if r.Type == "aws_lb_listener" {
			for _, lb := range b.refs(r.Attrs["load_balancer_arn"], balancers...) {
				listenerLB[a] = lb
				send(lb, r.Attrs["default_action"])
			}
		}
	}
	for _, a := range b.order {
		if r := b.byAddr[a]; r.Type == "aws_lb_listener_rule" {
			for _, l := range b.refs(r.Attrs["listener_arn"], "aws_lb_listener") {
				if listenerLB[l] != "" {
					send(listenerLB[l], r.Attrs["action"])
				}
			}
		}
	}
}

func awsPorts(b *builder, m map[string]any) string {
	proto, _ := b.text(first(m, "protocol", "ip_protocol"))
	if proto == "-1" || proto == "all" {
		return "every port"
	}
	from, ok1 := b.text(m["from_port"])
	to, ok2 := b.text(m["to_port"])
	switch {
	case !ok1 || !ok2:
		return "port not known"
	case from == to:
		return from
	}
	return from + "-" + to
}

// awsAccess reads security groups to say who may reach what.
func awsAccess(b *builder) {
	for _, a := range b.order {
		r := b.byAddr[a]
		if b.things[a].Prominence != block_ || dialectOf(r.Type) != aws || r.Type == "aws_security_group" {
			continue
		}
		sources := []*Resource{r}
		for _, n := range []string{"launch_template", "launch_configuration", "mixed_instances_policy"} {
			for _, l := range b.refs(r.Attrs[n], "aws_launch_template", "aws_launch_configuration") {
				sources = append(sources, b.byAddr[l])
			}
		}
		groups := map[string]bool{}
		for _, src := range sources {
			for _, n := range awsGroupAttrs {
				v := src.Attrs[n]
				found := b.refs(v, "aws_security_group")
				for _, sg := range found {
					groups[sg] = true
				}
				if len(found) == 0 && hasUnknown(v) {
					b.note("%s: which security rules apply to it is not known from the files.", a)
				}
			}
		}
		for sg := range groups {
			b.members[sg] = append(b.members[sg], a)
		}
	}
	allow := func(to, origin string, m map[string]any) {
		out := rule{origin: origin, port: awsPorts(b, m)}
		for _, k := range []string{"security_groups", "source_security_group_id", "referenced_security_group_id"} {
			found := b.refs(m[k], "aws_security_group")
			for _, sg := range found {
				out.from = append(out.from, b.members[sg]...)
			}
			out.unclear = out.unclear || (len(found) == 0 && m[k] != nil && hasUnknown(m[k]))
		}
		if self, _ := bare(m["self"]).(bool); self {
			out.from = append(out.from, b.members[to]...)
		}
		for _, k := range []string{"cidr_blocks", "ipv6_cidr_blocks", "cidr_ipv4", "cidr_ipv6"} {
			for _, c := range list(m[k]) {
				if s, ok := b.text(c); ok {
					out.ranges = append(out.ranges, s)
				} else {
					out.unclear = true
				}
			}
		}
		if len(list(m["prefix_list_ids"])) > 0 || m["prefix_list_id"] != nil {
			out.unclear = true
		}
		b.allow(b.members[to], out)
	}
	for _, a := range b.order {
		r := b.byAddr[a]
		switch r.Type {
		case "aws_security_group":
			for _, x := range list(r.Attrs["ingress"]) {
				if m, ok := x.(map[string]any); ok {
					allow(a, a, m)
				} else {
					b.note("%s: some of its rules are not known from the files.", a)
				}
			}
		case "aws_security_group_rule", "aws_vpc_security_group_ingress_rule":
			if typ, _ := bare(r.Attrs["type"]).(string); r.Type == "aws_security_group_rule" && typ != "ingress" {
				continue
			}
			groups := b.refs(r.Attrs["security_group_id"], "aws_security_group")
			if len(groups) == 0 {
				b.note("%s: which security group it belongs to is not known from the files.", a)
			}
			for _, to := range groups {
				allow(to, a, r.Attrs)
			}
		}
	}
}
