import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) if (sp[k]) keep.set(k, sp[k]!);
  const qs = keep.toString();
  redirect(qs ? `/creative-manager/ads?${qs}` : "/creative-manager/ads");
}
