import {
  BarChart3, Bell, Boxes, Facebook, Image as ImageIcon, LayoutDashboard, LifeBuoy, Link2, Megaphone,
  Package, PackageSearch, Palette, PieChart, Ruler, Search, Settings, ShieldCheck, Sparkles, Tag, Target, Wand2, Zap, type LucideIcon,
} from "lucide-react";

export type NavBadge = "beta" | "soon" | "locked";
export interface NavItem { href: string; label: string; icon: LucideIcon; keys?: string; badge?: NavBadge; children?: NavItem[] }
export interface NavGroup { label?: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  { items: [{ href: "/overview", label: "Dashboard", icon: LayoutDashboard, keys: "o" }] },
  {
    label: "Grow",
    items: [
      {
        href: "/product-intelligence", label: "Product Intelligence", icon: PackageSearch, keys: "i", badge: "beta",
        children: [
          { href: "/product-intelligence", label: "Product analytics", icon: PackageSearch },
          { href: "/catalog", label: "Product sets", icon: Package, keys: "p" },
          { href: "/product-intelligence/breakdowns", label: "Breakdowns", icon: PieChart },
          { href: "/product-intelligence/sizes", label: "Sizes", icon: Ruler },
          { href: "/product-intelligence/ppm-agent", label: "PPM Agent", icon: Wand2 },
          { href: "/product-intelligence/stoploss", label: "Stop loss", icon: Target },
        ],
      },
      {
        href: "/omni-analytics", label: "Omni Analytics", icon: PieChart,
        children: [
          { href: "/omni-analytics/overview", label: "Overview", icon: LayoutDashboard },
          { href: "/omni-analytics/media-mix", label: "Media mix", icon: PieChart },
          { href: "/omni-analytics/store-report", label: "Store report", icon: BarChart3 },
          { href: "/omni-analytics/capi", label: "Conversion quality", icon: ShieldCheck },
          { href: "/omni-analytics/offline-audiences", label: "Offline audiences", icon: Boxes },
        ],
      },
      {
        href: "/creative-manager", label: "Creative Manager", icon: Palette, keys: "v",
        children: [
          { href: "/creative-manager/assets", label: "Asset library", icon: ImageIcon },
          { href: "/creative-manager/ads", label: "Ads", icon: BarChart3 },
          { href: "/creative-manager/hooks/analysis", label: "Hook Analysis", icon: PieChart },
          { href: "/creative-manager/hooks/rule-based", label: "Hook Manager", icon: Tag },
          { href: "/creative-manager/hooks/ai", label: "AI Hooks", icon: Sparkles },
          { href: "/creative-manager/agent", label: "Creative Agent", icon: Wand2 },
          { href: "/creative-manager/automation", label: "Automation", icon: Zap },
        ],
      },
      {
        href: "/campaign-manager", label: "Campaign Manager", icon: Megaphone, keys: "c",
        children: [
          { href: "/campaigns", label: "Campaigns", icon: Megaphone },
          { href: "/rules", label: "Rules", icon: Zap, keys: "u" },
          { href: "/reports", label: "Reports", icon: BarChart3, keys: "r" },
          { href: "/reports/mof", label: "Reports: MOF", icon: BarChart3 },
          { href: "/reports/omni", label: "Reports: OMNI", icon: BarChart3 },
          { href: "/campaign-manager/performance/platform", label: "Analysis", icon: PieChart },
          { href: "/campaign-manager/bleed-agent", label: "Bleed Agent", icon: Wand2 },
          { href: "/campaign-manager/ad-text", label: "Ad text", icon: Tag },
          { href: "/campaign-manager/tags", label: "Tags", icon: Tag },
          { href: "/campaign-manager/automation", label: "Automation", icon: Zap },
          { href: "/campaign-manager/config", label: "Settings", icon: Settings },
        ],
      },
      {
        href: "/catalog-manager", label: "Catalog Manager", icon: Boxes,
        children: [
          { href: "/catalog-manager/products", label: "Products", icon: Package },
          { href: "/catalog-manager/feeds", label: "Feeds", icon: Boxes },
          { href: "/catalog-manager/titles", label: "Title optimisation", icon: Wand2 },
          { href: "/catalog-manager/automation", label: "Automation", icon: Zap },
          { href: "/catalog-manager/configuration", label: "Configuration", icon: Settings },
          { href: "/catalog-manager/mapping", label: "Mapping", icon: Tag },
          { href: "/catalog-manager/debugger", label: "Debugger", icon: Search },
        ],
      },
    ],
  },
  {
    label: "Ad studios",
    items: [
      { href: "/meta-ads", label: "Meta Ads", icon: Facebook, keys: "f" },
      { href: "/google-ads", label: "Google Ads", icon: Search, keys: "j" },
    ],
  },
  { items: [{ href: "/notifications", label: "Notifications", icon: Bell, keys: "b" }] },
];

