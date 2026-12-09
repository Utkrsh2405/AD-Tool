import { DEFAULT_METHODS, getSetting, resolveEmailProvider, resolveGoogleCreds } from "@/server/settings/store";

export interface LoginOptions {
  google: boolean;
  password: boolean;
  /** Passwordless email code. */
  codeLogin: boolean;
  /** Password first, then an emailed code. */
  secondFactor: boolean;
  devLogin: boolean;
}

/** Public-safe: which sign-in methods the login page may show. Server-only, no secrets. */
export async function getLoginOptions(): Promise<LoginOptions> {
  const m = { ...DEFAULT_METHODS, ...(await getSetting("auth.methods")) };
  const [g, mail] = await Promise.all([resolveGoogleCreds().catch(() => null), resolveEmailProvider().catch(() => null)]);
  const canMail = !!mail || process.env.NODE_ENV === "development";
  const otpOn = m.emailOtp && m.otpAs !== "OFF" && canMail;
  return {
    google: m.google && !!g,
    password: m.password,
    codeLogin: otpOn && m.otpAs === "LOGIN",
    secondFactor: m.password && otpOn && m.otpAs === "SECOND_FACTOR",
    devLogin: process.env.NODE_ENV === "development" && process.env.ALLOW_DEV_LOGIN === "1",
  };
}
