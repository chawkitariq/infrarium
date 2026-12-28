package aws

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/chawkitariq/infrarium/engine/adapters/opentofu"
	"github.com/chawkitariq/infrarium/engine/adapters/program"
)

// Account is what a sign-in opens.
type Account struct {
	ID, Name string
	// Root is true for the key that may do everything.
	Root bool
}

// Everything that is ever asked. Each only reads, and --query keeps out what is
// not needed before it reaches this program, such as the variables of a function.
var questions = map[string]string{
	"sts get-caller-identity":                  "{Account:Account,Arn:Arn}",
	"iam list-account-aliases":                 "AccountAliases",
	"ec2 describe-regions":                     "Regions[].RegionName",
	"ec2 describe-vpcs":                        "Vpcs[].{ID:VpcId,CIDR:CidrBlock,Default:IsDefault,Tags:Tags[?Key=='Name']}",
	"ec2 describe-subnets":                     "Subnets[].{ID:SubnetId,VPC:VpcId,CIDR:CidrBlock,Zone:AvailabilityZone,Default:DefaultForAz,Tags:Tags[?Key=='Name']}",
	"ec2 describe-route-tables":                "RouteTables[].{ID:RouteTableId,VPC:VpcId,Tags:Tags[?Key=='Name'],Uses:Associations[].{ID:RouteTableAssociationId,Main:Main,Subnet:SubnetId},Routes:Routes[].{V4:DestinationCidrBlock,V6:DestinationIpv6CidrBlock,Gateway:GatewayId,NAT:NatGatewayId}}",
	"ec2 describe-internet-gateways":           "InternetGateways[].{ID:InternetGatewayId,VPC:Attachments[0].VpcId,Tags:Tags[?Key=='Name']}",
	"ec2 describe-nat-gateways":                "NatGateways[?State=='available'||State=='pending'].{ID:NatGatewayId,Subnet:SubnetId,IP:NatGatewayAddresses[0].PublicIp,Tags:Tags[?Key=='Name']}",
	"ec2 describe-security-groups":             "SecurityGroups[].{ID:GroupId,Name:GroupName,VPC:VpcId,In:IpPermissions[].{Protocol:IpProtocol,From:FromPort,To:ToPort,V4:IpRanges[].CidrIp,V6:Ipv6Ranges[].CidrIpv6,Groups:UserIdGroupPairs[].GroupId,Lists:PrefixListIds[].PrefixListId}}",
	"ec2 describe-instances":                   "Reservations[].Instances[?State.Name!='terminated'][].{ID:InstanceId,Size:InstanceType,Subnet:SubnetId,Zone:Placement.AvailabilityZone,Groups:SecurityGroups[].GroupId,IP:PublicIpAddress,DNS:PublicDnsName,Root:RootDeviceName,State:State.Name,Disks:BlockDeviceMappings[].{Device:DeviceName,Volume:Ebs.VolumeId},Tags:Tags[?Key=='Name'],Group:Tags[?Key=='aws:autoscaling:groupName']|[0].Value}",
	"ec2 describe-volumes":                     "Volumes[].{ID:VolumeId,Size:Size,Type:VolumeType,Zone:AvailabilityZone,Encrypted:Encrypted,Tags:Tags[?Key=='Name']}",
	"ec2 describe-addresses":                   "Addresses[].{ID:AllocationId,IP:PublicIp,Instance:InstanceId,Tags:Tags[?Key=='Name']}",
	"autoscaling describe-auto-scaling-groups": "AutoScalingGroups[].{Name:AutoScalingGroupName,ARN:AutoScalingGroupARN,Min:MinSize,Max:MaxSize,Wanted:DesiredCapacity,Subnets:VPCZoneIdentifier,Targets:TargetGroupARNs,Size:Instances[0].InstanceType}",
	"elbv2 describe-load-balancers":            "LoadBalancers[].{ARN:LoadBalancerArn,Name:LoadBalancerName,DNS:DNSName,Scheme:Scheme,Type:Type,Subnets:AvailabilityZones[].SubnetId,Groups:SecurityGroups}",
	"elbv2 describe-target-groups":             "TargetGroups[].{ARN:TargetGroupArn,Name:TargetGroupName,Port:Port,Protocol:Protocol,VPC:VpcId}",
	"elbv2 describe-listeners":                 "Listeners[].{ARN:ListenerArn,Port:Port,Protocol:Protocol,Targets:DefaultActions[].TargetGroupArn,More:DefaultActions[].ForwardConfig.TargetGroups[].TargetGroupArn}",
	"elbv2 describe-target-health":             "TargetHealthDescriptions[].Target.Id",
	"rds describe-db-instances":                "DBInstances[].{ID:DBInstanceIdentifier,ARN:DBInstanceArn,Engine:Engine,Version:EngineVersion,Size:DBInstanceClass,Storage:AllocatedStorage,Disk:StorageType,Copy:MultiAZ,Public:PubliclyAccessible,Encrypted:StorageEncrypted,Protected:DeletionProtection,Backups:BackupRetentionPeriod,Subnets:DBSubnetGroup.Subnets[].SubnetIdentifier,Groups:VpcSecurityGroups[].VpcSecurityGroupId,Cluster:DBClusterIdentifier,DNS:Endpoint.Address,Zone:AvailabilityZone}",
	"rds describe-db-clusters":                 "DBClusters[].{ID:DBClusterIdentifier,ARN:DBClusterArn,Engine:Engine,Version:EngineVersion,Encrypted:StorageEncrypted,Protected:DeletionProtection,Backups:BackupRetentionPeriod,Groups:VpcSecurityGroups[].VpcSecurityGroupId}",
	"elasticache describe-cache-clusters":      "CacheClusters[].{ID:CacheClusterId,ARN:ARN,Engine:Engine,Version:EngineVersion,Size:CacheNodeType,Nodes:NumCacheNodes,Groups:SecurityGroups[].SecurityGroupId}",
	"lambda list-functions":                    "Functions[].{Name:FunctionName,ARN:FunctionArn,Runtime:Runtime,Memory:MemorySize,Timeout:Timeout,Subnets:VpcConfig.SubnetIds,Groups:VpcConfig.SecurityGroupIds}",
	"ecs list-clusters":                        "clusterArns",
	"ecs list-services":                        "serviceArns",
	"ecs describe-services":                    "services[].{ARN:serviceArn,Name:serviceName,Wanted:desiredCount,Runs:launchType,Subnets:networkConfiguration.awsvpcConfiguration.subnets,Groups:networkConfiguration.awsvpcConfiguration.securityGroups,Targets:loadBalancers[].targetGroupArn}",
	"eks list-clusters":                        "clusters",
	"eks describe-cluster":                     "cluster.{Name:name,ARN:arn,Version:version,Subnets:resourcesVpcConfig.subnetIds,Groups:resourcesVpcConfig.securityGroupIds}",
	"dynamodb list-tables":                     "TableNames",
	"sqs list-queues":                          "QueueUrls",
	"sns list-topics":                          "Topics[].TopicArn",
	"efs describe-file-systems":                "FileSystems[].{ID:FileSystemId,ARN:FileSystemArn,Name:Name,Encrypted:Encrypted}",
	"ecr describe-repositories":                "repositories[].{Name:repositoryName,ARN:repositoryArn}",
	"apigatewayv2 get-apis":                    "Items[].{ID:ApiId,Name:Name,Address:ApiEndpoint}",
	"s3api list-buckets":                       "Buckets[].Name",
	"s3api get-bucket-location":                "LocationConstraint",
	"route53 list-hosted-zones":                "HostedZones[].{ID:Id,Name:Name,Private:Config.PrivateZone}",
	"cloudfront list-distributions":            "DistributionList.Items[].{ID:Id,ARN:ARN,DNS:DomainName,Origins:Origins.Items[].DomainName,Names:Aliases.Items}",
}

