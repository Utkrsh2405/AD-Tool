"use client";
import { useState, useTransition } from "react";
import { CalendarClock } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { saveSchedule } from "@/app/(app)/reports/actions";

const PRESETS = [
  { key: "daily", label: "Every day at 9:00 AM" },
  { key: "weekly", label: "Every Monday at 9:00 AM" },
  { key: "monthly", label: "1st of every month at 9:00 AM" },
] as const;
const FORMATS = ["XLSX", "CSV", "PDF"] as const;

const SNIPPET = `function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  data.tables.forEach(function (t) {
    var sh = ss.getSheetByName(t.title) || ss.insertSheet(t.title);
    sh.clear();
    var head = t.columns.map(function (c) { return c.label; });
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    if (t.rows.length) sh.getRange(2, 1, t.rows.length, head.length).setValues(t.rows);
  });
  return ContentService.createTextOutput("ok");
}`;

export function ScheduleDialog({ kind, title, isAdmin }: { kind: string; title: string; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["key"]>("daily");
  const [formats, setFormats] = useState<string[]>(["XLSX"]);
  const [emails, setEmails] = useState("");
  const [webhook, setWebhook] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    setMsg(null);
    start(async () => {
      const r = await saveSchedule({
        kind, preset, formats,
        recipients: emails.split(/[\s,;]+/).filter(Boolean),
        webhookUrl: webhook || null,
      });
      if (r.ok) { toast.success("Schedule saved. Reports are sent at 9:00 AM IST."); setEmails(""); setWebhook(""); setOpen(false); }
      else setMsg({ ok: false, text: r.error });
    });
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}><CalendarClock size={15} aria-hidden /> Schedule</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Schedule: ${title}`} description="We will send this report on repeat so you never have to remember." className="max-h-[85vh] max-w-lg overflow-y-auto">
        <div className="space-y-4">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">How often</span>
            <select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg">
              {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <fieldset className="text-sm">
            <legend className="mb-1 text-muted">Files to attach</legend>
            <div className="flex gap-4">
              {FORMATS.map((f) => (
                <label key={f} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={formats.includes(f)} onChange={(e) => setFormats(e.target.checked ? [...formats, f] : formats.filter((x) => x !== f))} />
                  {f}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Send to (email addresses, comma separated)</span>
            <textarea value={emails} onChange={(e) => setEmails(e.target.value)} rows={2} className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg" placeholder="founder@brand.in, ops@brand.in" />
            {!isAdmin && <span className="mt-1 block text-xs text-muted">Teammates only. An admin can add outside addresses.</span>}
          </label>
          {isAdmin && (
            <div className="space-y-2">
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Optional: sync to Google Sheets (web app link)</span>
                <input value={webhook} onChange={(e) => setWebhook(e.target.value)} type="url" inputMode="url" placeholder="https://script.google.com/macros/s/.../exec" className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg" />
              </label>
              <details className="text-xs text-muted">
                <summary className="cursor-pointer">How to set this up in Google Sheets</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-4">
                  <li>Open your Sheet, then Extensions and Apps Script.</li>
                  <li>Paste this code, replacing what is there.</li>
                  <li>Deploy as a Web app, run as you, and allow access to anyone with the link.</li>
                  <li>Paste the web app link above. Each run rewrites one tab per table.</li>
                </ol>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-border/40 p-2 text-[11px] text-fg">{SNIPPET}</pre>
              </details>
            </div>
          )}
          {msg && <p role="status" className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={submit} disabled={pending || !formats.length}>{pending ? "Saving..." : "Save schedule"}</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
