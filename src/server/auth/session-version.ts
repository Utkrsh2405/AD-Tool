/** True when a JWT's sessionVersion still matches the user's current one. Missing/stale means revoked. */
export function sessionVersionValid(tokenSv: unknown, currentSv: number | null | undefined): boolean {
  return typeof tokenSv === "number" && typeof currentSv === "number" && tokenSv === currentSv;
}