type reader struct {
	bin, profile string
	account      string // its number
	answered     int
	turn         chan struct{} // how many commands run at once

	mu      sync.Mutex
	found   []opentofu.Found
	notes   map[string]bool
	stop    error                  // that ends everything: the sign-in is over
	missing map[[2]string][]string // where, for what and why
	why     error                  // of the first that was missed
	lacks   map[string]bool        // what was not read
	lost    map[string]bool        // the regions that refused the sign-in
}

func newReader(profile string) (*reader, error) {
	bin := program.Find("aws")
	if bin == "" {
		return nil, program.ErrMissing
	}
	if !slices.Contains(Profiles(), profile) || strings.HasPrefix(profile, "-") {
		return nil, program.ErrSignIn
	}
	return &reader{bin: bin, profile: profile, turn: make(chan struct{}, min(max(runtime.NumCPU(), 4), 12)), notes: map[string]bool{}, lost: map[string]bool{}, missing: map[[2]string][]string{}, lacks: map[string]bool{}}, nil
}

func (r *reader) ask(ctx context.Context, region, question string, out any, args ...string) error {
	query, known := questions[question]
	if !known {
		return errors.New("this is never asked: " + question)
	}
	r.turn <- struct{}{}
	defer func() { <-r.turn }()
	all := append(strings.Fields(question), args...)
	all = append(all, "--query", query, "--output", "json", "--profile", r.profile, "--cli-connect-timeout", "10", "--cli-read-timeout", "30")
	if region != "" {
		all = append(all, "--region", region)
	}
	all = append(all, more...)
	// No page by page reading on a screen, no question to a person, and no
	// credentials of a machine it might run on.
	b, said, err := program.Run(ctx, r.bin, append(settings(), "AWS_PAGER=", "AWS_CLI_AUTO_PROMPT=off", "AWS_EC2_METADATA_DISABLED=true", "AWS_MAX_ATTEMPTS=4"), all...)
	if err != nil {
		return reason(said, err)
	}
	if len(strings.TrimSpace(string(b))) == 0 {
		return nil
	}
	if json.Unmarshal(b, out) != nil {
		return program.ErrFailed
	}
	return nil
}

