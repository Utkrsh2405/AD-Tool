import type { Metadata } from "next";
import { requireSetupOpen } from "@/server/setup/gate";
import { getSetupStatus } from "@/server/setup/status";
import { SetupWizard } from "@/components/setup-wizard/wizard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up AdPilot" };

export default async function SetupPage() {
  await requireSetupOpen();
  const status = await getSetupStatus();
  return <SetupWizard initial={status} />;
}
