/**
 * Shared types + exact server-action signatures for the sign-in setup feature.
 * Client-safe (types only). Stubs live in src/server/setup/* and src/server/auth-flows/*; builders
 * replace the `throw new Error("not implemented")` bodies WITHOUT changing exported signatures.
 * See docs/AUTH_SETUP_CONTRACTS.md for the ownership map and security rules.
 */
import type { PublicSettings } from "@/server/settings/store";
import type { RedirectUris } from "@/lib/app-url";

export type { PublicSettings, RedirectUris };

/** Every action returns this; never throw to the UI for expected problems (wrong code, weak password...). */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; retryAfterSec?: number };

export type OtpMode = "LOGIN" | "SECOND_FACTOR" | "OFF";
export type SignupMode = "OWNER_ONLY" | "ALLOWLIST" | "ANYONE";

export interface SetupStatus {
  complete: boolean;
  /** Users already in the database (existing installs). */
  hasUsers: boolean;
  hasPasswordUsers: boolean;
  /** Production requires the SETUP_KEY env var; the person types it into the claim step. */
  requiresSetupKey: boolean;
  /** SETUP_KEY env is missing in production: show a plain-English fix, claim is impossible. */
  setupKeyMissing: boolean;
  /** ADMIN_EMAIL is set: only that email may claim. (The address itself is not revealed.) */
  adminEmailRestricted: boolean;
  /** Whether the visitor already claimed (valid setup cookie) and may continue the wizard. */
  claimed: boolean;
  claimedEmail: string | null;
  origin: string;
  isLocalOrigin: boolean;
  redirectUris: RedirectUris;
  settings: PublicSettings;
  health: { db: boolean; redis: boolean; authSecret: boolean; encryptionKey: boolean };
  /** Existing user emails that could be claimed in dev/first run (no password yet). Empty in production. */
  claimableEmails: string[];
}

export interface ClaimInput {
  email: string;
  password: string;
  name?: string;
  /** Required in production; must equal env SETUP_KEY (constant-time compare). */
  setupKey?: string;
}

export interface SaveMethodsInput {
  password: boolean;
  emailOtp: boolean;
  google: boolean;
  otpAs: OtpMode;
}
export interface SaveGoogleInput {
  clientId: string;
  /** Empty string = keep the stored secret. */
  clientSecret: string;
}
export interface SaveEmailInput {
  provider: "RESEND" | "NONE";
  /** Empty string = keep the stored key. */
  apiKey: string;
  from: string;
}
export interface SaveSignupInput {
  mode: SignupMode;
  emails: string[];
  domains: string[];
}

export interface TestResult {
  ok: boolean;
  message: string;
}

/** What the setup UI shows for each sign-in/other item, to render checklists. */
export interface FinishData {
  redirectTo: string;
}

/** Login-time flows (src/server/auth-flows). All responses are generic: never reveal if an email has an account. */
export type RequestCodePurpose = "LOGIN" | "RESET" | "SETUP_VERIFY";
export interface RequestCodeData {
  /** Always true on ok: "if that email can sign in, a code is on its way". */
  sent: true;
  /** Seconds until another code can be requested. */
  cooldownSec: number;
  /** DEVELOPMENT ONLY and only when no email provider exists. Never set in production. */
  devCode?: string;
}
export interface PasswordLoginData {
  /** True: step 2 needed (code was sent); submit `pending` + code via signIn("password"). */
  needsCode: boolean;
  pending?: string;
  devCode?: string;
}

/** Signatures. Implementations are `export async function` in the file listed beside each. */
export interface SetupActions {
  /** src/server/setup/status.ts */ getSetupStatus(): Promise<SetupStatus>;
  /** src/server/setup/claim.ts */ claimSetup(input: ClaimInput): Promise<ActionResult<{ userId: string; email: string }>>;
  /** src/server/setup/methods.ts */ saveAuthMethods(input: SaveMethodsInput): Promise<ActionResult>;
  /** src/server/setup/google.ts */ saveGoogleCredentials(input: SaveGoogleInput): Promise<ActionResult<{ redirectUris: RedirectUris }>>;
  /** src/server/setup/google.ts */ testGoogleCredentials(): Promise<ActionResult<TestResult>>;
  /** src/server/setup/email.ts */ saveEmailProvider(input: SaveEmailInput): Promise<ActionResult>;
  /** src/server/setup/email.ts */ sendTestEmail(to?: string): Promise<ActionResult<TestResult>>;
  /** src/server/setup/signup.ts */ saveSignupPolicy(input: SaveSignupInput): Promise<ActionResult>;
  /** src/server/setup/finish.ts */ finishSetup(): Promise<ActionResult<FinishData>>;
  /** src/server/setup/finish.ts */ getRedirectUris(): Promise<RedirectUris>;
}

export interface AuthFlowActions {
  /** auth-flows/request-code.ts */ requestLoginCode(email: string, purpose?: RequestCodePurpose): Promise<ActionResult<RequestCodeData>>;
  /** auth-flows/verify-code.ts */ verifyLoginCode(email: string, code: string, purpose: RequestCodePurpose): Promise<ActionResult<{ verified: true }>>;
  /** auth-flows/password-login.ts */ startPasswordLogin(email: string, password: string): Promise<ActionResult<PasswordLoginData>>;
  /** auth-flows/reset.ts */ requestPasswordReset(email: string): Promise<ActionResult<RequestCodeData>>;
  /** auth-flows/reset.ts */ completePasswordReset(input: { email: string; code: string; newPassword: string }): Promise<ActionResult>;
  /** auth-flows/change-password.ts */ changePassword(input: { currentPassword: string; newPassword: string }): Promise<ActionResult>;
}
