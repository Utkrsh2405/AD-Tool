import { authed, json, loadRunDto } from "@/server/agent/http";

export const dynamic = "force-dynamic";

/** Poll a run: status, progress and (once done) the recommendation cards. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await authed();
  if (a.err) return a.err;
  const { id } = await params;
  const run = await loadRunDto(a.ctx.orgId, { id });
  if (!run) return json({ error: "That report was not found." }, 404);
  return json({ run });
}
