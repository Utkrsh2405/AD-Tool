"use server";

import type { ActionResult, SaveSignupInput } from "@/lib/auth-setup/contract";
import { logAudit } from "@/server/audit";
import { DEFAULT_SIGNUP, getSetting, setSetting } from "@/server/settings/store";
import { EMAIL_RE, fail, withAdmin } from "./lib";

const DOMAIN_RE = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export async function saveSignupPolicy(input: SaveSignupInput): Promise<ActionResult> {
  return withAdmin(async (a) => {
    if (!["OWNER_ONLY", "ALLOWLIST", "ANYONE"].includes(input.mode)) return fail("Choose who can sign in.");
    const emails = [...new Set((input.emails ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))].slice(0, 200);
    const domains = [...new Set((input.domains ?? []).map((d) => String(d).trim().toLowerCase().replace(/^@/, "")).filter(Boolean))].slice(0, 50);
    const badE = emails.filter((e) => !EMAIL_RE.test(e));
    const badD = domains.filter((d) => !DOMAIN_RE.test(d));
    if (badE.length || badD.length) {
      return fail("Some entries do not look right.", {
        fieldErrors: {
          ...(badE.length ? { emails: `Not a valid email: ${badE.slice(0, 3).join(", ")}` } : {}),
          ...(badD.length ? { domains: `Not a valid domain: ${badD.slice(0, 3).join(", ")}` } : {}),
        },
      });
    }
    if (input.mode === "ALLOWLIST" && !emails.length && !domains.length) return fail('Add at least one email or domain, or pick "Just me".');
    const before = { ...DEFAULT_SIGNUP, ...(await getSetting("auth.signup")) };
    const list = input.mode === "ALLOWLIST";
    const after = { mode: input.mode, emails: list ? emails : [], domains: list ? domains : [] };
    await setSetting("auth.signup", after, a.userId);
    await logAudit({ orgId: a.orgId, userId: a.userId, action: "auth.signup.changed", entity: "setting", entityId: "auth.signup", before, after });
    return { ok: true, data: undefined };
  });
}
