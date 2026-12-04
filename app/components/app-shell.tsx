import Link from "next/link";
import type { MembershipRole } from "@prisma/client";
import { signOut } from "@/lib/auth";
import type { WorkspaceMemberships } from "@/lib/workspace-context";
import { workspaceHref } from "@/lib/workspace-context";

export type NavKey = "overview" | "product-sets" | "campaigns" | "rules" | "reports";

const navItems: Array<{ key: NavKey | null; path: string; icon: string; label: string }> = [
  { key: "overview", path: "/", icon: "◫", label: "Overview" },
  { key: null, path: "/#channels", icon: "◉", label: "Channels" },
  { key: null, path: "/#custom-metrics", icon: "ƒ", label: "Custom metrics" },
  { key: "product-sets", path: "/product-sets", icon: "▦", label: "Product sets" },
  { key: "campaigns", path: "/campaigns", icon: "➚", label: "Campaigns" },
  { key: "rules", path: "/rules", icon: "⚙", label: "Automated rules" },
  { key: "reports", path: "/reports", icon: "⇩", label: "Reports" },
  { key: null, path: "/#integrations", icon: "⌘", label: "Integrations" },
];

function navHref(path: string, workspaceId: string) {
  const [pathname, hash] = path.split("#");
  return `${workspaceHref(pathname, workspaceId)}${hash ? `#${hash}` : ""}`;
}

export function AppShell({
  active,
  title,
  user,
  memberships,
  workspace,
  role,
  topbarRight,
  children,
}: {
  active: NavKey;
  title: string;
  user: { name?: string | null; email?: string | null; image?: string | null };
  memberships: WorkspaceMemberships;
  workspace: { id: string; name: string };
  role: MembershipRole;
  topbarRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="dashboard-shell">
      <aside className="sidebar">
        <Link className="sidebar-brand" href={workspaceHref("/", workspace.id)}>
          <span className="brand-mark small">A</span>
          <span>AD Tool</span>
        </Link>
        <div className="workspace-picker">
          <span className="workspace-avatar">{workspace.name.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-name">{workspace.name}<small>{role.toLowerCase()}</small></span>
          {memberships.length > 1 && (
            <form method="get">
              <select name="workspace" aria-label="Select workspace" defaultValue={workspace.id}>
                {memberships.map((item) => <option key={item.workspace.id} value={item.workspace.id}>{item.workspace.name}</option>)}
              </select>
              <button className="workspace-switch" type="submit">Switch</button>
            </form>
          )}
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <Link
              key={item.path}
              className={`nav-item${item.key === active ? " active" : ""}`}
              href={navHref(item.path, workspace.id)}
              aria-current={item.key === active ? "page" : undefined}
            >
              <span>{item.icon}</span> {item.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status"><span className="status-dot" /> Workspace active</div>
          <div className="user-profile">
            {user.image ? <img src={user.image} alt="" /> : <span className="profile-fallback">{user.name?.slice(0, 1) ?? "U"}</span>}
            <span>{user.name ?? user.email}<small>{user.email}</small></span>
            <form action={async () => {
              "use server";
              await signOut();
            }}>
              <button className="icon-button" aria-label="Sign out" title="Sign out" type="submit">↗</button>
            </form>
          </div>
        </div>
      </aside>

      <section className="main-content" id="overview">
        <header className="topbar">
          <div className="breadcrumbs">Workspace <span>/</span> {title}</div>
          <div className="topbar-right">{topbarRight}</div>
        </header>
        <div className="content-wrap">{children}</div>
      </section>
    </main>
  );
}

export function PageNotice({ error, success }: { error?: string; success?: string }) {
  if (error) return <div className="notice notice-error" role="alert">{error}</div>;
  if (success) return <div className="notice notice-success" role="status">{success}</div>;
  return null;
}
