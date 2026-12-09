import type { Metadata } from "next";
import { redirectToSetupIfIncomplete } from "@/server/setup/gate";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotForm } from "@/components/auth/forgot-form";

export const metadata: Metadata = { title: "Reset password" };
export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  await redirectToSetupIfIncomplete();
  return (
    <AuthShell title="Reset your password" subtitle="We will email you a 6-digit code, then you pick a new password.">
      <ForgotForm />
    </AuthShell>
  );
}