func reason(said string, err error) error {
	has := func(some ...string) bool {
		return slices.ContainsFunc(some, func(x string) bool { return strings.Contains(said, x) })
	}
	switch {
	case errors.Is(err, program.ErrTime):
		return err
	case has("Could not connect", "Connection was closed", "timed out", "Failed to connect", "SSL validation failed", "Connection reset", "Connection aborted", "Name or service not known", "getaddrinfo"):
		return program.ErrUnreachable
	case has("AccessDenied", "UnauthorizedOperation", "AuthorizationError", "not authorized", "NotAuthorized"):
		return program.ErrDenied
	case has("ExpiredToken", "InvalidClientTokenId", "Token has expired", "SSO", "sso login", "aws login", "Unable to locate credentials", "AuthFailure", "SignatureDoesNotMatch", "UnrecognizedClient",
		"could not be found", "Partial credentials", "RefreshError", "LoginRefresh", "MultiFactorAuthentication", "EOF when reading a line"):
		return program.ErrSignIn
	}
	return program.ErrFailed
}

// settings lets a person keep their files elsewhere, as their own tool does.
func settings() []string {
	var out []string
	for _, k := range []string{"AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_LOGIN_CACHE_DIRECTORY"} {
		if v := os.Getenv(k); v != "" {
			out = append(out, k+"="+v)
		}
	}
	return out
}

// Open says which account a sign-in opens.
func Open(ctx context.Context, profile string) (Account, error) {
	r, err := newReader(profile)
	if err != nil {
		return Account{}, err
	}
	var me struct{ Account, Arn string }
	if err := r.ask(ctx, "", "sts get-caller-identity", &me); err != nil {
		return Account{}, err
	}
	if !regexp.MustCompile(`^\d{12}$`).MatchString(me.Account) {
		return Account{}, program.ErrFailed
	}
	a := Account{ID: me.Account, Name: me.Account, Root: strings.HasSuffix(me.Arn, ":root")}
	var names []string
	if r.ask(ctx, "", "iam list-account-aliases", &names) == nil && len(names) > 0 {
		a.Name = names[0] // a name is a comfort: without the right to read it, the number does
	}
	return a, nil
}

var (
	regionName = regexp.MustCompile(`^[a-z]{2}(-[a-z]+)+-\d+$`)
	argument   = regexp.MustCompile(`^[\w.:/@+=,-]{1,400}$`)
)

type tags []struct{ Key, Value string }

func (t tags) attrs() map[string]any {
	if len(t) == 0 {
		return nil
	}
	return map[string]any{"Name": t[0].Value}
}

func (r *reader) add(f ...opentofu.Found) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, x := range f {
		for k, v := range x.Values { // nothing is said of what is not set
			switch y := v.(type) {
			case string:
				if y == "" {
					delete(x.Values, k)
				}
			case []string:
				if len(y) == 0 {
					delete(x.Values, k)
				}
			case map[string]any:
				if len(y) == 0 {
					delete(x.Values, k)
				}
			}
		}
		x.Also = slices.DeleteFunc(x.Also, func(s string) bool { return s == "" })
		r.found = append(r.found, x)
	}
}

// missed keeps a trace of what could not be read. It never ends silently.
func (r *reader) missed(what, region string, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err == nil {
		r.answered++
		return
	}
	if r.why == nil || errors.Is(r.why, program.ErrDenied) {
		r.why = err
	}
	if errors.Is(err, program.ErrSignIn) {
		// One region may refuse by itself, for a while after it is switched on.
		if r.lost[region] = true; len(r.lost) > 2 || region == "" {
			r.stop = err
		}
	}
	if errors.Is(err, program.ErrDenied) { // the same everywhere, so said once
		r.notes[what+" could not be read: "+err.Error()+"."] = true
		r.lacks[what] = true
		return
	}
	r.lacks[what+" "+region] = true
	k := [2]string{what, err.Error()}
	r.missing[k] = append(r.missing[k], region)
}

func get[T any](ctx context.Context, r *reader, what, region, question string, args ...string) []T {
	var out []T
	for _, a := range args {
		if !argument.MatchString(a) {
			return nil
		}
	}
	err := r.ask(ctx, region, question, &out, args...)
	if errors.Is(err, program.ErrFailed) || errors.Is(err, program.ErrUnreachable) { // it is often better a moment later
		select {
		case <-ctx.Done():
		case <-time.After(pause):
			out = nil
			err = r.ask(ctx, region, question, &out, args...)
		}
	}
	r.missed(what, region, err)
	return out
}

