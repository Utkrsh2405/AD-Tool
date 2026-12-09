import { redirect } from "next/navigation";
import { getSettingStrict } from "@/server/settings/store";

/**
 * True once the first-run wizard has been finished. Reads the row directly; any read error (DB down,
 * undecryptable value after a key change) counts as COMPLETE, so a failure can never re-open setup.
 */
export async function isSetupComplete(): Promise<boolean> {
  try {
    return !!(await getSettingStrict("app.setup"))?.completedAt;
  } catch (err) {
    // Never silent: a swallowed error here (stale Prisma client, DB down, bad key) hides setup state.
    console.error("[setup] isSetupComplete failed, treating setup as complete:", err instanceof Error ? err.name + ": " + err.message.slice(0, 200) : "unknown error");
    return true;
  }
}

/**
 * Call at the top of public entry pages (/login, /). While setup is incomplete, visitors are sent
 * to the wizard (fresh installs AND existing installs such as demo@ranger.in with no password).
 */
export async function redirectToSetupIfIncomplete(): Promise<void> {
  if (!(await isSetupComplete())) redirect("/setup");
}

/**
 * Call at the top of /setup pages. Reachable without a session ONLY while setup is incomplete.
 * Once complete, send visitors to /login (signed-in OWNER/ADMIN use /settings/sign-in instead).
 */
export async function requireSetupOpen(): Promise<void> {
  if (await isSetupComplete()) redirect("/login");
}

/**
 * For the (app) layout. Unauthenticated + incomplete -> /setup. In production signed-in users are
 * also held at /setup until it is finished; in development signed-in sessions are left alone so
 * existing local work is not interrupted.
 */
export async function enforceSetupForApp(signedIn: boolean): Promise<void> {
  if (await isSetupComplete()) return;
  if (!signedIn || process.env.NODE_ENV === "production") redirect("/setup");
}
