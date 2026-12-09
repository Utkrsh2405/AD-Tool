import { z } from "zod";
import { authed, json, loadRunDto } from "@/server/agent/http";
import { createRun } from "@/server/agent/run";
import { startRun } from "@/server/agent/enqueue";

export const dynamic = "force-dynamic";

/** Latest run (today's, or the most recent one) with its recommendations. */
export async function GET() {
  const a = await authed();
  if (a.err) return a.err;
  return json({ run: await loadRunDto(a.ctx.orgId, { latest: true }) });
}

/** Start today's report. Returns the existing run for today unless { force: true }. */
export async function POST(req: Request) {
  const a = await authed("MARKETER");
  if (a.err) return a.err;
  const body = z.object({ force: z.boolean().optional() }).safeParse(await req.json().catch(() => ({})));
  const { run, reused } = await createRun({ orgId: a.ctx.orgId, userId: a.ctx.userId, force: body.success ? body.data.force : false });
  const mode = !reused && run.status === "QUEUED" ? await startRun(run.id) : null;
  return json({ id: run.id, status: run.status, reused, mode }, reused ? 200 : 202);
}