export const SETTINGS_ITEMS: NavItem[] = [
  { href: "/settings/connections", label: "Connect accounts", icon: Link2, keys: "s" },
  { href: "/integrations", label: "Integrations", icon: Boxes },
  { href: "/settings/report", label: "Report currency", icon: BarChart3 },
  { href: "/settings/whatsapp", label: "WhatsApp", icon: Bell },
  { href: "/settings/notifications", label: "Notification settings", icon: Bell },
  { href: "/settings/data-filters", label: "Clean-up", icon: Sparkles },
  { href: "/settings/targets", label: "Targets", icon: Target, keys: "t" },
  { href: "/metrics", label: "Your metrics", icon: Ruler, keys: "m" },
  { href: "/settings/security", label: "Sign-in & security", icon: ShieldCheck },
  { href: "/settings/setup", label: "Health & demo", icon: LifeBuoy, keys: "g" },
  { href: "/integrations#apps", label: "Apps", icon: Boxes },
];

const pathOf = (href: string) => href.split("?")[0];
export const isHrefActive = (pathname: string, href: string) => {
  const p = pathOf(href);
  return pathname === p || pathname.startsWith(p + "/");
};

interface Flat { item: NavItem; parent?: NavItem }
function flatten(items: NavItem[], parent?: NavItem): Flat[] {
  return items.flatMap((item) => [{ item, parent }, ...(item.children ? flatten(item.children, item) : [])]);
}
const FLAT: Flat[] = flatten([...NAV_GROUPS.flatMap((g) => g.items), ...SETTINGS_ITEMS]);

/** Every navigable item (parents and children), de-duplicated by href, for palette + shortcuts. */
export const ALL_NAV: NavItem[] = (() => {
  const seen = new Set<string>();
  return FLAT.map((f) => f.item).filter((i) => (seen.has(i.href) ? false : (seen.add(i.href), true)));
})();

/** Title + parent crumb for a pathname. */
export function crumbsFor(pathname: string): { label: string; href?: string }[] {
  const hit = [...FLAT]
    .filter((f) => !f.item.href.includes("?"))
    .sort((a, b) => b.item.href.length - a.item.href.length)
    .find((f) => pathname === f.item.href || pathname.startsWith(f.item.href + "/"));
  if (!hit) return [];
  const { item, parent } = hit;
  const crumbs: { label: string; href?: string }[] = [];
  if (SETTINGS_ITEMS.includes(item) && item.href !== "/metrics") crumbs.push({ label: "Settings" });
  if (parent && parent.href !== item.href) crumbs.push({ label: parent.label, href: parent.href });
  const rest = pathname.slice(item.href.length);
  if (rest) {
    crumbs.push({ label: item.label, href: item.href });
    crumbs.push({ label: rest.endsWith("/new") ? "New" : "Details" });
  } else crumbs.push({ label: item.label });
  return crumbs;
}
