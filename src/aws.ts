// Reads an AWS account with the person's own aws command and one of its profiles. Nothing is changed there.
import { facts, item, nothing, type Item, type Reading, type Rule } from "./items";
import { clean, lanes, parse, SAFE, Trouble, wait, type Answer, type Pc, type Why, words } from "./pc";

const NAME = "Name:Tags[?Key=='Name']|[0].Value";
/** Everything that is ever asked. Each only reads, and --query keeps out what is not needed before it reaches this app, such as the variables of a function. */
export const QUESTIONS: Record<string, string> = {
  "sts get-caller-identity": "{Account:Account,Arn:Arn}",
  "iam list-account-aliases": "AccountAliases",
  "ec2 describe-regions": "Regions[].RegionName",
  "ec2 describe-network-interfaces": "length(NetworkInterfaces[])",
  "ec2 describe-vpcs": `Vpcs[].{ID:VpcId,${NAME}}`,
  "ec2 describe-subnets": "Subnets[].{ID:SubnetId,Net:VpcId}",
  "ec2 describe-security-groups": "SecurityGroups[].{ID:GroupId,Net:VpcId,In:IpPermissions[].{From:FromPort,To:ToPort,V4:IpRanges[].CidrIp,V6:Ipv6Ranges[].CidrIpv6,Groups:UserIdGroupPairs[].GroupId}}",
  "ec2 describe-nat-gateways": `NatGateways[?State=='available'||State=='pending'].{ID:NatGatewayId,Net:VpcId,${NAME}}`,
  "ec2 describe-instances": `Reservations[].Instances[?State.Name!='terminated'][].{ID:InstanceId,Size:InstanceType,Net:VpcId,Groups:SecurityGroups[].GroupId,IP:PublicIpAddress,DNS:PublicDnsName,Private:PrivateIpAddress,State:State.Name,${NAME},Group:Tags[?Key=='aws:autoscaling:groupName']|[0].Value}`,
  "ec2 describe-volumes": `Volumes[?length(Attachments)==\`0\`].{ID:VolumeId,Size:Size,${NAME}}`,
  "ec2 describe-addresses": `Addresses[?AssociationId==null].{ID:AllocationId,IP:PublicIp,${NAME}}`,
  "autoscaling describe-auto-scaling-groups": "AutoScalingGroups[].{Name:AutoScalingGroupName,Min:MinSize,Max:MaxSize,Wanted:DesiredCapacity,Targets:TargetGroupARNs}",
  "elbv2 describe-load-balancers": "LoadBalancers[].{ARN:LoadBalancerArn,Name:LoadBalancerName,DNS:DNSName,Net:VpcId,Groups:SecurityGroups}",
  "elbv2 describe-target-groups": "TargetGroups[].{ARN:TargetGroupArn,From:LoadBalancerArns}",
  "elbv2 describe-target-health": "TargetHealthDescriptions[].Target.Id",
  "rds describe-db-instances": "DBInstances[].{ID:DBInstanceIdentifier,ARN:DBInstanceArn,Engine:Engine,Version:EngineVersion,Size:DBInstanceClass,Storage:AllocatedStorage,Copy:MultiAZ,Public:PubliclyAccessible,Encrypted:StorageEncrypted,Protected:DeletionProtection,Backups:BackupRetentionPeriod,Net:DBSubnetGroup.VpcId,Groups:VpcSecurityGroups[].VpcSecurityGroupId,Cluster:DBClusterIdentifier,DNS:Endpoint.Address,State:DBInstanceStatus}",
  "elasticache describe-cache-clusters": "CacheClusters[].{ID:CacheClusterId,ARN:ARN,Engine:Engine,Version:EngineVersion,Size:CacheNodeType,Nodes:NumCacheNodes,Groups:SecurityGroups[].SecurityGroupId}",
  "dynamodb list-tables": "TableNames",
  "lambda list-functions": "Functions[].{Name:FunctionName,ARN:FunctionArn,Runtime:Runtime,Memory:MemorySize,Net:VpcConfig.VpcId,Groups:VpcConfig.SecurityGroupIds}",
  "apigatewayv2 get-apis": "Items[].{ID:ApiId,Name:Name,Address:ApiEndpoint}",
  "apigatewayv2 get-integrations": "Items[].IntegrationUri",
  "apigatewayv2 get-routes": "Items[].AuthorizationType",
  "ecs list-clusters": "clusterArns",
  "ecs list-services": "serviceArns",
  "ecs describe-services": "services[].{ARN:serviceArn,Name:serviceName,Wanted:desiredCount,Subnets:networkConfiguration.awsvpcConfiguration.subnets,Groups:networkConfiguration.awsvpcConfiguration.securityGroups,Targets:loadBalancers[].targetGroupArn}",
  "eks list-clusters": "clusters",
  "eks describe-cluster": "cluster.{ARN:arn,Version:version,Net:resourcesVpcConfig.vpcId,Groups:resourcesVpcConfig.securityGroupIds}",
  "ecr describe-repositories": "repositories[].{Name:repositoryName,ARN:repositoryArn}",
  "sqs list-queues": "QueueUrls",
  "sns list-topics": "Topics[].TopicArn",
  "efs describe-file-systems": "FileSystems[].{ID:FileSystemId,Name:Name}",
  "s3api list-buckets": "Buckets[].Name",
  "s3api get-bucket-location": "LocationConstraint",
  "route53 list-hosted-zones": "HostedZones[].{ID:Id,Name:Name}",
  "route53 list-resource-record-sets": "ResourceRecordSets[?Type=='A'||Type=='AAAA'||Type=='CNAME'].{Alias:AliasTarget.DNSName,Values:ResourceRecords[].Value}",
  "cloudfront list-distributions": "DistributionList.Items[].{ID:Id,DNS:DomainName,Origins:Origins.Items[].DomainName,Names:Aliases.Items}",
  "cloudwatch get-metric-statistics": "Datapoints[].{At:Timestamp,Average:Average,Maximum:Maximum,Sum:Sum}",
};

