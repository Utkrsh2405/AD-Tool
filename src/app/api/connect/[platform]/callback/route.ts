import { NextRequest, NextResponse } from "next/server";
import { getOrgContext } from "@/server/session";
import { verifyState } from "@/server/connections/oauth-state";
import { markConnection } from "@/server/connections/store";
import { getAppOrigin } from "@/server/url";
import { connectRedirectUri } from "@/server/connect/redirect";
import { enqueueSync } from "@/server/queues";
import { oauthFor, discoverFor, parsePlatform } from "@/connectors/registry";
import { db } from "@/server/db";

/** 1-click finish: verify -> store encrypted tokens -> auto-discover -> kick off 90-day backfill. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const slug = (await params).platform;
  const platform = parsePlatform(slug);
  const back = (q: string) => NextResponse.redirect(new URL(`/settings/connections?connect=${slug}&${q}`, req.url));
  if (!platform) return NextResponse.json({ error: "Unknown platform" }, { status: 404 });

  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) {
    console.warn(`[connect] provider returned error for ${slug}: ${sp.get("error")}`);
    return back(`error=${sp.get("error") === "access_denied" ? "access_denied" : "connect_failed"}`);
  }

  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.redirect(new URL("/login", req.url));

  let connectionId: string | undefined;
  try {
    const st = verifyState(sp.get("state") ?? "", req.cookies.get("oauth_nonce")?.value);
    if (st.platform !== platform || st.orgId !== ctx.orgId || st.userId !== ctx.userId)
      throw new Error("State does not match this session");

    ({ connectionId } = await oauthFor(platform).handleCallback({
      params: sp,
      redirectUri: connectRedirectUri(st.origin ?? (await getAppOrigin({ from: req })), slug),
      orgId: ctx.orgId,
      userId: ctx.userId,
      shop: st.shop,
    }));

    await discoverFor(platform)(connectionId);
    const run = await db.syncRun.create({
      data: { orgId: ctx.orgId, platform, connectionId, kind: "BACKFILL", status: "QUEUED" },
    });
    await enqueueSync(platform, { connectionId, orgId: ctx.orgId, kind: "BACKFILL", syncRunId: run.id, days: 90 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[connect] ${slug} callback failed: ${msg}`);
    if (connectionId) await markConnection(connectionId, "ERROR", msg);
    return back(`error=${/state|nonce/i.test(msg) ? "state_expired" : "connect_failed"}`);
  }

  const res = back(`connected=${slug}`);
  res.cookies.delete({ name: "oauth_nonce", path: "/api/connect" });
  return res;
}
