"use client";
import { useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { BudgetTab, type BudgetRuleView } from "./budget-tab";
import { CurrencyTab, ReportsTab, WhatsappTab, type WhatsappState } from "./settings-tabs";

export interface CampaignAutomationProps {
  rules: BudgetRuleView[];
  canEdit: boolean;
  isAdmin: boolean;
  hardCap: number;
  report: { enabled: boolean; recipients: string[]; emailConfigured: boolean };
  whatsapp: WhatsappState;
  groups: string[];
  currency: string;
}

export function CampaignAutomation(p: CampaignAutomationProps) {
  const [tab, setTab] = useState("budget");
  return (
    <div className="space-y-5">
      <Tabs label="Automation sections" value={tab} onChange={setTab} items={[
        { id: "budget", label: "Budget Optimization" },
        { id: "reports", label: "Automated Reports" },
        { id: "whatsapp", label: "WhatsApp Communication" },
        { id: "currency", label: "Report Currency" },
      ]} />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "budget" && <BudgetTab rules={p.rules} canEdit={p.canEdit} isAdmin={p.isAdmin} hardCap={p.hardCap} />}
        {tab === "reports" && <ReportsTab {...p.report} canEdit={p.canEdit} />}
        {tab === "whatsapp" && <WhatsappTab initial={p.whatsapp} groups={p.groups} canEdit={p.canEdit} />}
        {tab === "currency" && <CurrencyTab currency={p.currency} canEdit={p.isAdmin} />}
      </div>
    </div>
  );
}
