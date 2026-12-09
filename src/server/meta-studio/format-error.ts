/** Turns connector / platform errors into one plain-English sentence. Never includes tokens. */
export function friendlyMetaError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const msg = raw.replace(/access_token=[^&\s"]+/gi, "access_token=hidden").replace(/EAA[A-Za-z0-9]{20,}/g, "hidden");
  if (/not implemented/i.test(msg)) return "This part of the Meta connection is still being set up. Please try again in a little while.";
  if (/1870090|custom audience terms|terms of service/i.test(msg)) {
    return "Meta needs you to accept its Custom Audience terms first. Open Ads Manager, go to Audiences, choose Create audience, then Customer list, accept the terms, and try again.";
  }
  if (/\b190\b|invalid oauth|access token|session has expired|expired token/i.test(msg)) return "Your Meta connection has expired. Reconnect Meta in Settings, then try again.";
  if (/\(#?(4|17|32|613|80004)\)|rate limit|too many calls|request limit/i.test(msg)) return "Meta is asking us to slow down. Wait a minute and try again.";
  if (/permission|\b(10|200)\b.*(permission|not authorized)|not authorized/i.test(msg)) return "Your Meta login does not have permission for this. Check your role on the ad account, or reconnect Meta.";
  if (/ECONN|ETIMEDOUT|fetch failed|network|timeout/i.test(msg)) return "We could not reach Meta. Check your connection and try again.";
  const short = msg.trim().slice(0, 220);
  return short ? `Meta said: ${short}` : "Something went wrong talking to Meta. Please try again.";
}