// Read reads one account, in every region it uses. Nothing is changed there.
func Read(ctx context.Context, profile, account string) (opentofu.Reading, error) {
	r, err := newReader(profile)
	if err != nil {
		return opentofu.Reading{}, err
	}
	r.account = account
	var regions []string
	if err := r.ask(ctx, "us-east-1", "ec2 describe-regions", &regions); err != nil && !errors.Is(err, program.ErrDenied) {
		return opentofu.Reading{}, err
	} else if err != nil {
		if home := Region(profile); home != "" {
			regions = []string{home}
			r.notes["Only "+home+" was read: "+err.Error()+", so the other regions are not known."] = true
			r.lacks["Regions"] = true
		} else {
			return opentofu.Reading{}, err
		}
	}
	ctx, end := context.WithCancel(ctx)
	defer end()
	var all sync.WaitGroup
	each := func(f func()) {
		all.Go(func() {
			f()
			r.mu.Lock()
			over := r.stop != nil
			r.mu.Unlock()
			if over {
				end()
			}
		})
	}
	each(func() { r.world(ctx) })
	for _, in := range regions {
		if !regionName.MatchString(in) || only != nil && !slices.Contains(only, in) {
			continue
		}
		for _, part := range []func(context.Context, string){r.network, r.servers, r.balancers, r.databases, r.functions, r.containers, r.others} {
			each(func() { part(ctx, in) })
		}
	}
	all.Wait()
	if r.stop != nil {
		return opentofu.Reading{}, r.stop
	}
	if err := ctx.Err(); err != nil {
		return opentofu.Reading{}, program.ErrTime
	}
	if r.answered == 0 && r.why != nil { // an account that says nothing is not an empty one
		return opentofu.Reading{}, r.why
	}
	found := r.used()
	notes := []string{}
	for n := range r.notes {
		notes = append(notes, n)
	}
	for k, where := range r.missing {
		slices.Sort(where)
		in := " in " + where[0]
		if n := len(slices.Compact(where)); n > 1 {
			in = fmt.Sprintf(" in %d regions", n)
		} else if where[0] == "" {
			in = ""
		}
		notes = append(notes, k[0]+in+" could not be read: "+k[1]+".")
	}
	slices.Sort(notes)
	slices.SortFunc(found, func(a, b opentofu.Found) int {
		return cmp.Or(cmp.Compare(a.Region, b.Region), cmp.Compare(a.Type, b.Type), cmp.Compare(a.ID, b.ID))
	})
	return opentofu.Reading{Found: found, Notes: notes, Lacks: slices.Sorted(maps.Keys(r.lacks))}, nil
}

var (
	only  []string // regions, in tests
	more  []string // arguments, in tests
	pause = 2 * time.Second
)

// The provider puts these in every region by itself.
var given = []string{"aws_vpc", "aws_subnet", "aws_internet_gateway", "aws_route_table", "aws_route_table_association", "aws_security_group"}

// used leaves out the networks that the provider put there and nothing uses.
func (r *reader) used() []opentofu.Found {
	in := map[string]string{} // the network that each part of one belongs to
	unused := map[string]bool{}
	for _, f := range r.found {
		if f.Type == "aws_vpc" && f.Values["given"] == true {
			in[f.ID], unused[f.ID] = f.ID, true
		}
	}
	for _, key := range []string{"vpc_id", "subnet_id"} { // an association only names its subnet
		for _, f := range r.found {
			if up, _ := f.Values[key].(string); slices.Contains(given, f.Type) && in[up] != "" {
				in[f.ID] = in[up]
			}
		}
	}
	var uses func(v any)
	uses = func(v any) {
		switch x := v.(type) {
		case string:
			delete(unused, in[x])
		case []string:
			for _, e := range x {
				delete(unused, in[e])
			}
		case []any:
			for _, e := range x {
				uses(e)
			}
		case map[string]any:
			for _, e := range x {
				uses(e)
			}
		}
	}
	for _, f := range r.found {
		if in[f.ID] == "" {
			uses(f.Values)
		} else if f.Values["given"] == false { // someone added it there
			delete(unused, in[f.ID])
		}
	}
	for _, f := range r.found { // what could not be read may be in it
		for _, what := range []string{"Servers", "Databases", "Load balancers", "Functions", "Caches", "Container services"} {
			if r.lacks[what+" "+f.Region] {
				delete(unused, in[f.ID])
			}
		}
	}
	if n := len(unused); n > 0 {
		r.notes[fmt.Sprintf("%d networks that AWS puts in every region by itself are not drawn: nothing was found in them.", n)] = true
	}
	out := []opentofu.Found{}
	for _, f := range r.found {
		if !unused[in[f.ID]] {
			delete(f.Values, "given")
			out = append(out, f)
		}
	}
	return out
}

