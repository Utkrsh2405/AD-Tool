import type { Metadata } from "next";
import { requireSetupOpen } from "@/server/setup/gate";
import { getSetupStatus } from "@/server/setup/status";
import { SetupWizard } from "@/components/setup-wizard/wizard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up AdPilot" };

export default async function SetupPage() {
  const setupState = await requireSetupOpen();
  if (setupState === "unavailable") {
    return (
      <main className="min-h-dvh bg-bg px-4 py-12 text-fg">
        <section className="mx-auto max-w-xl rounded-xl border border-border bg-card p-6">
          <p className="text-xs font-medium uppercase tracking-wide text-accent">First-time setup</p>
          <h1 className="mt-2 text-2xl font-semibold">Setup needs a working database</h1>
          <p className="mt-3 text-sm text-muted">
            AdPilot could not read its setup state, so it cannot safely open the setup wizard yet.
          </p>
          <p className="mt-3 text-sm text-muted">
            In Vercel, verify <code>DATABASE_URL</code> and <code>DIRECT_URL</code>, apply the Prisma schema with
            <code> npx prisma db push</code>, and make sure <code>ENCRYPTION_KEY_V1</code> matches the key used
            for any existing settings. Then redeploy and reload this page.
          </p>
        </section>
      </main>
    );
  }
  const status = await getSetupStatus();
  return <SetupWizard initial={status} />;
}
