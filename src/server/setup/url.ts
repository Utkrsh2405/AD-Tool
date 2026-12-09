"use server";

import type { ActionResult, RedirectUris } from "@/lib/auth-setup/contract";
import { normalizeOrigin } from "@/lib/app-url";
import { logAudit } from "@/server/audit";
import { deleteSetting, getSetting, setSetting } from "@/server/settings/store";
import { redirectUris } from "@/server/url";
import { fail, isProd, withAdmin } from "./lib";

/** Optional address override. Empty string clears it so the address is detected automatically again. */
export async function saveUrlOverride(raw: string): Promise<ActionResult<{ redirectUris: RedirectUris }>> {
  return withAdmin(
    async (a) => {
      const value = String(raw ?? "").trim();
      const before = (await getSetting("app.urlOverride"))?.url ?? null;
      if (!value) {
        await deleteSetting("app.urlOverride");
      } else {
        const origin = normalizeOrigin(value);
        if (!origin || origin.length > 200) return fail("Enter an address like https://app.yourbrand.com", { fieldErrors: { url: "Enter an address like https://app.yourbrand.com" } });
        if (isProd() && !origin.startsWith("https://")) return fail("A live address must start with https://", { fieldErrors: { url: "A live address must start with https://" } });
        await setSetting("app.urlOverride", { url: origin }, a.userId);
      }
      await logAudit({ orgId: a.orgId, userId: a.userId, action: "app.url.changed", entity: "setting", entityId: "app.urlOverride", before: { url: before }, after: { url: value ? normalizeOrigin(value) : null } });
      return { ok: true, data: { redirectUris: await redirectUris() } };
    },
    { key: "url-save", max: 20 },
  );
}
