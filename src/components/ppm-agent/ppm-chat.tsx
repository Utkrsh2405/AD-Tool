"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SampleBadge } from "@/components/demo/demo-badge";
import { SUGGESTIONS, type ChatLink } from "@/lib/ppm-agent/intents";
import { askPpmAgent } from "@/server/ppm-agent/chat";

interface Msg { role: "user" | "agent"; text: string; links?: ChatLink[]; sample?: boolean; note?: string; error?: boolean }

export function PpmChat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [phrase, setPhrase] = useState(false);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t || pending) return;
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setQ("");
    start(async () => {
      const r = await askPpmAgent(t, phrase).catch(() => ({ ok: false as const, error: "Something went wrong. Please try again." }));
      setMsgs((m) => [...m, r.ok ? { role: "agent", text: r.text, links: r.links, sample: r.isSample && phrase, note: r.note } : { role: "agent", text: r.error, error: true }]);
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <p className="rounded-md border border-border bg-surface2 p-3 text-xs text-muted">
        This is a rule-based assistant, not a general chatbot. It answers from your own product numbers (last 30 days) and never changes anything on Meta or Google. It links you to the page where you can act.
      </p>
      <div className="min-h-48 space-y-3" aria-live="polite" aria-label="Conversation">
        {msgs.length === 0 && <p className="text-sm text-muted">Ask a question, or tap one below.</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={`max-w-[90%] space-y-2 rounded-lg border p-3 text-sm ${m.role === "user" ? "border-accent bg-accent text-accentFg" : m.error ? "border-danger bg-card text-danger" : "border-border bg-card"}`}>
              {m.sample && <SampleBadge />}
              <p className="whitespace-pre-line">{m.text}</p>
              {m.note && <p className="text-xs text-muted">{m.note}</p>}
              {m.links && m.links.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {m.links.map((l) => <Link key={l.href} href={l.href} className="text-xs font-medium text-accent underline">{l.label}</Link>)}
                </div>
              )}
            </div>
          </div>
        ))}
        {pending && <p className="text-sm text-muted">Checking your numbers...</p>}
        <div ref={end} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" onClick={() => ask(s)} disabled={pending} className="rounded-full border border-border bg-card px-3 py-1.5 text-xs hover:bg-surface2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{s}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} aria-label="Your question" placeholder="Ask about ROAS, wasted spend or stop loss" className="h-10 min-w-0 flex-1 rounded-md border border-border bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <Button type="submit" disabled={pending || !q.trim()} aria-label="Send question"><Send className="h-4 w-4" /></Button>
      </form>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={phrase} onChange={(e) => setPhrase(e.target.checked)} />
        Reword answers with AI (numbers are checked against your data; shows a Sample label if AI is not set up)
      </label>
    </div>
  );
}
