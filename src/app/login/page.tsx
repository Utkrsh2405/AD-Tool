import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/server/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { redirectToSetupIfIncomplete } from "@/server/setup/gate";
import { getLoginOptions } from "@/server/auth-flows/public";
import { getAppOrigin } from "@/server/url";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { safeCallbackPath } from "@/components/auth/safe-redirect";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; reset?: string }> }) {
  await redirectToSetupIfIncomplete();
  const sp = await searchParams;
  const target = safeCallbackPath(sp.callbackUrl, await getAppOrigin());
  if ((await auth())?.user) redirect(target);
  const options = await getLoginOptions();
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to see your Shopify, Meta and Google Ads numbers in one place."
      footer={<>New here? After signing in, choose <strong>Try with demo data</strong> to explore with sample numbers.</>}
    >
      <LoginForm options={options} callbackUrl={target} notice={sp.reset === "1" ? "Password changed. Please sign in with your new password." : null} />
      {options.devLogin && (
        <form
          className="space-y-2 border-t border-border pt-4"
          action={async (fd: FormData) => {
            "use server";
            if (process.env.NODE_ENV !== "development" || process.env.ALLOW_DEV_LOGIN !== "1") return;
            await signIn("dev", { email: String(fd.get("email") ?? ""), redirectTo: target });
          }}
        >
          <p className="text-xs text-muted">Local development only</p>
          <Input name="email" type="email" required placeholder="you@example.com" aria-label="Email for dev login" />
          <Button variant="secondary" className="w-full" type="submit">Dev login</Button>
        </form>
      )}
    </AuthShell>
  );
}