func (r *reader) network(ctx context.Context, in string) {
	for _, x := range get[struct {
		ID, CIDR string
		Default  bool
		Tags     tags
	}](ctx, r, "Networks", in, "ec2 describe-vpcs") {
		r.add(opentofu.Found{Type: "aws_vpc", ID: x.ID, Region: in, Values: map[string]any{"cidr_block": x.CIDR, "tags": x.Tags.attrs(), "given": x.Default}})
	}
	subnets := get[struct {
		ID, VPC, CIDR, Zone string
		Default             bool
		Tags                tags
	}](ctx, r, "Subnets", in, "ec2 describe-subnets")
	for _, x := range subnets {
		r.add(opentofu.Found{Type: "aws_subnet", ID: x.ID, Region: in, Values: map[string]any{"cidr_block": x.CIDR, "vpc_id": x.VPC, "availability_zone": x.Zone, "tags": x.Tags.attrs(), "given": x.Default}})
	}
	main, own := map[string]string{}, map[string]bool{}
	for _, x := range get[struct {
		ID, VPC string
		Tags    tags
		Uses    []struct {
			ID, Subnet string
			Main       bool
		}
		Routes []struct{ V4, V6, Gateway, NAT string }
	}](ctx, r, "Route tables", in, "ec2 describe-route-tables") {
		routes := []any{}
		for _, y := range x.Routes {
			m := map[string]any{"cidr_block": cmp.Or(y.V4, y.V6)}
			if y.NAT != "" {
				m["nat_gateway_id"] = y.NAT
			} else if y.Gateway != "" {
				m["gateway_id"] = y.Gateway
			}
			if y.Gateway != "local" && m["cidr_block"] != "" {
				routes = append(routes, m)
			}
		}
		r.add(opentofu.Found{Type: "aws_route_table", ID: x.ID, Region: in, Values: map[string]any{"vpc_id": x.VPC, "route": routes, "tags": x.Tags.attrs()}})
		for _, u := range x.Uses {
			if u.Main {
				main[x.VPC] = x.ID
			} else if u.Subnet != "" {
				own[u.Subnet] = true
				r.add(opentofu.Found{Type: "aws_route_table_association", ID: u.ID, Region: in, Import: u.Subnet + "/" + x.ID, Values: map[string]any{"subnet_id": u.Subnet, "route_table_id": x.ID}})
			}
		}
	}
	for _, x := range subnets {
		if !own[x.ID] && main[x.VPC] != "" {
			r.add(opentofu.Found{Type: "aws_route_table_association", ID: "main-" + x.ID, Region: in, Implied: true, Values: map[string]any{"subnet_id": x.ID, "route_table_id": main[x.VPC]}})
		}
	}
	for _, x := range get[struct {
		ID, VPC string
		Tags    tags
	}](ctx, r, "Internet gateways", in, "ec2 describe-internet-gateways") {
		r.add(opentofu.Found{Type: "aws_internet_gateway", ID: x.ID, Region: in, Values: map[string]any{"vpc_id": x.VPC, "tags": x.Tags.attrs()}})
	}
	for _, x := range get[struct {
		ID, Subnet, IP string
		Tags           tags
	}](ctx, r, "NAT gateways", in, "ec2 describe-nat-gateways") {
		r.add(opentofu.Found{Type: "aws_nat_gateway", ID: x.ID, Region: in, Values: map[string]any{"subnet_id": x.Subnet, "tags": x.Tags.attrs()}})
	}
	for _, x := range get[struct {
		ID, Name, VPC string
		In            []struct {
			Protocol              string
			From, To              *int
			V4, V6, Groups, Lists []string
		}
	}](ctx, r, "Security groups", in, "ec2 describe-security-groups") {
		rules := []any{}
		for _, y := range x.In {
			m := map[string]any{"protocol": y.Protocol, "self": slices.Contains(y.Groups, x.ID)}
			if y.From != nil && y.To != nil {
				m["from_port"], m["to_port"] = *y.From, *y.To
			}
			for k, v := range map[string][]string{"cidr_blocks": y.V4, "ipv6_cidr_blocks": y.V6, "prefix_list_ids": y.Lists, "security_groups": slices.DeleteFunc(y.Groups, func(g string) bool { return g == x.ID })} {
				if len(v) > 0 {
					m[k] = v
				}
			}
			rules = append(rules, m)
		}
		r.add(opentofu.Found{Type: "aws_security_group", ID: x.ID, Region: in, Values: map[string]any{"name": x.Name, "vpc_id": x.VPC, "ingress": rules, "given": x.Name == "default"}})
	}
}

