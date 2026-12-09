import { redirect } from "next/navigation";
import { getSettingStrict } from "@/server/settings/store";

export type SetupState = "complete" | "incomplete" | "unavailable";

/** Reads the persisted first-run state, distinguishing an unavailable database from a completed setup. */
export async function getSetupState(): Promise<SetupState> {
  try {
    return (await getSettingStrict("app.setup"))?.completedAt ? "complete" : "incomplete";
  } catch (err) {
    console.error("[setup] setup-state lookup failed:", err instanceof Error ? err.name + ": " + err.message.slice(0, 200) : "unknown error");
    return "unavailable";
  }
}

/** On read errors, keep state-changing setup operations closed so a failed lookup cannot reopen setup. */
export async function isSetupComplete(): Promise<boolean> {
  return (await getSetupState()) !== "incomplete";
}

/**
 * Call at the top of public entry pages (/login, /). While setup is incomplete, visitors are sent
 * to the wizard (fresh installs AND existing installs such as demo@ranger.in with no password).
 */
export async function redirectToSetupIfIncomplete(): Promise<void> {
  if ((await getSetupState()) !== "complete") redirect("/setup");
}

/**
 * Call at the top of /setup pages. Reachable without a session ONLY while setup is incomplete.
 * Once complete, send visitors to /login (signed-in OWNER/ADMIN use /settings/sign-in instead).
 */
export async function requireSetupOpen(): Promise<SetupState> {
  const state = await getSetupState();
  if (state === "complete") redirect("/login");
  return state;
}

/**
 * For the (app) layout. Unauthenticated + incomplete -> /setup. In production signed-in users are
 * also held at /setup until it is finished; in development signed-in sessions are left alone so
 * existing local work is not interrupted.
 */
export async function enforceSetupForApp(signedIn: boolean): Promise<void> {
  if ((await getSetupState()) === "complete") return;
  if (!signedIn || process.env.NODE_ENV === "production") redirect("/setup");
}
