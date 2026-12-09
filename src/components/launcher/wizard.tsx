"use client";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { CampaignDraftSpec } from "@/lib/campaigns/types";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import { saveDraft } from "@/server/campaigns/drafts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { Check, Cloud, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { StepCreatives } from "./step-creatives";
import { StepGoal } from "./step-goal";
import { StepGoogle } from "./step-google";
import { StepMeta } from "./step-meta";
import { StepPreviews } from "./step-previews";
import { StepReview } from "./step-review";
import { StepUtm } from "./step-utm";
import { reducer, STEPS, type FieldError, type WizardOptions } from "./state";
import { initialSpec } from "./state";
import { WizardCtx } from "./wizard-context";

/** Which step a validation path belongs to, so we only block on the step the user is leaving. */
function stepOf(path: string): number {
  if (path.startsWith("meta.creatives") || path.startsWith("google.pmax.imageAssetIds") || path.startsWith("google.pmax.logoAssetId")) return 2;
  if (path.startsWith("utm")) return 3;
  if (path.startsWith("meta") || path.startsWith("google")) return 1;
  return 0;
}

export function Wizard({ options: initialOptions, draft, canPublish }: {
  options: WizardOptions; draft?: { id: string; spec: CampaignDraftSpec }; canPublish: boolean;
}) {
  const [options, setOptions] = useState(initialOptions);
  // A resumed draft opens on the first step that still has problems (or the review step when complete).
  const startStep = (() => {
    if (!draft) return 0;
    const v = parseDraftSpec(draft.spec);
    return v.ok ? STEPS.length - 1 : Math.min(...v.errors.map((e) => stepOf(e.path)));
  })();
  const [maxStep, setMaxStep] = useState(startStep);
  const [state, dispatch] = useReducer(reducer, {
    draftId: draft?.id, step: startStep, spec: draft?.spec ?? initialSpec(), errors: [], saving: "idle",
  });
  const idRef = useRef(draft?.id);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const first = useRef(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (state.saving === "saved") setSavedAt(Date.now()); }, [state.saving]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);
  const savedLabel = (() => {
    if (state.saving === "saving") return "Saving...";
    if (state.saving === "error") return "Couldn't save. Check your connection.";
    if (!savedAt) return "Not saved yet";
    const m = Math.floor((Date.now() - savedAt) / 60000);
    return m < 1 ? "Saved just now" : `Saved ${m} min ago`;
  })();

  /** Saves the draft (serialised so we never create two). Returns errors, or [] when saved. */
  const save = useCallback((spec: CampaignDraftSpec, partial: boolean): Promise<FieldError[]> => {
    const job = queue.current.then(async () => {
      dispatch({ type: "saving", value: "saving" });
      try {
        const r = await saveDraft({ id: idRef.current, spec, name: spec.name.trim() || "Untitled draft", partial });
        if (r.ok) {
          if (!idRef.current) window.history.replaceState(null, "", `?draft=${r.id}`);
          idRef.current = r.id;
          dispatch({ type: "draftId", id: r.id });
          dispatch({ type: "saving", value: "saved" });
          return [] as FieldError[];
        }
        dispatch({ type: "saving", value: "idle" });
        return r.errors;
      } catch {
        dispatch({ type: "saving", value: "error" });
        return [{ path: "", message: "We couldn't save your draft. Check your connection." }];
      }
    });
    queue.current = job;
    return job;
  }, []);

  // Autosave quietly; errors only surface when the user presses Next.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!state.spec.name.trim() && !idRef.current) return;
    const t = setTimeout(() => void save(state.spec, true), 1500);
    return () => clearTimeout(t);
  }, [state.spec, save]);

  const flush = useCallback(async () => {
    const errs = await save(state.spec, false); // final flush before publish needs a fully valid spec
    dispatch({ type: "errors", errors: errs });
    return errs.length === 0 ? idRef.current ?? null : null;
  }, [save, state.spec]);

  const next = async () => {
    setMsg(null);
    if (state.step === 0 && !state.spec.meta && !state.spec.google) { setMsg("Pick at least one platform to continue."); return; }
    const saveErrs = await save(state.spec, true);
    const v = parseDraftSpec(state.spec);
    // Only show problems for the step being left (or earlier), never for steps the user has not reached.
    const errs = [...saveErrs, ...(v.ok ? [] : v.errors.filter((e) => stepOf(e.path) <= state.step))];
    dispatch({ type: "errors", errors: errs });
    const blocking = errs.filter((e) => stepOf(e.path) <= state.step && (e.path !== "" || state.step === 0));
    if (blocking.length) { setMsg("A few things need your attention. They're marked in red below."); toast.error("Please fix the highlighted fields to continue."); return; }
    dispatch({ type: "errors", errors: [] });
    setMaxStep((m) => Math.max(m, state.step + 1));
    dispatch({ type: "step", step: state.step + 1 });
    window.scrollTo({ top: 0 });
  };

  const body = [
    <StepGoal key="g" />,
    <div key="s" className="space-y-10">{state.spec.meta && <StepMeta />}{state.spec.google && <StepGoogle />}</div>,
    <StepCreatives key="c" />, <StepUtm key="u" />, <StepPreviews key="p" />, <StepReview key="r" flush={flush} />,
  ][state.step];

  return (
    <WizardCtx.Provider value={{ state, dispatch, options, setOptions, canPublish }}>
      <div className="space-y-5">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-medium">Step {state.step + 1} of {STEPS.length}: {STEPS[state.step]}</span>
            <span className={cn("inline-flex items-center gap-1", state.saving === "error" ? "text-danger" : "text-muted")} aria-live="polite">
              {state.saving === "saving" ? <Loader2 size={12} className="animate-spin" /> : state.saving === "error" ? null : <Cloud size={12} />}{savedLabel}
            </span>
          </div>
          <Progress value={((state.step + 1) / STEPS.length) * 100} />
          <nav aria-label="Progress" className="-mx-1 overflow-x-auto px-1 pb-1">
            <ol className="flex min-w-max gap-1 text-xs">
              {STEPS.map((s, i) => (
                <li key={s}>
                  <button type="button" disabled={i > maxStep} aria-current={i === state.step ? "step" : undefined}
                    onClick={() => dispatch({ type: "step", step: i })}
                    className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1.5 transition-colors duration-150 disabled:cursor-not-allowed", i === state.step ? "bg-accent text-accentFg" : i < state.step ? "bg-surface2 hover:bg-border" : "text-muted")}>
                    {i < state.step ? <Check size={12} /> : <span>{i + 1}.</span>} {s}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </div>
        <Card className="p-4 sm:p-6">{body}</Card>
        {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
        <div className="flex items-center justify-between gap-3">
          <Button variant="secondary" disabled={state.step === 0} onClick={() => dispatch({ type: "step", step: state.step - 1 })}>Back</Button>
          <span className="hidden text-xs text-muted sm:inline">Your draft is saved automatically</span>
          {state.step < STEPS.length - 1 && <Button onClick={() => void next()}>Continue</Button>}
        </div>
      </div>
    </WizardCtx.Provider>
  );
}