func (r *reader) servers(ctx context.Context, in string) {
	system, owner := map[string]bool{}, map[string]string{}
	for _, x := range get[struct {
		ID, Size, Subnet, Zone, IP, DNS, Root, State, Group string
		Groups                                              []string
		Disks                                               []struct{ Device, Volume string }
		Tags                                                tags
	}](ctx, r, "Servers", in, "ec2 describe-instances") {
		v := map[string]any{"instance_type": x.Size, "subnet_id": x.Subnet, "availability_zone": x.Zone, "vpc_security_group_ids": x.Groups, "tags": x.Tags.attrs()}
		if x.State == "stopped" {
			v["instance_state"] = "Stopped"
		}
		r.add(opentofu.Found{Type: "aws_instance", ID: x.ID, Region: in, Also: []string{x.IP, x.DNS}, Values: v, Owner: x.Group})
		for _, d := range x.Disks {
			if d.Device == x.Root { // it is made and removed with the server
				system[d.Volume] = true
			} else if d.Volume != "" {
				owner[d.Volume] = x.Group
				r.add(opentofu.Found{Type: "aws_volume_attachment", Owner: x.Group, ID: d.Volume + "-" + x.ID, Region: in, Import: d.Device + ":" + d.Volume + ":" + x.ID, Values: map[string]any{"instance_id": x.ID, "volume_id": d.Volume}})
			}
		}
	}
	for _, x := range get[struct {
		ID, Type, Zone string
		Size           int
		Encrypted      bool
		Tags           tags
	}](ctx, r, "Disks", in, "ec2 describe-volumes") {
		if !system[x.ID] {
			r.add(opentofu.Found{Type: "aws_ebs_volume", Owner: owner[x.ID], ID: x.ID, Region: in, Values: map[string]any{"size": x.Size, "type": x.Type, "availability_zone": x.Zone, "encrypted": x.Encrypted, "tags": x.Tags.attrs()}})
		}
	}
	for _, x := range get[struct {
		ID, IP, Instance string
		Tags             tags
	}](ctx, r, "Public addresses", in, "ec2 describe-addresses") {
		r.add(opentofu.Found{Type: "aws_eip", ID: cmp.Or(x.ID, x.IP), Region: in, Values: map[string]any{"instance": x.Instance, "tags": x.Tags.attrs()}})
	}
	for _, x := range get[struct {
		Name, ARN, Subnets, Size string
		Min, Max, Wanted         int
		Targets                  []string
	}](ctx, r, "Server groups", in, "autoscaling describe-auto-scaling-groups") {
		v := map[string]any{"name": x.Name, "min_size": x.Min, "max_size": x.Max, "desired_capacity": x.Wanted, "target_group_arns": x.Targets}
		if x.Subnets != "" {
			v["vpc_zone_identifier"] = strings.Split(x.Subnets, ",")
		}
		r.add(opentofu.Found{Type: "aws_autoscaling_group", ID: x.Name, Region: in, Also: []string{x.ARN}, Values: v})
	}
}

func (r *reader) balancers(ctx context.Context, in string) {
	list := get[struct {
		ARN, Name, DNS, Scheme, Type string
		Subnets, Groups              []string
	}](ctx, r, "Load balancers", in, "elbv2 describe-load-balancers")
	for _, x := range list {
		r.add(opentofu.Found{Type: "aws_lb", ID: x.Name, Region: in, Import: x.ARN, Also: []string{x.ARN, x.DNS, "dualstack." + x.DNS}, Values: map[string]any{"name": x.Name, "load_balancer_type": x.Type, "internal": x.Scheme == "internal", "subnets": x.Subnets, "security_groups": x.Groups}})
		for _, l := range get[struct {
			ARN, Protocol string
			Port          int
			Targets       []string
			More          []string
		}](ctx, r, "Listeners", in, "elbv2 describe-listeners", "--load-balancer-arn", x.ARN) {
			to := slices.DeleteFunc(append(l.Targets, l.More...), func(s string) bool { return s == "" })
			r.add(opentofu.Found{Type: "aws_lb_listener", ID: l.ARN, Region: in, Values: map[string]any{"load_balancer_arn": x.ARN, "port": l.Port, "protocol": l.Protocol, "default_action": to}})
		}
	}
	for _, x := range get[struct {
		ARN, Name, Protocol, VPC string
		Port                     int
	}](ctx, r, "Target groups", in, "elbv2 describe-target-groups") {
		r.add(opentofu.Found{Type: "aws_lb_target_group", ID: x.ARN, Region: in, Values: map[string]any{"name": x.Name, "port": x.Port, "protocol": x.Protocol, "vpc_id": x.VPC}})
		for _, t := range get[string](ctx, r, "Targets", in, "elbv2 describe-target-health", "--target-group-arn", x.ARN) {
			r.add(opentofu.Found{Type: "aws_lb_target_group_attachment", ID: x.ARN + "/" + t, Region: in, Values: map[string]any{"target_group_arn": x.ARN, "target_id": t}})
		}
	}
}

