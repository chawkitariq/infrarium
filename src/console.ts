// Where a thing is in the website of its provider.
import type { Account } from "./real";
import type { Item } from "./items";

export function consoleOf(a: Account, i: Item): string {
  const e = encodeURIComponent, id = e(i.id), r = i.region || "us-east-1";
  if (a.provider === "cloudflare") return `https://dash.cloudflare.com/${e(a.id)}${i.what === "domain" ? `/${e(i.name)}` : ""}`;
  const at = (path: string) => `https://${r}.console.aws.amazon.com/${path}`;
  switch (i.what) {
    case "function": return at(`lambda/home?region=${r}#/functions/${id}`);
    case "server": return at(`ec2/home?region=${r}#InstanceDetails:instanceId=${id}`);
    case "disk": return at(`ec2/home?region=${r}#VolumeDetails:volumeId=${id}`);
    case "files": return `https://s3.console.aws.amazon.com/s3/buckets/${id}?region=${r}`;
    case "table": return at(`dynamodbv2/home?region=${r}#table?name=${id}`);
    case "database": return at(`rds/home?region=${r}#databases:`);
    case "cache": return at(`elasticache/home?region=${r}`);
    case "api": return at(`apigateway/main/apis?region=${r}`);
    case "queue": return at(`sqs/v3/home?region=${r}#/queues/${id}`);
    case "topic": return at(`sns/v3/home?region=${r}#/topic/${i.id}`);
    case "domain": return `https://console.aws.amazon.com/route53/v2/hostedzones#ListRecordSets/${id}`;
    case "cdn": return `https://console.aws.amazon.com/cloudfront/v4/home#/distributions/${id}`;
    case "containers": return at(`ecs/v2/clusters?region=${r}`);
    case "kubernetes": return at(`eks/clusters/${id}?region=${r}`);
    case "images": return at(`ecr/repositories?region=${r}`);
    default: return at(`ec2/home?region=${r}`);
  }
}
