/** Pages that read the global range. /overview has its own filter bar, so it is excluded. */
const PREFIXES = ["/product-intelligence", "/omni-analytics", "/campaign-manager", "/creative-manager", "/catalog-manager", "/catalog-automation", "/campaigns", "/reports", "/creatives"];
export function usesGlobalRange(pathname: string) {
  return PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}