func (r *reader) databases(ctx context.Context, in string) {
	reachable := map[string]bool{} // the clusters with a server that has a public address
	for _, x := range get[struct {
		ID, ARN, Engine, Version, Size, Disk, Cluster, DNS, Zone string
		Storage, Backups                                         int
		Copy, Public, Encrypted, Protected                       bool
		Subnets, Groups                                          []string
	}](ctx, r, "Databases", in, "rds describe-db-instances") {
		v := map[string]any{"identifier": x.ID, "engine": x.Engine, "engine_version": x.Version, "instance_class": x.Size, "publicly_accessible": x.Public, "storage_encrypted": x.Encrypted,
			"subnet_ids": x.Subnets, "vpc_security_group_ids": x.Groups, "availability_zone": x.Zone}
		f := opentofu.Found{Type: "aws_rds_cluster_instance", ID: x.ID, Region: in, Also: []string{x.ARN}, Values: v}
		if x.Cluster != "" {
			v["cluster_identifier"] = x.Cluster
			reachable[x.Cluster] = reachable[x.Cluster] || x.Public
		} else {
			f.Type = "aws_db_instance"
			v["allocated_storage"], v["storage_type"], v["multi_az"], v["deletion_protection"], v["backup_retention_period"] = x.Storage, x.Disk, x.Copy, x.Protected, x.Backups
		}
		r.add(f)
	}
	for _, x := range get[struct {
		ID, ARN, Engine, Version string
		Backups                  int
		Encrypted, Protected     bool
		Groups                   []string
	}](ctx, r, "Database clusters", in, "rds describe-db-clusters") {
		v := map[string]any{"name": x.ID, "engine": x.Engine, "engine_version": x.Version, "storage_encrypted": x.Encrypted,
			"deletion_protection": x.Protected, "backup_retention_period": x.Backups, "vpc_security_group_ids": x.Groups}
		if public, known := reachable[x.ID]; known {
			v["publicly_accessible"] = public
		}
		r.add(opentofu.Found{Type: "aws_rds_cluster", ID: x.ID, Region: in, Also: []string{x.ARN}, Values: v})
	}
	for _, x := range get[struct {
		ID, ARN, Engine, Version, Size string
		Nodes                          int
		Groups                         []string
	}](ctx, r, "Caches", in, "elasticache describe-cache-clusters") {
		r.add(opentofu.Found{Type: "aws_elasticache_cluster", ID: x.ID, Region: in, Also: []string{x.ARN}, Values: map[string]any{"name": x.ID, "engine": x.Engine, "engine_version": x.Version, "node_type": x.Size, "num_cache_nodes": x.Nodes, "publicly_accessible": false, // a cache never has a public address
			"security_group_ids": x.Groups}})
	}
	for _, x := range get[string](ctx, r, "Tables", in, "dynamodb list-tables") {
		r.add(opentofu.Found{Type: "aws_dynamodb_table", ID: x, Region: in, Also: []string{r.arn("dynamodb", in, "table/"+x)}, Values: map[string]any{"name": x}})
	}
}

func (r *reader) functions(ctx context.Context, in string) {
	for _, x := range get[struct {
		Name, ARN, Runtime string
		Memory, Timeout    int
		Subnets, Groups    []string
	}](ctx, r, "Functions", in, "lambda list-functions") {
		v := map[string]any{"function_name": x.Name, "runtime": x.Runtime, "memory_size": x.Memory, "timeout": x.Timeout}
		if len(x.Subnets) > 0 {
			v["vpc_config"] = []any{map[string]any{"subnet_ids": x.Subnets, "security_group_ids": x.Groups}}
		}
		r.add(opentofu.Found{Type: "aws_lambda_function", ID: x.Name, Region: in, Also: []string{x.ARN}, Values: v})
	}
	for _, x := range get[struct{ ID, Name, Address string }](ctx, r, "API gateways", in, "apigatewayv2 get-apis") {
		r.add(opentofu.Found{Type: "aws_apigatewayv2_api", ID: x.ID, Region: in, Also: []string{r.arn("apigateway", in, "/apis/"+x.ID), strings.TrimPrefix(x.Address, "https://")}, Values: map[string]any{"name": x.Name}})
	}
}

