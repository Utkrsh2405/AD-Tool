"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { Field, PreviewConfirm, SimulatedBadge } from "@/components/studio";
import { formatNumberIndian } from "@/lib/format";
import { createSavedAudienceAction, listSavedAudiencesAction } from "@/server/meta-studio/targeting";
import { EMPTY_FORM } from "@/server/meta-studio/targeting-spec";
import type { SavedAudienceForm } from "@/server/meta-studio/types";
import { ReachPanel, TargetingFields } from "./targeting-fields";
import { useLoad } from "./use-load";

export function SavedAudiences({ accountId, simulated, canEdit }: { accountId: string; simulated: boolean; canEdit: boolean }) {
  const list = useLoad(() => listSavedAudiencesAction(accountId), [accountId]);
  const [form, setForm] = useState<SavedAudienceForm>(EMPTY_FORM);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true); setErr(null);
    const r = await createSavedAudienceAction(accountId, name, form);
    setBusy(false); setOpen(false);
    if (!r.ok) { setErr(r.error); toast.error(r.error); return; }
    toast.success(r.data.simulated ? "Saved audience created (simulated)." : "Saved audience created.");
    setName(""); setForm(EMPTY_FORM);
    void list.reload(true);
  }
  const places = form.regions.length + form.cities.length;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Card className="space-y-4 p-4 sm:p-5">
        <div><h3 className="text-base font-semibold">Saved audiences</h3><p className="text-sm text-muted">Save a set of targeting choices (age, places, interests) once and reuse it in any campaign.</p></div>
        {canEdit ? (
          <>
            <Field label="Name" htmlFor="sa-name"><Input id="sa-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Metro women 25 to 40" /></Field>
            <TargetingFields accountId={accountId} value={form} onChange={setForm} idPrefix="sa" />
            <div className="xl:hidden"><ReachPanel accountId={accountId} form={form} /></div>
            {err && <p role="alert" className="text-sm text-danger">{err}</p>}
            <div className="flex justify-end"><Button disabled={name.trim().length < 2 || form.ageMin > form.ageMax} onClick={() => setOpen(true)}>Review and save</Button></div>
          </>
        ) : <p className="text-sm text-muted">You can see saved audiences here. Ask a Marketer or admin to create new ones.</p>}
      </Card>
      <aside className="space-y-4">
        <div className="hidden xl:block"><ReachPanel accountId={accountId} form={form} /></div>
        <Card className="p-4">
          <h4 className="text-sm font-semibold">Your saved audiences</h4>
          {list.loading && !list.data ? <Skeleton className="mt-3 h-16" /> : list.error ? <p role="alert" className="mt-2 text-sm text-danger">{list.error}</p> : (list.data ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : (
            <ul className="mt-2 divide-y divide-border">
              {(list.data ?? []).map((s) => (
                <li key={s.key} className="py-2 text-sm">
                  <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>{s.simulated && <SimulatedBadge />}</div>
                  <p className="text-xs text-muted">{s.sizeUpper ? `About ${formatNumberIndian(s.sizeUpper)} people` : "Size not available"}{s.form ? ` · ages ${s.form.ageMin} to ${s.form.ageMax}` : ""}</p>
                  {canEdit && s.form && <Button variant="ghost" className="mt-1 px-2 py-1 text-xs" onClick={() => { setForm(s.form as SavedAudienceForm); setName(`${s.name} copy`); toast.info("Loaded into the form. Change anything and save as new."); }}>Use as a starting point</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>
      <PreviewConfirm open={open} onClose={() => setOpen(false)} busy={busy} simulated={simulated} safeLabel="Save audience" onConfirm={save} title="Save this audience?"
        summary={[`"${name}" for people aged ${form.ageMin} to ${form.ageMax}${form.genders !== "all" ? `, ${form.genders === "female" ? "women" : "men"}` : ""}.`, places ? `Only in ${[...form.regions, ...form.cities].map((p) => p.name).join(", ")}.` : "Across all of India.", form.interests.length ? `Interested in ${form.interests.map((i) => i.name).join(", ")}.` : "No interest filter.", "Saving does not show ads or spend money."]} />
    </div>
  );
}
