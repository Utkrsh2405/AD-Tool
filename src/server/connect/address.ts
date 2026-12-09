"use server";
import { revalidatePath } from "next/cache";
import { requireAuthAdmin } from "@/server/setup/actor";
import { getSetting, setSetting } from "@/server/settings/store";
import { getAppOrigin } from "@/server/url";
import { logAudit } from "@/server/audit";

/** One click: remember the address you are using now as the saved one (after moving to a new domain). */
export async function updateSavedAddress(): Promise<{ ok: true; origin: string } | { ok: false; message: string }> {
  try {
    const actor = await requireAuthAdmin();
    const origin = await getAppOrigin();
    const setup = await getSetting("app.setup");
    if (!setup) return { ok: false, message: "Finish the first-time setup before saving the address." };
    const previous = setup.lastKnownOrigin;
    await setSetting("app.setup", { ...setup, lastKnownOrigin: origin }, actor.userId);
    await logAudit({ orgId: actor.orgId, userId: actor.userId, action: "settings.appAddress.update", entity: "AppSetting", entityId: "app.setup", before: { origin: previous }, after: { origin } });
    revalidatePath("/settings/setup");
    return { ok: true, origin };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not update the address." };
  }
}
