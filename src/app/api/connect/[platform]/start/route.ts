import { NextRequest, NextResponse } from "next/server";
import type { Platform } from "@prisma/client";
import { getOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { createState } from "@/server/connections/oauth-state";
import { getAppOrigin } from "@/server/url";
import { connectRedirectUri } from "@/server/connect/redirect";
import { oauthFor, parsePlatform } from "@/connectors/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const slug = (await params).platform;
  const platform = parsePlatform(slug);
  const fail = (code: string) => NextResponse.redirect(new URL(`/settings/connections?connect=${platform ? slug : ""}&error=${code}`, req.url));
  if (!platform) return fail("connect_failed");

  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.redirect(new URL("/login", req.url));
  if (!hasRole(ctx.role, "ADMIN")) return fail("admin_only");

  let shop: string | undefined;
  if (platform === "SHOPIFY") {
    const raw = (req.nextUrl.searchParams.get("shop") ?? "").trim().toLowerCase();
    // Accept "mystore", "My Store", "mystore.myshopify.com" or a pasted admin.shopify.com/store/<handle> URL.
    const bare = raw.replace(/^https?:\/\//, "").replace(/^www\./, "");
    const adminMatch = bare.match(/^admin\.shopify\.com\/store\/([^/?#]+)/);
    const handle = adminMatch ? adminMatch[1] : bare.split(/[/.?#]/)[0].replace(/\s+/g, "-");
    if (!handle || !/^[a-z0-9][a-z0-9-]*$/.test(handle))
      return fail("invalid_shop");
    shop = `${handle}.myshopify.com`;
  }

  const origin = await getAppOrigin({ from: req });
  const { state, nonce } = createState({ orgId: ctx.orgId, userId: ctx.userId, platform: platform as Platform, shop, origin });
  let url: string;
  try {
    url = await oauthFor(platform).buildAuthUrl({ state, redirectUri: connectRedirectUri(origin, slug), shop });
  } catch (e) {
    console.error("[connect] buildAuthUrl failed", e instanceof Error ? e.message : e);
    return fail("not_configured");
  }

  const res = NextResponse.redirect(url);
  res.cookies.set("oauth_nonce", nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/api/connect",
  });
  return res;
}
