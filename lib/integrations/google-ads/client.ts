import { z } from "zod";

export const GOOGLE_ADS_API_VERSION = "v20";

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

const googleErrorSchema = z.object({
  error: z.object({ message: z.string().optional() }).passthrough(),
});

export async function googleAdsRequest(
  path: string,
  token: string,
  body?: unknown,
) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "developer-token": requiredEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
    "content-type": "application/json",
  };
  const managerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replaceAll("-", "");
  if (managerId) headers["login-customer-id"] = managerId;

  const response = await fetch(
    `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    },
  );
  if (response.status === 429 || response.status === 503) {
    throw new Error("Google Ads API is rate-limited or unavailable; retry the sync job.");
  }
  if (!response.ok) {
    let detail = "";
    try {
      const parsed = googleErrorSchema.safeParse(await response.json());
      if (parsed.success && parsed.data.error.message) detail = `: ${parsed.data.error.message.slice(0, 300)}`;
    } catch {
      // Keep the status-only message when the error body is not JSON.
    }
    throw new Error(`Google Ads API request failed (${response.status})${detail}`);
  }
  return response.json() as Promise<unknown>;
}

const mutateResponseSchema = z.object({
  results: z.array(z.object({ resourceName: z.string() })).default([]),
});

export async function googleAdsMutate(
  token: string,
  customerId: string,
  resource: "campaigns" | "campaignBudgets",
  operations: unknown[],
) {
  return mutateResponseSchema.parse(
    await googleAdsRequest(`customers/${customerId}/${resource}:mutate`, token, { operations }),
  ).results;
}

const searchResponseSchema = z.array(
  z.object({ results: z.array(z.record(z.string(), z.unknown())).default([]) }),
);

export async function googleAdsSearch(token: string, customerId: string, query: string) {
  const chunks = searchResponseSchema.parse(
    await googleAdsRequest(`customers/${customerId}/googleAds:searchStream`, token, { query }),
  );
  return chunks.flatMap((chunk) => chunk.results);
}