export function why(a: Answer): Why {
  const has = (...some: string[]) => some.some((x) => a.err.includes(x));
  if (has("Could not connect", "Connection was closed", "timed out", "Failed to connect", "SSL validation failed", "Connection reset", "Connection aborted", "Name or service not known", "getaddrinfo")) return "unreachable";
  if (has("AccessDenied", "UnauthorizedOperation", "AuthorizationError", "not authorized", "NotAuthorized")) return "denied";
  if (has("NotFound", "(404)", "NoSuch", "NonExistent", "does not exist", "ResourceNotFoundException")) return "gone";
  if (has("ExpiredToken", "InvalidClientTokenId", "Token has expired", "SSO", "sso login", "aws login", "Unable to locate credentials", "AuthFailure", "SignatureDoesNotMatch", "UnrecognizedClient", "could not be found", "Partial credentials", "RefreshError", "LoginRefresh", "MultiFactorAuthentication", "EOF when reading a line")) return "signin";
  return "failed";
}

export async function ask<T>(pc: Pc, profile: string, region: string, question: string, args: string[] = [], query = QUESTIONS[question]): Promise<T> {
  if (!query || !/^[\w-]+ (get|list|describe|head)-[\w-]+$/.test(question) || !args.every((a) => SAFE.test(a))) throw new Trouble("failed");
  const a = await pc.aws([...question.split(" "), ...args, "--query", query, "--profile", profile, ...(region ? ["--region", region] : [])]);
  if (!a.ok) throw new Trouble(why(a), words(a.err));
  return parse<T>(a.out);
}

export interface Opened { id: string; name: string; root: boolean }
/** Which account a profile opens. */
export async function open(pc: Pc, profile: string): Promise<Opened> {
  const me = await ask<{ Account: string; Arn: string }>(pc, profile, "", "sts get-caller-identity");
  if (!/^\d{12}$/.test(me?.Account ?? "")) throw new Trouble("failed");
  const names = await ask<string[] | null>(pc, profile, "", "iam list-account-aliases").catch(() => null); // a name is a comfort
  return { id: me.Account, name: names?.[0] ?? me.Account, root: me.Arn.endsWith(":root") };
}

const last = (x: string) => x.slice(x.lastIndexOf("/") + 1), low = (x?: string) => (x ?? "").toLowerCase().replace(/\.$/, "").replace(/^dualstack\./, "");
const REGION = /^[a-z]{2}(-[a-z]+)+-\d+$/;

