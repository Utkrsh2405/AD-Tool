import type { Platform } from "@prisma/client";
import type { OAuthModule } from "./types";
import { oauth as shopifyOauth } from "./shopify/oauth";
import { oauth as metaOauth } from "./meta/oauth";
import { oauth as googleOauth } from "./google/oauth";
import { discover as shopifyDiscover } from "./shopify/discover";
import { discover as metaDiscover } from "./meta/discover";
import { discover as googleDiscover } from "./google/discover";

const SLUGS: Record<string, Platform> = { shopify: "SHOPIFY", meta: "META", google: "GOOGLE" };

export const parsePlatform = (slug: string): Platform | null => SLUGS[slug] ?? null;

export const oauthFor = (p: Platform): OAuthModule =>
  ({ SHOPIFY: shopifyOauth, META: metaOauth, GOOGLE: googleOauth })[p];

export const discoverFor = (p: Platform): ((connectionId: string) => Promise<void>) =>
  ({ SHOPIFY: shopifyDiscover, META: metaDiscover, GOOGLE: googleDiscover })[p];
