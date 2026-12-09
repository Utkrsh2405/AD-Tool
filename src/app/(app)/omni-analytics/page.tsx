import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const VIEWS: Record<string, string> = { "media-mix": "media-mix", "store-report": "store-report", "conversion-quality": "capi" };

/** Opens on Overview. Old ?view= links from the menu go to the matching page. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const keep = new URLSearchParams();
  for (const k of ["from", "to", "preset"]) { const v = sp[k]; if (typeof v === "string") keep.set(k, v); }
  const view = typeof sp.view === "string" ? VIEWS[sp.view] : undefined;
  const qs = keep.toString();
  redirect(`/omni-analytics/${view ?? "overview"}${qs ? `?${qs}` : ""}`);
}
