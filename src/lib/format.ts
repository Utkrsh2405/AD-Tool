/** Indian digit grouping: 12,34,567 */
export function formatNumberIndian(n: number, maxFractionDigits = 0): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: maxFractionDigits }).format(n);
}

/** formatInr(1240000, {compact:true}) gives 12.4L; 12000000 gives 1.2Cr; 8450 gives 8,450 (with rupee sign). */
export function formatInr(n: number, opts: { compact?: boolean; indian?: boolean } = {}): string {
  const { compact = false, indian = true } = opts;
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (compact && indian) {
    const trim = (v: number) => v.toFixed(1).replace(/\.0$/, "");
    if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  }
  if (!indian) return `${sign}₹${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(abs)}`;
  return `${sign}₹${formatNumberIndian(abs)}`;
}

export function timeAgo(d: Date | string | null | undefined): string {
  if (!d) return "never";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
