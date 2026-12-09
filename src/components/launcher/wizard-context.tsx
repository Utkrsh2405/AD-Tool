"use client";
import { createContext, useContext, type Dispatch } from "react";
import type { CampaignDraftSpec } from "@/lib/campaigns/types";
import type { Action, WizardOptions, WizardState } from "./state";

interface Ctx { state: WizardState; dispatch: Dispatch<Action>; options: WizardOptions; setOptions: (o: WizardOptions) => void; canPublish: boolean }
export const WizardCtx = createContext<Ctx | null>(null);
export function useWizard() {
  const c = useContext(WizardCtx);
  if (!c) throw new Error("WizardCtx missing");
  return c;
}
export function usePatch() {
  const { dispatch } = useWizard();
  return (fn: (s: CampaignDraftSpec) => CampaignDraftSpec) => dispatch({ type: "patch", fn });
}
