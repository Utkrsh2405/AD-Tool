import { z } from "zod";

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

const metaErrorSchema = z.object({
  error: z.object({ message: z.string().optional(), error_user_msg: z.string().optional() }).passthrough(),
});

async function errorDetail(response: Response) {
  try {
    const parsed = metaErrorSchema.safeParse(await response.json());
    const message = parsed.success ? parsed.data.error.error_user_msg ?? parsed.data.error.message : undefined;
    return message ? `: ${message.slice(0, 300)}` : "";
  } catch {
    return "";
  }
}

export async function graphRequest<T>(
  path: string,
  token: string,
  query: URLSearchParams,
  schema: z.ZodType<T>,
) {
  const url = new URL(`https://graph.facebook.com/${requiredEnv("META_API_VERSION")}/${path}`);
  url.search = query.toString();
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25_000),
  });
  if (response.status === 429) {
    throw new Error("Meta API rate limit reached; retry the sync job.");
  }
  if (!response.ok) throw new Error(`Meta API request failed (${response.status}).`);
  const body: unknown = await response.json();
  return schema.parse(body);
}

/** Form-encoded Graph API write; object and array values are JSON-encoded as the API expects. */
export async function graphPost<T>(
  path: string,
  token: string,
  params: Record<string, string | number | boolean | object>,
  schema: z.ZodType<T>,
) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    body.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  const response = await fetch(
    `https://graph.facebook.com/${requiredEnv("META_API_VERSION")}/${path}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(25_000),
    },
  );
  if (response.status === 429) throw new Error("Meta API rate limit reached; retry later.");
  if (!response.ok) {
    throw new Error(`Meta API write failed (${response.status})${await errorDetail(response)}`);
  }
  return schema.parse(await response.json());
}
