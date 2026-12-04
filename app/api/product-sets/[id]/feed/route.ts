import { Platform } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { destinationSettingsSchema, productSetItemIds } from "@/lib/product-sets/service";
import { verifyResourceSignature } from "@/lib/signed-token";

export const dynamic = "force-dynamic";

function tsvCell(value: string) {
  return value.replace(/[\t\r\n]+/g, " ");
}

/** Merchant Center supplemental feed that assigns a custom label to every item in the product set. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (!verifyResourceSignature("product-set-feed", id, token)) {
    return NextResponse.json({ error: "Invalid feed token." }, { status: 403 });
  }
  const destination = await prisma.productSetDestination.findUnique({
    where: { id },
    select: {
      productSetId: true, platform: true, customLabelIndex: true, customLabelValue: true, settings: true,
      productSet: { select: { name: true } },
    },
  });
  if (!destination || destination.platform !== Platform.GOOGLE_ADS || destination.customLabelIndex === null) {
    return NextResponse.json({ error: "Feed not found." }, { status: 404 });
  }
  const settings = destinationSettingsSchema.parse(destination.settings ?? {});
  const items = await productSetItemIds(destination.productSetId, Platform.GOOGLE_ADS, settings);
  const label = tsvCell(destination.customLabelValue ?? destination.productSet.name);
  const lines = [`id\tcustom_label_${destination.customLabelIndex}`, ...items.map((item) => `${tsvCell(item.itemId)}\t${label}`)];
  return new NextResponse(`${lines.join("\n")}\n`, {
    headers: {
      "content-type": "text/tab-separated-values; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
