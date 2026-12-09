import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Catalog Manager opens on Products. The chosen date range is kept. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) { const v = sp[k]; if (typeof v === "string") keep.set(k, v); }
  const qs = keep.toString();
  redirect(qs ? `/catalog-manager/products?${qs}` : "/catalog-manager/products");
}
