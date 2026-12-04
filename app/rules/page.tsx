import { CampaignCategory, MembershipRole, RuleAction } from "@prisma/client";
import { AppShell, PageNotice } from "@/app/components/app-shell";
import { createRuleAction, deleteRuleAction, runRuleNowAction, toggleRuleAction } from "@/app/rules/actions";
import { describeRule, ruleDefinitionSchema, ruleMetrics, ruleOperators } from "@/lib/automation/rules";
import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/roles";
import { firstParam, type SearchParamRecord } from "@/lib/view-params";
import { requireWorkspaceContext } from "@/lib/workspace-context";

const actionLabels: Record<RuleAction, string> = {
  PAUSE: "Pause campaign",
  ACTIVATE: "Activate campaign",
  INCREASE_BUDGET: "Increase daily budget",
  DECREASE_BUDGET: "Decrease daily budget",
  SEND_ALERT: "Record alert only",
};

export default async function RulesPage({ searchParams }: { searchParams: Promise<SearchParamRecord> }) {
  const params = await searchParams;
  const context = await requireWorkspaceContext(params);
  const { workspace } = context;
  const canEdit = hasRole(context.membership.role, MembershipRole.OPERATOR);
  const [rules, executions] = await Promise.all([
    prisma.automationRule.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, enabled: true, action: true, definition: true },
    }),
    prisma.ruleExecution.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { evaluatedAt: "desc" },
      take: 30,
      select: {
        id: true, status: true, evaluatedAt: true, resultMessage: true,
        automationRule: { select: { name: true } },
      },
    }),
  ]);

  return (
    <AppShell
      active="rules"
      title="Automated rules"
      user={context.user}
      memberships={context.memberships}
      workspace={workspace}
      role={context.membership.role}
    >
      <div className="page-heading">
        <div>
          <p className="eyebrow">AUTOMATION</p>
          <h1>Automated rules</h1>
          <p className="muted">Pause, activate, or rebudget Meta and Google Ads campaigns when synced performance crosses a threshold. Enabled rules run hourly on completed UTC days.</p>
        </div>
      </div>
      <PageNotice error={firstParam(params.error)} success={firstParam(params.success)} />

      {canEdit ? (
        <section className="surface feature-section">
          <div className="surface-heading"><div><h2>New rule</h2><p>All conditions must be true. New rules default to dry run so you can review matches before actions run.</p></div></div>
          <form action={createRuleAction} className="feature-form">
            <input type="hidden" name="workspaceId" value={workspace.id} />
            <label>Name<input name="name" required minLength={2} maxLength={80} placeholder="Pause low-ROAS prospecting" /></label>
            <label>Action
              <select name="action" defaultValue={RuleAction.PAUSE}>
                {Object.entries(actionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Platform
              <select name="platform" defaultValue="ALL">
                <option value="ALL">Meta + Google Ads</option><option value="META">Meta</option><option value="GOOGLE_ADS">Google Ads</option>
              </select>
            </label>
            <label>Category
              <select name="category" defaultValue="ALL">
                <option value="ALL">All categories</option>
                {Object.values(CampaignCategory).map((category) => <option key={category} value={category}>{category.toLowerCase()}</option>)}
              </select>
            </label>
            <label>Name contains<input name="nameContains" maxLength={120} placeholder="optional" /></label>
            {[0, 1, 2].map((index) => (
              <fieldset key={index} className="condition-row">
                <legend>Condition {index + 1}{index > 0 ? " (optional)" : ""}</legend>
                <select name={`metric${index}`} defaultValue={index === 0 ? "roas" : ""} aria-label={`Condition ${index + 1} metric`}>
                  {index > 0 ? <option value="">—</option> : null}
                  {Object.entries(ruleMetrics).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <select name={`operator${index}`} defaultValue="lt" aria-label={`Condition ${index + 1} operator`}>
                  {Object.entries(ruleOperators).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <input name={`value${index}`} type="number" min="0" step="any" required={index === 0} aria-label={`Condition ${index + 1} value`} />
              </fieldset>
            ))}
            <label>Lookback days<input name="lookbackDays" type="number" min="1" max="90" defaultValue="7" required /></label>
            <label>Consecutive days<input name="consecutiveDays" type="number" min="1" max="30" defaultValue="1" /></label>
            <label>Budget change %<input name="budgetChangePercent" type="number" min="1" max="100" step="any" placeholder="budget actions" /></label>
            <label>Budget cap / floor<input name="budgetLimit" type="number" min="0" step="any" placeholder="optional" /></label>
            <label>Cooldown hours<input name="cooldownHours" type="number" min="1" max="720" defaultValue="24" /></label>
            <label className="toggle-filter"><input type="checkbox" name="dryRun" defaultChecked /> Dry run</label>
            <label className="toggle-filter"><input type="checkbox" name="enabled" /> Enabled</label>
            <button className="button button-primary" type="submit">Save rule</button>
          </form>
          <p className="form-hint">Budget cap applies to increases, floor to decreases (account currency). Meta campaigns must use campaign budget optimization for budget actions.</p>
        </section>
      ) : null}

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Rules</h2><p>{rules.length} rule{rules.length === 1 ? "" : "s"}</p></div></div>
        {rules.length === 0 ? <p className="empty-copy">No rules yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Rule</th><th>When</th><th>Then</th><th>Status</th>{canEdit ? <th /> : null}</tr></thead>
            <tbody>
              {rules.map((rule) => {
                const definition = ruleDefinitionSchema.safeParse(rule.definition);
                return (
                  <tr key={rule.id}>
                    <td>{rule.name}</td>
                    <td>{definition.success ? describeRule(definition.data) : "Invalid definition"}</td>
                    <td>{actionLabels[rule.action]}{definition.success && definition.data.budgetChangePercent ? ` by ${definition.data.budgetChangePercent}%` : ""}</td>
                    <td>
                      <span className={`status-pill ${rule.enabled ? "completed" : "pending"}`}>{rule.enabled ? "Enabled" : "Disabled"}</span>
                      {definition.success && definition.data.dryRun ? <span className="status-pill pending">Dry run</span> : null}
                    </td>
                    {canEdit ? (
                      <td className="row-actions">
                        <form action={runRuleNowAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="ruleId" value={rule.id} /><button className="button" type="submit">Run now</button></form>
                        <form action={toggleRuleAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="ruleId" value={rule.id} /><button className="button" type="submit">{rule.enabled ? "Disable" : "Enable"}</button></form>
                        <form action={deleteRuleAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="ruleId" value={rule.id} /><button className="button button-danger" type="submit">Delete</button></form>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Execution log</h2><p>Last 30 matches, actions, and failures</p></div></div>
        {executions.length === 0 ? <p className="empty-copy">No rule executions yet.</p> : (
          <table className="data-table">
            <thead><tr><th>When</th><th>Rule</th><th>Status</th><th>Result</th></tr></thead>
            <tbody>
              {executions.map((execution) => (
                <tr key={execution.id}>
                  <td>{execution.evaluatedAt.toISOString().replace("T", " ").slice(0, 16)} UTC</td>
                  <td>{execution.automationRule.name}</td>
                  <td><span className={`status-pill ${execution.status.toLowerCase()}`}>{execution.status}</span></td>
                  <td>{execution.resultMessage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </AppShell>
  );
}
