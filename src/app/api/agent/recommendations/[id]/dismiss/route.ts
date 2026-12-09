import { dismissRecommendation } from "@/server/agent/apply";
import { authed, json } from "@/server/agent/http";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await authed("MARKETER");
  if (a.err) return a.err;
  const { id } = await params;
  const out = await dismissRecommendation(a.ctx, id);
  return json(out, out.ok ? 200 : 409);
}
