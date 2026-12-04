import { MembershipRole, Platform } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError, requireWorkspaceRole } from "@/lib/authorization";
import { createOAuthState, setOAuthStateCookie } from "@/lib/oauth-state";

const platformBySlug: Record<string, Platform> = {
  shopify: "SHOPIFY",
  meta: "META",
  "google-ads": "GOOGLE_ADS",
};

const shopDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/);

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

function callbackUri(platform: Platform) {
  const slug = platform === "GOOGLE_ADS" ? "google-ads" : platform.toLowerCase();
  return new URL(
    `/api/integrations/${slug}/callback`,
    requiredEnv("NEXT_PUBLIC_APP_URL"),
  ).toString();
}

function errorResponse(error: unknown) {
  if (error instanceof AuthorizationError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  throw error;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform: slug } = await context.params;
  const platform = platformBySlug[slug];
  if (!platform) {
    return NextResponse.json({ error: "Unsupported integration." }, { status: 404 });
  }

  const workspaceId = request.nextUrl.searchParams.get("workspaceId");
  if (!workspaceId) {
    return NextResponse.json({ error: "workspaceId is required." }, { status: 400 });
  }

  try {
    const { userId } = await requireWorkspaceRole(
      workspaceId,
      MembershipRole.ADMIN,
    );
    const { state } = createOAuthState(platform, workspaceId, userId);
    const redirectUri = callbackUri(platform);
    let authorizationUrl: URL;

    if (platform === "SHOPIFY") {
      const shop = shopDomainSchema.safeParse(
        request.nextUrl.searchParams.get("shop"),
      );
      if (!shop.success) {
        return NextResponse.json(
          { error: "shop must be a valid *.myshopify.com domain." },
          { status: 400 },
        );
      }

      authorizationUrl = new URL(
        `https://${shop.data}/admin/oauth/authorize`,
      );
      authorizationUrl.search = new URLSearchParams({
        client_id: requiredEnv("SHOPIFY_API_KEY"),
        scope: requiredEnv("SHOPIFY_SCOPES"),
        redirect_uri: redirectUri,
        state,
      }).toString();
    } else if (platform === "META") {
      authorizationUrl = new URL(
        `https://www.facebook.com/${requiredEnv("META_API_VERSION")}/dialog/oauth`,
      );
      authorizationUrl.search = new URLSearchParams({
        client_id: requiredEnv("META_APP_ID"),
        redirect_uri: redirectUri,
        response_type: "code",
        scope:
          "ads_read,ads_management,business_management,catalog_management",
        state,
      }).toString();
    } else {
      authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorizationUrl.search = new URLSearchParams({
        client_id: requiredEnv("GOOGLE_ADS_CLIENT_ID"),
        redirect_uri: redirectUri,
        response_type: "code",
        scope:
          "https://www.googleapis.com/auth/adwords openid email profile",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      }).toString();
    }

    const response = NextResponse.redirect(authorizationUrl);
    setOAuthStateCookie(response, platform, state);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
