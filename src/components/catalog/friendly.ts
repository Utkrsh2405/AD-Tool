/** Strip anything that looks like a secret and keep it short. */
export function sanitise(raw: string): string {
  return raw
    .replace(/\b(access_token|refresh_token|token|secret|api_?key|authorization)\b["'=: ]+[^\s&"',}]+/gi, "$1=[hidden]")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[hidden]")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

/** Turns a raw sync error into plain English plus a short, safe 'details' string. */
export function friendlySyncError(raw: string | null | undefined, platform: "META" | "GOOGLE"): { message: string; details: string } {
  const name = platform === "META" ? "Meta" : "Google";
  const r = raw ?? "";
  const details = sanitise(r) || "No extra details.";
  if (/\bunauthori[sz]ed\b|\bauth(entication)? (error|failed)\b|\b(access )?token (has )?(expired|invalid)|expired|reauth|revoked|\b(401|190)\b/i.test(r))
    return { message: `Your ${name} connection needs to be reconnected.`, details };
  if (/rate|too many|quota|\b429\b|busy|limit/i.test(r))
    return { message: `${name} is busy right now. We will try again shortly.`, details };
  if (/not found|\b404\b|no catalog|data ?source/i.test(r))
    return { message: `We could not find the ${name} catalog. Check your connection in Settings.`, details };
  if (/unmatched|no products matched/i.test(r))
    return { message: `Some products could not be matched in ${name}.`, details };
  return { message: `Something went wrong while sending to ${name}. We will retry automatically.`, details };
}

export function slugify(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}
