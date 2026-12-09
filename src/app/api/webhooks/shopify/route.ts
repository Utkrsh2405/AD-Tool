import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { enqueueWebhook } from "@/server/queues";

export const runtime = "nodejs";

function validHmac(raw: string, header: string | null): boolean {
  const secret = env().SHOPIFY_API_SECRET;
  if (!secret || !header) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const raw = await req.text(); // must be the untouched body for HMAC
  if (!validHmac(raw, req.headers.get("x-shopify-hmac-sha256"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  const externalId = req.headers.get("x-shopify-webhook-id");
  const topic = req.headers.get("x-shopify-topic");
  if (!externalId || !topic) return NextResponse.json({ error: "missing headers" }, { status: 400 });

  let payload: Prisma.InputJsonValue;
  try {
    payload = JSON.parse(raw) as Prisma.InputJsonValue;
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  try {
    const ev = await db.webhookEvent.create({
      data: {
        platform: "SHOPIFY",
        externalId,
        topic,
        shopDomain: req.headers.get("x-shopify-shop-domain")?.toLowerCase() ?? null,
        payload,
      },
    });
    await enqueueWebhook({ webhookEventId: ev.id });
  } catch (e) {
    // Duplicate delivery (unique platform+externalId): already handled, acknowledge.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ ok: true });
    throw e;
  }
  return NextResponse.json({ ok: true });
}
