import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import type { NextAuthConfig } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "./db";
import { DEFAULT_METHODS, getSetting, resolveGoogleCreds } from "./settings/store";
import { checkPasswordLogin } from "./auth/credentials";
import { isSignInAllowed } from "./auth/policy";
import { verifyPendingToken } from "./auth/pending";
import { verifyCode } from "./auth/otp";
import { clientIp, limitAuthAction } from "./auth/rate-limit";
import { sessionVersionValid } from "./auth/session-version";

/**
 * Sign-in methods are decided at request time from settings (see settings/store.ts) so the setup
 * wizard can switch them on without a redeploy:
 *   - Google            (auth.methods.google + credentials from env or DB)
 *   - "password"        email + password. With otpAs === "SECOND_FACTOR" it needs step 2 (pending token + code).
 *   - "email-otp"       passwordless email code (otpAs === "LOGIN")
 *   - "dev"             email-only, ONLY when NODE_ENV === "development" && ALLOW_DEV_LOGIN === "1"
 * Error codes (CredentialsSignin.code): "invalid", "locked", "rate_limited", "otp_invalid".
 */
class Coded extends CredentialsSignin {
  constructor(public code: string) {
    super();
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const devLoginEnabled = () => process.env.NODE_ENV === "development" && process.env.ALLOW_DEV_LOGIN === "1";

async function buildConfig(): Promise<NextAuthConfig> {
  const [m, gcreds] = await Promise.all([getSetting("auth.methods"), resolveGoogleCreds()]);
  const methods = { ...DEFAULT_METHODS, ...m };
  const otpOn = methods.emailOtp && methods.otpAs !== "OFF";
  const secondFactor = methods.password && otpOn && methods.otpAs === "SECOND_FACTOR";
  const providers: NextAuthConfig["providers"] = [];

  if (methods.google && gcreds) {
    // Google verifies emails; the signIn callback also insists on email_verified.
    providers.push(Google({ clientId: gcreds.clientId, clientSecret: gcreds.clientSecret, allowDangerousEmailAccountLinking: true }));
  }

  if (methods.password) {
    providers.push(
      Credentials({
        id: "password",
        name: "Email and password",
        credentials: { email: {}, password: {}, pending: {}, code: {} },
        async authorize(c, request) {
          const email = str(c?.email).trim().toLowerCase();
          const ip = clientIp(request?.headers);
          if (secondFactor) {
            // Step 2: signed pending token from step 1 + the emailed code.
            const p = verifyPendingToken(str(c?.pending));
            if (!p || p.email !== email) throw new Coded("invalid");
            const rl = await limitAuthAction("pw2fa", email, ip, { perEmail: 15, perIp: 60, windowSec: 900 });
            if (!rl.ok) throw new Coded("rate_limited");
            const v = await verifyCode({ email, purpose: "LOGIN", code: str(c?.code) });
            if (!v.ok) throw new Coded("otp_invalid");
            const u = await db.user.findUnique({ where: { id: p.uid } });
            if (!u || u.email !== email || (u.lockedUntil && u.lockedUntil > new Date())) throw new Coded("invalid");
            return { id: u.id, email: u.email, name: u.name };
          }
          const r = await checkPasswordLogin(email, str(c?.password), ip);
          if (!r.ok) throw new Coded(r.code);
          return { id: r.user.id, email: r.user.email, name: r.user.name };
        },
      }),
    );
  }

  if (otpOn && methods.otpAs === "LOGIN") {
    providers.push(
      Credentials({
        id: "email-otp",
        name: "Email code",
        credentials: { email: {}, code: {} },
        async authorize(c, request) {
          const email = str(c?.email).trim().toLowerCase();
          const rl = await limitAuthAction("otplogin", email, clientIp(request?.headers), { perEmail: 15, perIp: 60, windowSec: 900 });
          if (!rl.ok) throw new Coded("rate_limited");
          const v = await verifyCode({ email, purpose: "LOGIN", code: str(c?.code) });
          if (!v.ok) throw new Coded("otp_invalid");
          const gate = await isSignInAllowed(email);
          if (!gate.allowed) throw new Coded("otp_invalid"); // same message: no account enumeration
          const u = await db.user.upsert({
            where: { email },
            create: { email, name: email.split("@")[0], emailVerified: new Date() },
            update: { emailVerified: new Date() },
          });
          return { id: u.id, email: u.email, name: u.name };
        },
      }),
    );
  }

  if (devLoginEnabled()) {
    providers.push(
      Credentials({
        id: "dev",
        name: "Dev login",
        credentials: { email: {} },
        async authorize(c) {
          if (!devLoginEnabled()) return null;
          const email = str(c?.email).toLowerCase();
          if (!email) return null;
          return db.user.upsert({ where: { email }, create: { email, name: email.split("@")[0] }, update: {} });
        },
      }),
    );
  }

  return {
    adapter: PrismaAdapter(db),
    session: { strategy: "jwt" },
    pages: { signIn: "/login" },
    trustHost: true,
    providers,
    callbacks: {
      async signIn({ user, account, profile }) {
        if (account?.provider === "google") {
          if (!(profile as { email_verified?: boolean } | undefined)?.email_verified) return false;
          const email = user.email ?? "";
          return (await isSignInAllowed(email)).allowed;
        }
        return true; // Credentials providers enforce their own rules in authorize()
      },
      async jwt({ token, user }) {
        if (user?.id) {
          token.sub = user.id;
          const u = await db.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true } });
          token.sv = u?.sessionVersion ?? 0;
          return token;
        }
        if (token.sub && typeof token.sv === "number") {
          // Password reset bumps sessionVersion: older sessions stop working.
          const u = await db.user.findUnique({ where: { id: token.sub }, select: { sessionVersion: true } });
          if (!u || u.sessionVersion !== token.sv) return null;
        }
        return token;
      },
      async session({ session, token }) {
        if (token.sub) {
          // Revocation must hold even where a null jwt() result does not clear the session: a token whose
          // sessionVersion no longer matches (password changed/reset) yields a signed-out session.
          const u = await db.user.findUnique({ where: { id: token.sub }, select: { sessionVersion: true } });
          if (!u || !sessionVersionValid(token.sv, u.sessionVersion)) return { expires: session.expires } as typeof session;
          if (session.user) (session.user as { id?: string }).id = token.sub;
        }
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => buildConfig());
