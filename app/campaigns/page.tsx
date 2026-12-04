import { MembershipRole, Platform } from "@prisma/client";
import { AppShell, PageNotice } from "@/app/components/app-shell";
import { createCampaignPlanAction, deleteCampaignPlanAction, publishCampaignPlansAction } from "@/app/campaigns/actions";
import { campaignGoals, googleChannelTypes, planConfigurationSchema, taggedUrl, utmSchema } from "@/lib/campaign-plans/plan";
import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/roles";
import { firstParam, type SearchParamRecord } from "@/lib/view-params";
import { requireWorkspaceContext } from "@/lib/workspace-context";

const platformLabel = (platform: Platform) => (platform === Platform.META ? "Meta" : "Google Ads");

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<SearchParamRecord> }) {
  const params = await searchParams;
  const context = await requireWorkspaceContext(params);
  const { workspace } = context;
  const canEdit = hasRole(context.membership.role, MembershipRole.OPERATOR);
  const [accounts, plans] = await Promise.all([
    prisma.adAccount.findMany({
      where: { workspaceId: workspace.id, platform: { in: [Platform.META, Platform.GOOGLE_ADS] }, integration: { status: "CONNECTED" } },
      orderBy: { name: "asc" },
      select: { id: true, platform: true, externalId: true, name: true, currency: true },
    }),
    prisma.campaignPlan.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);
  const accountNames = new Map(accounts.map((account) => [account.id, `${account.name ?? account.externalId} (${account.currency ?? "?"})`]));
  const metaAccounts = accounts.filter((account) => account.platform === Platform.META);
  const googleAccounts = accounts.filter((account) => account.platform === Platform.GOOGLE_ADS);
  const groups = new Map<string, typeof plans>();
  for (const plan of plans) {
    const config = planConfigurationSchema.safeParse(plan.configuration);
    const key = config.success ? config.data.groupId : plan.id;
    groups.set(key, [...(groups.get(key) ?? []), plan]);
  }

  return (
    <AppShell
      active="campaigns"
      title="Campaigns"
      user={context.user}
      memberships={context.memberships}
      workspace={workspace}
      role={context.membership.role}
    >
      <div className="page-heading">
        <div>
          <p className="eyebrow">CROSS-CHANNEL PUBLISHING</p>
          <h1>Campaign plans</h1>
          <p className="muted">Plan one campaign for Meta and Google Ads with consistent naming, budgets, dates, and UTM tagging, then publish it to each platform as a paused campaign.</p>
        </div>
      </div>
      <PageNotice error={firstParam(params.error)} success={firstParam(params.success)} />

      {canEdit ? (
        <section className="surface feature-section">
          <div className="surface-heading"><div><h2>New campaign plan</h2><p>Budgets are daily, in each ad account&apos;s currency.</p></div></div>
          {accounts.length === 0 ? <p className="empty-copy">Connect and sync Meta or Google Ads to choose an ad account.</p> : (
            <form action={createCampaignPlanAction} className="feature-form">
              <input type="hidden" name="workspaceId" value={workspace.id} />
              <label>Campaign name<input name="name" required minLength={2} maxLength={120} placeholder="Spring sale – prospecting" /></label>
              <label>Goal
                <select name="goal" defaultValue="SALES">{Object.entries(campaignGoals).map(([value, goal]) => <option key={value} value={value}>{goal.label}</option>)}</select>
              </label>
              <label>Landing page<input name="landingPageUrl" type="url" required placeholder="https://shop.example.com/collections/spring" /></label>
              <label>Start date<input name="startDate" type="date" /></label>
              <label>End date<input name="endDate" type="date" /></label>
              <label>UTM campaign<input name="utmCampaign" maxLength={100} placeholder="defaults to campaign name" /></label>
              <label>UTM content<input name="utmContent" maxLength={100} placeholder="optional" /></label>
              <fieldset className="condition-group">
                <legend>Meta</legend>
                <label>Ad account
                  <select name="metaAccountId" defaultValue=""><option value="">Skip Meta</option>{metaAccounts.map((account) => <option key={account.id} value={account.id}>{accountNames.get(account.id)}</option>)}</select>
                </label>
                <label>Daily budget<input name="metaDailyBudget" type="number" min="1" step="0.01" /></label>
                <label>UTM source<input name="metaUtmSource" placeholder="facebook" /></label>
                <label>UTM medium<input name="metaUtmMedium" placeholder="paid_social" /></label>
              </fieldset>
              <fieldset className="condition-group">
                <legend>Google Ads</legend>
                <label>Ad account
                  <select name="googleAccountId" defaultValue=""><option value="">Skip Google Ads</option>{googleAccounts.map((account) => <option key={account.id} value={account.id}>{accountNames.get(account.id)}</option>)}</select>
                </label>
                <label>Channel
                  <select name="googleChannelType" defaultValue="SEARCH">{Object.entries(googleChannelTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                </label>
                <label>Daily budget<input name="googleDailyBudget" type="number" min="1" step="0.01" /></label>
                <label>UTM source<input name="googleUtmSource" placeholder="google" /></label>
                <label>UTM medium<input name="googleUtmMedium" placeholder="cpc" /></label>
              </fieldset>
              <button className="button button-primary" type="submit">Save draft</button>
            </form>
          )}
          <p className="form-hint">Publishing creates the campaign only (paused). Google campaigns get the UTM string as their final URL suffix; use the tagged URL for Meta ads.</p>
        </section>
      ) : null}

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Plans</h2><p>Last 50 channel plans, grouped by campaign</p></div></div>
        {groups.size === 0 ? <p className="empty-copy">No campaign plans yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Campaign</th><th>Channel</th><th>Budget</th><th>Tagged URL</th><th>Status</th>{canEdit ? <th /> : null}</tr></thead>
            <tbody>
              {[...groups.values()].flatMap((group) => {
                const publishable = group.filter((plan) => (plan.status === "DRAFT" || plan.status === "FAILED") && !plan.externalCampaignId);
                return group.map((plan, index) => {
                  const config = planConfigurationSchema.safeParse(plan.configuration);
                  const utm = utmSchema.safeParse(plan.utmParameters);
                  return (
                    <tr key={plan.id}>
                      <td>{index === 0 ? plan.name : ""}</td>
                      <td>{platformLabel(plan.platform)} · {plan.campaignType}{config.success ? <small className="cell-note">{accountNames.get(config.data.adAccountId) ?? "Account disconnected"}</small> : null}</td>
                      <td>{config.success ? `${config.data.dailyBudget.toFixed(2)}/day` : "—"}{config.success && (config.data.startDate || config.data.endDate) ? <small className="cell-note">{config.data.startDate ?? "now"} → {config.data.endDate ?? "ongoing"}</small> : null}</td>
                      <td>{config.success && utm.success ? <code className="wrap-code">{taggedUrl(config.data.landingPageUrl, utm.data)}</code> : "—"}</td>
                      <td>
                        <span className={`status-pill ${plan.status.toLowerCase()}`}>{plan.status}</span>
                        {plan.externalCampaignId ? <small className="cell-note">ID {plan.externalCampaignId} (paused)</small> : null}
                        {plan.lastError ? <small className="cell-note error-text">{plan.lastError}</small> : null}
                      </td>
                      {canEdit ? (
                        <td className="row-actions">
                          {publishable.includes(plan) ? (
                            <>
                              <form action={publishCampaignPlansAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="planId" value={plan.id} /><button className="button button-primary" type="submit">Publish</button></form>
                              <form action={deleteCampaignPlanAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="planId" value={plan.id} /><button className="button button-danger" type="submit">Delete</button></form>
                            </>
                          ) : null}
                          {index === 0 && publishable.length > 1 ? (
                            <form action={publishCampaignPlansAction}><input type="hidden" name="workspaceId" value={workspace.id} />{publishable.map((item) => <input key={item.id} type="hidden" name="planId" value={item.id} />)}<button className="button" type="submit">Publish all channels</button></form>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        )}
      </section>
    </AppShell>
  );
}
