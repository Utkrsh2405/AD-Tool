import { authed, json } from "@/server/agent/http";
import { getPrefs, resolveRoasTarget, savePrefs } from "@/server/agent/prefs";
import { logAudit } from "@/server/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  const a = await authed();
  if (a.err) return a.err;
  const prefs = await getPrefs(a.ctx.orgId);
  return json({ prefs, roasTarget: await resolveRoasTarget(a.ctx.orgId, prefs) });
}

/** Turning approval off is an Admin-only change; everything else needs Marketer. */
export async function PUT(req: Request) {
  const a = await authed("MARKETER");
  if (a.err) return a.err;
  const body = await req.json().catch(() => null);
  const before = await getPrefs(a.ctx.orgId);
  if (body && body.requireApproval === false && before.requireApproval && a.ctx.role !== "ADMIN" && a.ctx.role !== "OWNER") {
    return json({ error: "Only an Admin can let the agent make changes without asking first." }, 403);
  }
  const res = await savePrefs(a.ctx.orgId, body);
  if (!res.ok) return json({ error: res.error }, 400);
  await logAudit({ orgId: a.ctx.orgId, userId: a.ctx.userId, action: "agent.prefs.updated", entity: "agentPrefs", before: before as never, after: res.prefs as never });
  return json({ prefs: res.prefs, roasTarget: await resolveRoasTarget(a.ctx.orgId, res.prefs) });
}
