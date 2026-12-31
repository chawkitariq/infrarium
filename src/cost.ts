// What a suggestion or a change would cost each month. Claude estimates each line, the app adds them up and says that it is an estimate.
export interface Cost { lines: { name: string; month: number }[]; note: string }
/** What is paid even when nobody uses it. */
export const PAID = /^aws_(instance|ebs_volume|eip|nat_gateway|lb|db_instance|rds_cluster|rds_cluster_instance|elasticache_\w+|eks_cluster|ecs_service|autoscaling_group|secretsmanager_secret|kms_key|route53_zone|vpc_endpoint|efs_file_system|opensearch_domain|fsx_\w+|redshift\w*|mq_broker|msk_cluster)$/;
export const total = (c: Cost) => c.lines.reduce((n, l) => n + l.month, 0);
export const dollars = (n: number, lang: string) => new Intl.NumberFormat(lang, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", maximumFractionDigits: n > 0 && n < 10 ? 2 : 0 }).format(n);
export const COSTS = { type: "array", description: "your estimate in US dollars for a month, one line for each thing that is paid: compute, disk, public address, backups, traffic. Check public prices first when you can: command_run aws pricing get-products --region us-east-1 only reads. An empty list only if nothing is ever paid", items: { type: "object", properties: { name: { type: "string", description: "short, in the person's language" }, month: { type: "number" } }, required: ["name", "month"] } };
export function costOf(lines: unknown, note: unknown): Cost {
  const l = (Array.isArray(lines) ? lines : []).map((x: Record<string, unknown>) => ({ name: String(x?.name ?? "").trim().slice(0, 80), month: Number(x?.month) })), n = String(note ?? "").trim().slice(0, 200);
  if (!Array.isArray(lines) || l.length > 20 || l.some((x) => !x.name || !Number.isFinite(x.month) || x.month < 0 || x.month > 1e6) || !n) throw new Error("costs: one line for each thing that is paid, with an amount in dollars for a month; cost_note: what it depends on");
  return { lines: l, note: n };
}
