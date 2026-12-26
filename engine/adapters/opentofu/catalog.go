package opentofu

import "strings"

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

// catalog is data, not logic. A type that is missing is still shown, as an
// "other" block whose data class is unknown.
var catalog = map[string]entry{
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
}

func lookup(typ string) entry {
	if e, ok := catalog[typ]; ok {
		return e
	}
	switch {
	case strings.HasPrefix(typ, "aws_s3_bucket_"):
		return entry{"policy", "Bucket setting", "stateless", detail, []string{"bucket"}}
	case strings.HasPrefix(typ, "aws_iam_"):
		return entry{"identity", human(strings.TrimPrefix(typ, "aws_iam_"), "Access "), "stateless", detail, nil}
	}
	name := typ
	if _, rest, ok := strings.Cut(typ, "_"); ok {
		name = rest
	}
	return entry{"other", human(name, ""), "unknown", block_, nil}
}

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
	"publicly_accessible": "Open to the internet", "cidr_block": "Addresses", "availability_zone": "Zone",
	"port": "Port", "protocol": "Protocol", "ip_protocol": "Protocol", "from_port": "From port", "to_port": "To port",
	"load_balancer_type": "Type", "internal": "Internal only", "desired_capacity": "Wanted", "min_size": "Minimum",
	"max_size": "Maximum", "desired_count": "Wanted", "runtime": "Runtime", "memory_size": "Memory (MB)",
	"timeout": "Timeout (s)", "launch_type": "Runs on", "billing_mode": "Billing", "deletion_protection": "Deletion protection",
	"backup_retention_period": "Backups kept (days)", "skip_final_snapshot": "Skips final backup",
	"destination_cidr_block": "Destination", "type": "Type", "force_destroy": "Can be destroyed with its content",
}

var shownOrder = []string{"engine", "engine_version", "instance_type", "instance_class", "node_type", "type",
	"load_balancer_type", "internal", "desired_capacity", "min_size", "max_size", "desired_count", "launch_type", "runtime",
	"memory_size", "timeout", "allocated_storage", "size", "billing_mode", "multi_az", "storage_encrypted", "encrypted",
	"publicly_accessible", "deletion_protection", "backup_retention_period", "skip_final_snapshot", "force_destroy",
	"cidr_block", "destination_cidr_block", "availability_zone", "protocol", "ip_protocol", "port", "from_port", "to_port"}