/** Reads one account, in every region that is switched on. `on` hears of it as it goes. */
export async function read(pc: Pc, profile: string, home: string, on: (r: Reading) => void, signal: AbortSignal, pause = 2000, only?: string[]): Promise<Reading> {
  const out = nothing(), lane = lanes(pc.wide), refused = new Set<string>();
  let over: Trouble | undefined, answered = 0;
  const miss = (topic: string, region: string, e: unknown) => {
    const t = e instanceof Trouble ? e : new Trouble("failed");
    out.lacks.push({ topic, region, why: t.message });
    // One region may refuse by itself, for a while after it is switched on.
    if (t.why === "signin") { refused.add(region); if (!region || refused.size > 2) over = t; }
  };
  const get = async <T>(topic: string, region: string, question: string, args: string[] = [], skip = false): Promise<T[]> => {
    if (skip) return [];
    for (let again = false; ; again = true) {
      if (over || signal.aborted) return [];
      try { const got = await lane(() => (over || signal.aborted ? Promise.resolve(null) : ask<T[] | null>(pc, profile, region, question, args))); answered++; return Array.isArray(got) ? got : []; } catch (e) {
        if (!again && e instanceof Trouble && ["failed", "unreachable", "time"].includes(e.why)) { await wait(pause); continue; } // it is often better a moment later
        miss(topic, region, e);
        return [];
      }
    }
  };
  const add = (...i: Item[]) => void out.items.push(...i);

  const region = async (at: string) => {
    const subnets = new Map<string, string>(), netOf = new Map<string, string>(), behind = new Map<string, string[]>(); // behind: what stands after each target group
    const put = (group: string, id: string) => behind.set(group, [...(behind.get(group) ?? []), id]);
    const mine: Item[] = [], entries: Item[] = [];
    // Each server, database, balancer, cache or cluster has a card in a network. A region without one card has none of them: most questions are then saved.
    let bare = false;
    try { bare = (await lane(() => ask<number>(pc, profile, at, "ec2 describe-network-interfaces"))) === 0; } catch { /* then everything is asked */ }
    if (over || signal.aborted) return;
    await Promise.all([
      (async () => { for (const x of await get<{ ID: string; Name?: string }>("networks", at, "ec2 describe-vpcs", [], bare)) out.nets.push({ id: x.ID, name: x.Name ?? "", region: at }); })(),
      (async () => { for (const x of await get<{ ID: string; Net: string }>("networks", at, "ec2 describe-subnets", [], bare)) subnets.set(x.ID, x.Net); })(),
      (async () => {
        for (const x of await get<{ ID: string; Net: string; In: { From?: number; To?: number; V4: string[]; V6: string[]; Groups: string[] }[] }>("firewalls", at, "ec2 describe-security-groups", [], bare)) {
          netOf.set(x.ID, x.Net);
          out.rules[x.ID] = (x.In ?? []).map((r): Rule => ({ from: (r.Groups ?? []).filter((g) => g !== x.ID), world: [...(r.V4 ?? []), ...(r.V6 ?? [])].some((c) => c === "0.0.0.0/0" || c === "::/0"), low: r.From ?? 0, high: r.To ?? 65535 })).filter((r) => r.world || r.from.length);
        }
      })(),
      (async () => { for (const x of await get<{ ID: string; Net: string; Name?: string }>("nat", at, "ec2 describe-nat-gateways", [], bare)) mine.push(item(x.ID, "nat", x.Name, at, { net: x.Net })); })(),
      (async () => {
        const groups = new Set<string>();
        for (const x of await get<{ Name: string; Min: number; Max: number; Wanted: number; Targets: string[] }>("group", at, "autoscaling describe-auto-scaling-groups")) {
          groups.add(x.Name);
          for (const t of x.Targets ?? []) put(t, x.Name);
          mine.push(item(x.Name, "group", x.Name, at, { facts: facts({ count: `${x.Wanted} (${x.Min}-${x.Max})` }) }));
        }
        for (const x of await get<{ ID: string; Size: string; Net: string; Groups: string[]; IP?: string; DNS?: string; Private?: string; State: string; Name?: string; Group?: string }>("server", at, "ec2 describe-instances", [], bare)) {
          const of = x.Group && groups.has(x.Group) ? mine.find((i) => i.what === "group" && i.id === x.Group) : undefined;
          // The machines of a group come and go: the group stands for them.
          if (of) { of.aka.push(x.ID, x.IP ?? "", low(x.DNS), x.Private ?? ""); of.net ??= x.Net; of.groups = [...new Set([...of.groups, ...(x.Groups ?? [])])]; of.facts.size = x.Size; continue; }
          mine.push(item(x.ID, "server", x.Name, at, { net: x.Net, groups: x.Groups ?? [], aka: [x.IP ?? "", low(x.DNS), x.Private ?? ""], facts: facts({ size: x.Size, address: x.IP }), alerts: x.State === "stopped" ? ["stopped"] : [] }));
        }
      })(),
      (async () => { for (const x of await get<{ ID: string; Size: number; Name?: string }>("disk", at, "ec2 describe-volumes")) mine.push(item(x.ID, "disk", x.Name, at, { facts: facts({ storage: `${x.Size} GB` }), alerts: ["unused"] })); })(),
      (async () => { for (const x of await get<{ ID?: string; IP: string; Name?: string }>("address", at, "ec2 describe-addresses")) mine.push(item(x.ID ?? x.IP, "address", x.Name ?? x.IP, at, { alerts: ["unused"] })); })(),
      (async () => { for (const x of await get<{ ARN: string; Name: string; DNS: string; Net: string; Groups?: string[] }>("entry", at, "elbv2 describe-load-balancers", [], bare)) entries.push(item(x.ARN, "entry", x.Name, at, { net: x.Net, groups: x.Groups ?? [], aka: [low(x.DNS)] })); })(),
      (async () => {
        await Promise.all((await get<{ ARN: string; From: string[] }>("entry", at, "elbv2 describe-target-groups", [], bare)).map(async (x) => {
          for (const t of await get<string>("entry", at, "elbv2 describe-target-health", ["--target-group-arn", x.ARN])) put(x.ARN, t);
          for (const lb of x.From ?? []) put(lb, x.ARN);
        }));
      })(),
      (async () => {
        const clusters = new Map<string, Item>();
        for (const x of await get<{ ID: string; ARN: string; Engine: string; Version: string; Size: string; Storage: number; Copy: boolean; Public: boolean; Encrypted: boolean; Protected: boolean; Backups: number; Net?: string; Groups?: string[]; Cluster?: string; DNS?: string; State: string }>("database", at, "rds describe-db-instances", [], bare)) {
          const name = x.Cluster || x.ID, old = clusters.get(name);
          if (old) { old.facts.copies = String(Number(old.facts.copies ?? 1) + 1); old.aka.push(x.ID, x.ARN, low(x.DNS)); continue; }
          const i = item(name, "database", name, at, { net: x.Net, groups: x.Groups ?? [], aka: [x.ID, x.ARN, low(x.DNS)], facts: facts({ engine: `${x.Engine} ${x.Version}`, size: x.Size, storage: x.Cluster ? "" : `${x.Storage} GB`, copies: x.Copy ? 2 : 1, backups: x.Backups, encrypted: x.Encrypted, protected: x.Protected }), alerts: [...(x.Backups === 0 ? (["nobackup"] as const) : []), ...(x.State === "stopped" ? (["stopped"] as const) : []), ...(x.Public ? (["open"] as const) : [])] });
          clusters.set(name, i); mine.push(i);
        }
      })(),
      (async () => { for (const x of await get<{ ID: string; ARN: string; Engine: string; Version: string; Size: string; Nodes: number; Groups?: string[] }>("cache", at, "elasticache describe-cache-clusters", [], bare)) mine.push(item(x.ID, "cache", x.ID, at, { groups: x.Groups ?? [], facts: facts({ engine: `${x.Engine} ${x.Version}`, size: x.Size, count: x.Nodes }) })); })(),
      (async () => { for (const x of await get<string>("table", at, "dynamodb list-tables")) mine.push(item(x, "table", x, at)); })(),
      (async () => { for (const x of await get<{ Name: string; ARN: string; Runtime?: string; Memory: number; Net?: string; Groups?: string[] }>("function", at, "lambda list-functions")) mine.push(item(x.Name, "function", x.Name, at, { net: x.Net || undefined, groups: x.Groups ?? [], aka: [x.ARN], facts: facts({ runtime: x.Runtime, memory: `${x.Memory} MB` }) })); })(),
      (async () => { for (const x of await get<{ ID: string; Name: string; Address?: string }>("api", at, "apigatewayv2 get-apis")) {
        const [to, locks] = await Promise.all([get<string>("api", at, "apigatewayv2 get-integrations", ["--api-id", x.ID]), get<string>("api", at, "apigatewayv2 get-routes", ["--api-id", x.ID])]), open = locks.filter((l) => !l || l === "NONE").length;
        mine.push(item(x.ID, "api", x.Name, at, { aka: [low(x.Address?.replace(/^\w+:\/\//, ""))], uses: to.map((u) => /arn:aws[\w-]*:lambda:[^/]+/.exec(u ?? "")?.[0] ?? "").filter(Boolean), facts: facts({ access: locks.length ? (open ? `public ${open}/${locks.length}` : "locked") : undefined }) }));
      } })(),
      (async () => {
        await Promise.all((await get<string>("containers", at, "ecs list-clusters")).map(async (c) => {
          const names = await get<string>("containers", at, "ecs list-services", ["--cluster", c]);
          for (let n = 0; n < names.length; n += 10) for (const x of await get<{ ARN: string; Name: string; Wanted: number; Subnets?: string[]; Groups?: string[]; Targets?: string[] }>("containers", at, "ecs describe-services", ["--cluster", c, "--services", ...names.slice(n, n + 10)])) {
            for (const t of x.Targets ?? []) if (t) put(t, x.ARN);
            mine.push(item(x.ARN, "containers", x.Name, at, { net: x.Subnets?.[0], groups: x.Groups ?? [], facts: facts({ count: x.Wanted }), alerts: x.Wanted === 0 ? ["stopped"] : [] }));
          }
        }));
      })(),
      (async () => {
        await Promise.all((await get<string>("kubernetes", at, "eks list-clusters", [], bare)).map(async (c) => {
          const x = await lane(() => ask<{ ARN: string; Version: string; Net?: string; Groups?: string[] }>(pc, profile, at, "eks describe-cluster", ["--name", c])).catch((e: unknown) => { miss("kubernetes", at, e); return undefined; });
          mine.push(item(c, "kubernetes", c, at, { net: x?.Net, groups: x?.Groups ?? [], facts: facts({ engine: x?.Version }) }));
        }));
      })(),
      (async () => { for (const x of await get<{ Name: string }>("images", at, "ecr describe-repositories")) mine.push(item(x.Name, "images", x.Name, at)); })(),
      (async () => { for (const x of await get<string>("queue", at, "sqs list-queues")) mine.push(item(x, "queue", last(x), at)); })(),
      (async () => { for (const x of await get<string>("topic", at, "sns list-topics")) mine.push(item(x, "topic", x.slice(x.lastIndexOf(":") + 1), at)); })(),
      (async () => { for (const x of await get<{ ID: string; Name?: string }>("shared", at, "efs describe-file-systems")) mine.push(item(x.ID, "shared", x.Name, at, { aka: [`${x.ID}.efs.${at}.amazonaws.com`] })); })(),
    ]);
    // A balancer leads to a group of targets, and the group to what answers.
    const follow = (id: string): string[] => (behind.get(id) ?? []).flatMap((x) => (behind.has(x) ? follow(x) : [x]));
    for (const e of entries) e.uses = [...new Set(follow(e.id))];
    for (const i of mine) i.net = subnets.get(i.net ?? "") ?? i.net ?? netOf.get(i.groups[0] ?? "");
    add(...entries, ...mine);
  };
  const world = async () => {
    await Promise.all([
      (async () => {
        await Promise.all((await get<string>("files", "", "s3api list-buckets")).map(async (b) => {
          if (!SAFE.test(b)) return;
          const at = await lane(() => ask<string | null>(pc, profile, "us-east-1", "s3api get-bucket-location", ["--bucket", b])).catch((e: unknown) => { if (e instanceof Trouble && e.why === "gone") return undefined; miss("files", "", e); return ""; });
          if (at === undefined) return; // the list was late: it does not exist any more
          const where = at === null ? "us-east-1" : at === "EU" ? "eu-west-1" : at;
          add(item(b, "files", b, where, { aka: [`${b}.s3.amazonaws.com`, `${b}.s3.${where}.amazonaws.com`, `${b}.s3-website.${where}.amazonaws.com`, `${b}.s3-website-${where}.amazonaws.com`] }));
        }));
      })(),
      (async () => {
        await Promise.all((await get<{ ID: string; Name: string }>("domain", "", "route53 list-hosted-zones")).map(async (z) => {
          const names = await get<{ Alias?: string; Values?: string[] }>("domain", "", "route53 list-resource-record-sets", ["--hosted-zone-id", last(z.ID)]);
          add(item(last(z.ID), "domain", low(z.Name), "", { uses: names.flatMap((n) => [low(n.Alias), ...(n.Values ?? []).map(low)]).filter(Boolean), facts: facts({ names: names.length }) }));
        }));
      })(),
      (async () => { for (const x of await get<{ ID: string; DNS: string; Origins?: string[]; Names?: string[] }>("cdn", "", "cloudfront list-distributions")) add(item(x.ID, "cdn", x.Names?.[0], "", { aka: [low(x.DNS), ...(x.Names ?? []).map(low)], uses: (x.Origins ?? []).map(low) })); })(),
    ]);
  };

  let regions: string[];
  if (only) regions = only; else try { regions = (await ask<string[]>(pc, profile, "us-east-1", "ec2 describe-regions")).filter((r) => REGION.test(r)); } catch (e) {
    if (!(e instanceof Trouble) || e.why !== "denied" || !home) throw e;
    regions = [home]; miss("regions", "", e);
  }
  // Where things most likely are comes first, so that the world fills up at once.
  const first = (r: string) => (r === home ? 0 : r.startsWith("eu-west") ? 1 : r.startsWith("eu-") ? 2 : r === "us-east-1" ? 3 : 4);
  regions.sort((a, b) => first(a) - first(b));
  out.total = regions.length + 1;
  const step = () => { out.done++; if (!signal.aborted) on(structuredClone(out)); };
  await Promise.all([world().then(step), ...regions.map((r) => region(r).then(step))]);
  if (signal.aborted) throw new Trouble("time");
  if (over) throw over;
  if (!answered && out.lacks.length) throw new Trouble(out.lacks.every((l) => l.why === new Trouble("denied").message) ? "denied" : "failed"); // an account that says nothing is not an empty one
  return out;
}

/** What a thing did lately. */
export const METRICS: Record<string, { space: string; name: string; by: string; how: "Average" | "Sum" }> = {
  server: { space: "AWS/EC2", name: "CPUUtilization", by: "InstanceId", how: "Average" }, group: { space: "AWS/EC2", name: "CPUUtilization", by: "AutoScalingGroupName", how: "Average" }, database: { space: "AWS/RDS", name: "CPUUtilization", by: "DBInstanceIdentifier", how: "Average" },
  cache: { space: "AWS/ElastiCache", name: "CPUUtilization", by: "CacheClusterId", how: "Average" }, function: { space: "AWS/Lambda", name: "Invocations", by: "FunctionName", how: "Sum" }, entry: { space: "AWS/ApplicationELB", name: "RequestCount", by: "LoadBalancer", how: "Sum" },
};
export async function measure(pc: Pc, profile: string, i: Item, days: number, now = new Date()): Promise<string> {
  const m = METRICS[i.what];
  if (!m) throw new Error("this kind of thing is not measured yet");
  const id = i.what === "entry" ? i.id.replace(/^.*:loadbalancer\//, "") : i.what === "database" ? (i.aka[1] ?? i.id) : i.id, iso = (d: Date) => d.toISOString().slice(0, 19) + "Z";
  const got = await ask<{ At: string; Average?: number; Maximum?: number; Sum?: number }[] | null>(pc, profile, i.region, "cloudwatch get-metric-statistics", ["--namespace", m.space, "--metric-name", m.name, "--dimensions", `Name=${m.by},Value=${id}`, "--start-time", iso(new Date(+now - days * 864e5)), "--end-time", iso(now), "--period", String(days > 2 ? 21600 : 3600), "--statistics", m.how, "Maximum"]);
  const list = (got ?? []).sort((a, b) => a.At.localeCompare(b.At));
  if (!list.length) return `${clean(i.name)}: no measure of ${m.name} over ${days} days.`;
  return [`${clean(i.name)}, ${m.name} over ${days} days, UTC:`, ...list.map((p) => `${p.At.slice(0, 16)} ${m.how === "Sum" ? `total ${p.Sum}` : `average ${p.Average?.toFixed(1)}%, highest ${p.Maximum?.toFixed(1)}%`}`)].join("\n");
}
/** One number, over some days. */
export async function total(pc: Pc, profile: string, i: Item, days: number): Promise<number> {
  const m = METRICS[i.what]!, now = Date.now(), iso = (t: number) => new Date(t).toISOString().slice(0, 19) + "Z";
  const got = await ask<{ Sum?: number }[] | null>(pc, profile, i.region, "cloudwatch get-metric-statistics", ["--namespace", m.space, "--metric-name", m.name, "--dimensions", `Name=${m.by},Value=${i.id}`, "--start-time", iso(now - days * 864e5), "--end-time", iso(now), "--period", "86400", "--statistics", "Sum"]);
  return (got ?? []).reduce((n, p) => n + (p.Sum ?? 0), 0);
}