func (r *reader) containers(ctx context.Context, in string) {
	for _, c := range get[string](ctx, r, "Container clusters", in, "ecs list-clusters") {
		r.add(opentofu.Found{Type: "aws_ecs_cluster", ID: c, Region: in, Import: last(c), Values: map[string]any{"name": last(c)}})
		names := get[string](ctx, r, "Container services", in, "ecs list-services", "--cluster", c)
		for some := range slices.Chunk(names, 10) {
			for _, x := range get[struct {
				ARN, Name, Runs          string
				Wanted                   int
				Subnets, Groups, Targets []string
			}](ctx, r, "Container services", in, "ecs describe-services", append([]string{"--cluster", c, "--services"}, some...)...) {
				v := map[string]any{"name": x.Name, "cluster": c, "desired_count": x.Wanted, "launch_type": x.Runs, "load_balancer": x.Targets}
				if len(x.Subnets) > 0 {
					v["network_configuration"] = []any{map[string]any{"subnets": x.Subnets, "security_groups": x.Groups}}
				}
				r.add(opentofu.Found{Type: "aws_ecs_service", ID: x.ARN, Region: in, Import: last(c) + "/" + x.Name, Values: v})
			}
		}
	}
	for _, c := range get[string](ctx, r, "Kubernetes clusters", in, "eks list-clusters") {
		if !argument.MatchString(c) {
			continue
		}
		var x struct {
			Name, ARN, Version string
			Subnets, Groups    []string
		}
		r.missed("Kubernetes clusters", in, r.ask(ctx, in, "eks describe-cluster", &x, "--name", c))
		r.add(opentofu.Found{Type: "aws_eks_cluster", ID: c, Region: in, Also: []string{x.ARN}, Values: map[string]any{"name": c, "vpc_config": []any{map[string]any{"subnet_ids": x.Subnets, "security_group_ids": x.Groups}}}})
	}
	for _, x := range get[struct{ Name, ARN string }](ctx, r, "Image registries", in, "ecr describe-repositories") {
		r.add(opentofu.Found{Type: "aws_ecr_repository", ID: x.Name, Region: in, Also: []string{x.ARN}, Values: map[string]any{"name": x.Name}})
	}
}

func (r *reader) others(ctx context.Context, in string) {
	for _, x := range get[string](ctx, r, "Queues", in, "sqs list-queues", "--page-size", "1000") {
		r.add(opentofu.Found{Type: "aws_sqs_queue", ID: x, Region: in, Also: []string{r.arn("sqs", in, last(x))}, Values: map[string]any{"name": last(x)}})
	}
	for _, x := range get[string](ctx, r, "Notifications", in, "sns list-topics") {
		r.add(opentofu.Found{Type: "aws_sns_topic", ID: x, Region: in, Values: map[string]any{"name": x[strings.LastIndex(x, ":")+1:]}})
	}
	for _, x := range get[struct {
		ID, ARN, Name string
		Encrypted     bool
	}](ctx, r, "Shared files", in, "efs describe-file-systems") {
		r.add(opentofu.Found{Type: "aws_efs_file_system", ID: x.ID, Region: in, Also: []string{x.ARN}, Values: map[string]any{"name": x.Name, "encrypted": x.Encrypted}})
	}
}

// world reads what belongs to no region.
func (r *reader) world(ctx context.Context) {
	names := get[string](ctx, r, "Buckets", "", "s3api list-buckets")
	var all sync.WaitGroup
	for _, x := range names {
		all.Go(func() {
			where := ""
			if !argument.MatchString(x) {
				return
			}
			err := r.ask(ctx, "us-east-1", "s3api get-bucket-location", &where, "--bucket", x)
			switch {
			case err != nil:
				r.missed("Where some buckets are", "", err)
			case where == "":
				where = "us-east-1"
			case where == "EU":
				where = "eu-west-1"
			}
			r.add(opentofu.Found{Type: "aws_s3_bucket", ID: x, Region: where, Also: []string{"arn:aws:s3:::" + x, x + ".s3.amazonaws.com", x + ".s3." + where + ".amazonaws.com"}, Values: map[string]any{"bucket": x}})
		})
	}
	all.Wait()
	for _, x := range get[struct {
		ID, Name string
		Private  bool
	}](ctx, r, "Domain names", "", "route53 list-hosted-zones") {
		r.add(opentofu.Found{Type: "aws_route53_zone", ID: last(x.ID), Also: []string{r.arn("route53", "", "hostedzone/"+last(x.ID))}, Values: map[string]any{"name": strings.TrimSuffix(x.Name, ".")}})
	}
	for _, x := range get[struct {
		ID, ARN, DNS   string
		Origins, Names []string
	}](ctx, r, "Content delivery", "", "cloudfront list-distributions") {
		name := x.ID
		if len(x.Names) > 0 {
			name = x.Names[0]
		}
		r.add(opentofu.Found{Type: "aws_cloudfront_distribution", ID: x.ID, Also: append([]string{x.ARN, x.DNS}, x.Names...), Values: map[string]any{"name": name, "origin": x.Origins}})
	}
}

// arn builds the ARN of what is read without one, so that the same thing in
// code is recognized.
func (r *reader) arn(service, region, rest string) string {
	part := "aws"
	if strings.HasPrefix(region, "cn-") {
		part = "aws-cn"
	} else if strings.HasPrefix(region, "us-gov-") {
		part = "aws-us-gov"
	}
	account := r.account
	if service == "apigateway" || service == "route53" {
		account = ""
	}
	return "arn:" + part + ":" + service + ":" + region + ":" + account + ":" + rest
}

func last(x string) string { return x[strings.LastIndex(x, "/")+1:] }
