import { Platform } from "@prisma/client";
import { auth, signIn } from "@/lib/auth";
import { getDashboardData } from "@/lib/analytics/dashboard";
import { FormulaError, evaluateFormula } from "@/lib/metrics/formula";
import {
  createMetricAction,
  createWorkspaceAction,
  saveMonthlyBudgetAction,
  setCampaignCategoryAction,
} from "@/app/actions";
import { AppShell } from "@/app/components/app-shell";
import { DashboardLayoutEditor } from "@/app/components/dashboard-layout-editor";
import { normalizeLayout, type WidgetId } from "@/lib/dashboard-layout";
import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/roles";
import {
  firstParam,
  isoDate,
  paramGetter,
  resolveDashboardFilters,
  resolveDateRange,
  spendCategories as categories,
  startOfUtcDay,
  type SearchParamRecord,
} from "@/lib/view-params";
import { getWorkspaceMemberships } from "@/lib/workspace-context";

type SearchParams = Promise<SearchParamRecord>;

const platformLabels: Record<Platform, string> = {
  SHOPIFY: "Shopify",
  META: "Meta",
  GOOGLE_ADS: "Google Ads",
};

function money(value: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function percentage(value: number | null) {
  return value === null ? "—" : `${value.toFixed(2)}%`;
}

function changeLabel(value: number | null) {
  if (value === null) return "No prior-period baseline";
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}% vs previous period`;
}

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const session = await auth();
  if (!session?.user) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="brand-mark">A</div>
          <p className="eyebrow">AD TOOL · COMMERCE INTELLIGENCE</p>
          <h1>Performance, in one place.</h1>
          <p className="muted">
            Connect your commerce and ad accounts to see the metrics that move your business.
          </p>
          <form action={async () => {
            "use server";
            await signIn("google");
          }}>
            <button className="button button-dark" type="submit">Continue with Google</button>
          </form>
          <p className="auth-footnote">Private workspace · Role-based access · Encrypted integrations</p>
        </section>
      </main>
    );
  }

  const userId = session.user.id;
  if (!userId) throw new Error("Authenticated user is missing an ID.");
  const memberships = await getWorkspaceMemberships(userId);
  if (memberships.length === 0) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="brand-mark">A</div>
          <p className="eyebrow">YOUR COMMAND CENTER</p>
          <h1>Create a workspace</h1>
          <p className="muted">Start by creating a private workspace for your store and marketing data.</p>
          {firstParam(params.workspaceError) && (
            <p className="form-error">{firstParam(params.workspaceError)}</p>
          )}
          <form action={createWorkspaceAction} className="stack-form">
            <label htmlFor="workspace-name">Workspace name</label>
            <input id="workspace-name" name="name" placeholder="My D2C brand" required minLength={2} maxLength={80} />
            <button className="button button-dark" type="submit">Create workspace</button>
          </form>
        </section>
      </main>
    );
  }

  const selectedId = firstParam(params.workspace);
  const membership = memberships.find((item) => item.workspace.id === selectedId) ?? memberships[0];
  const workspace = membership.workspace;
  const today = startOfUtcDay(new Date());
  const getParam = paramGetter(params);
  const { rangeStart, rangeEnd, periodDays, currentRange, previousRange } = resolveDateRange(getParam, today);
  const currentMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const filters = resolveDashboardFilters(getParam);
  const spendCategory = filters.spendCategory;
  const [data, integrations, dashboard] = await Promise.all([
    getDashboardData(workspace.id, workspace.currency, currentRange, previousRange, filters),
    prisma.integration.findMany({
      where: { workspaceId: workspace.id },
      select: { platform: true, status: true, lastSyncedAt: true },
    }),
    prisma.dashboard.findFirst({
      where: { workspaceId: workspace.id, isDefault: true },
      select: { layout: true },
    }),
  ]);
  const metricValues = {
    grossSales: data.grossSales,
    netSales: data.netSales,
    discounts: data.discounts,
    refunds: data.refunds,
    orders: data.orders,
    adSpend: data.adSpend,
    performanceSpend: data.performanceSpend,
    conversions: data.conversions,
    clicks: data.clicks,
    impressions: data.impressions,
  };
  const connectedPlatforms = new Set(
    integrations.filter((integration) => integration.status === "CONNECTED").map((item) => item.platform),
  );
  const lastSyncedAt = integrations.reduce<Date | null>(
    (latest, integration) =>
      integration.lastSyncedAt && (!latest || integration.lastSyncedAt > latest)
        ? integration.lastSyncedAt
        : latest,
    null,
  );
  const formatMetric = (formula: string, format: string | null) => {
    try {
      const value = evaluateFormula(formula, metricValues);
      return format === "currency" ? money(value, workspace.currency) : value.toLocaleString("en-US", {
        maximumFractionDigits: 2,
      });
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error;
      return "Unavailable";
    }
  };

  const widgets: Record<WidgetId, React.ReactNode> = {
    kpis: (
<>
          <div className="section-heading">
            <div><h2>At a glance</h2><p>{isoDate(rangeStart)} – {isoDate(rangeEnd)}</p></div>
            <span className="currency-badge">{workspace.currency}</span>
          </div>
          <div className="kpi-grid">
            <article className="kpi-card">
              <div className="kpi-label">Net sales <span className="kpi-icon purple">↗</span></div>
              <strong>{money(data.netSales, workspace.currency)}</strong>
              <small className={data.salesChange !== null && data.salesChange >= 0 ? "positive" : "muted"}>{changeLabel(data.salesChange)}</small>
              <div className="mini-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="kpi-card">
              <div className="kpi-label">Ad spend <span className="kpi-icon blue">◎</span></div>
              <strong>{money(data.adSpend, workspace.currency)}</strong>
              <small className={data.spendChange !== null && data.spendChange <= 0 ? "positive" : "muted"}>{changeLabel(data.spendChange)}</small>
              <div className="mini-bars blue-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="kpi-card">
              <div className="kpi-label">Blended ROAS <span className="kpi-icon green">✳</span></div>
              <strong>{data.roas === null ? "—" : `${data.roas.toFixed(2)}x`}</strong>
              <small>Net sales ÷ ad spend</small>
              <div className="kpi-divider"><span>Performance ROAS</span><b>{data.performanceRoas === null ? "—" : `${data.performanceRoas.toFixed(2)}x`}</b></div>
            </article>
            <article className="kpi-card">
              <div className="kpi-label">Orders <span className="kpi-icon orange">▤</span></div>
              <strong>{data.orders.toLocaleString("en-US")}</strong>
              <small>{data.newCustomers} new · {data.returningCustomers} returning</small>
              <div className="kpi-divider"><span>Average order value</span><b>{data.aov === null ? "—" : money(data.aov, workspace.currency)}</b></div>
            </article>
          </div>
</>
    ),
    budget: (
          <section className="surface budget-pacing">
            <div className="surface-heading">
              <div><h2>Monthly performance budget</h2><p>{currentMonth.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })} · Classified performance spend</p></div>
            </div>
            {data.monthlyPerformanceBudget === null ? (
              hasRole(membership.role, "ANALYST") ? (
                <form action={saveMonthlyBudgetAction} className="budget-form">
                  <input type="hidden" name="workspaceId" value={workspace.id} />
                  <label>Monthly target <span>{workspace.currency}</span><input type="number" name="amount" min="0.01" step="0.01" required placeholder="Set a monthly target" /></label>
                  <input type="hidden" name="month" value={isoDate(currentMonth).slice(0, 7)} />
                  <button className="button button-light" type="submit">Save target</button>
                </form>
              ) : <p className="empty-copy">An analyst or admin can add a monthly target.</p>
            ) : (
              <div className="budget-progress">
                <div className="budget-amounts">
                  <strong>{money(data.monthlyPerformanceSpend, workspace.currency)} <small>spent</small></strong>
                  <span>{money(data.monthlyPerformanceBudget, workspace.currency)} target</span>
                </div>
                <div className="progress-track"><i style={{ width: `${Math.min((data.monthlyPerformanceSpend / data.monthlyPerformanceBudget) * 100, 100)}%` }} /></div>
                <p>{((data.monthlyPerformanceSpend / data.monthlyPerformanceBudget) * 100).toFixed(1)}% of monthly performance budget used</p>
              </div>
            )}
          </section>
    ),
    trend: (
            <section className="surface chart-card">
              <div className="surface-heading">
                <div><h2>Revenue &amp; spend</h2><p>Daily trend · {periodDays} days</p></div>
                <div className="chart-legend"><span><i className="legend-sales" /> Net sales</span><span><i className="legend-spend" /> Ad spend</span></div>
              </div>
              <div className="chart-placeholder">
                <div className="chart-grid-lines"><i /><i /><i /><i /></div>
                <div className="chart-bars">
                  {(() => {
                    const maxValue = Math.max(...data.dailyTrend.flatMap((point) => [point.sales, point.spend]), 1);
                    return data.dailyTrend.map((point) => (
                    <div className="chart-day" key={point.date} title={`${point.date}: ${money(point.sales, workspace.currency)} sales, ${money(point.spend, workspace.currency)} spend`}>
                      <div className="bar-stack">
                        <i style={{ height: `${(point.sales / maxValue) * 100}%` }} />
                        <i style={{ height: `${(point.spend / maxValue) * 100}%` }} />
                      </div>
                    </div>
                    ));
                  })()}
                </div>
                <div className="chart-axis"><span>{isoDate(rangeStart)}</span><span>{isoDate(rangeEnd)}</span></div>
              </div>
              <p className="chart-note">Values are scaled to the highest daily amount in the selected range.</p>
            </section>
    ),
    channels: (
            <section className="surface channel-card" id="channels">
              <div className="surface-heading"><div><h2>Channel performance</h2><p>Spend by advertising platform</p></div><a href="#integrations">Manage <span>↗</span></a></div>
              <div className="channel-list">
                {(["META", "GOOGLE_ADS"] as Platform[]).map((platform) => {
                  const spend = data.platformSpend.find((item) => item.platform === platform)?.spend ?? 0;
                  const connected = connectedPlatforms.has(platform);
                  return (
                    <div className="channel-row" key={platform}>
                      <span className={`channel-logo ${platform.toLowerCase()}`}>{platform === "META" ? "∞" : "G"}</span>
                      <div className="channel-info"><strong>{platformLabels[platform]}</strong><small>{connected ? "Connected" : "Not connected"}</small></div>
                      <div className="channel-total"><strong>{money(spend, workspace.currency)}</strong><small>ad spend</small></div>
                      <span className={`connection-dot ${connected ? "connected" : ""}`} />
                    </div>
                  );
                })}
                <div className="channel-row">
                  <span className="channel-logo shopify">S</span>
                  <div className="channel-info"><strong>Shopify</strong><small>{connectedPlatforms.has("SHOPIFY") ? "Connected" : "Not connected"}</small></div>
                  <div className="channel-total"><strong>{money(data.netSales, workspace.currency)}</strong><small>net sales</small></div>
                  <span className={`connection-dot ${connectedPlatforms.has("SHOPIFY") ? "connected" : ""}`} />
                </div>
              </div>
              <div className="channel-summary"><span>Total tracked ad spend</span><strong>{money(data.adSpend, workspace.currency)}</strong></div>
            </section>
    ),
    efficiency: (
            <section className="surface efficiency-card">
              <div className="surface-heading"><div><h2>Efficiency metrics</h2><p>Across selected platforms</p></div><span className="subtle-icon">⌁</span></div>
              <div className="efficiency-grid">
                <div><span>Click-through rate</span><strong>{percentage(data.ctr)}</strong></div>
                <div><span>Cost per click</span><strong>{data.cpc === null ? "—" : money(data.cpc, workspace.currency)}</strong></div>
                <div><span>Cost per 1K impressions</span><strong>{data.cpm === null ? "—" : money(data.cpm, workspace.currency)}</strong></div>
                <div><span>Cost per conversion</span><strong>{data.cpa === null ? "—" : money(data.cpa, workspace.currency)}</strong></div>
              </div>
              <div className="category-breakdown">
                {data.categorySpend.map((item) => (
                  <span key={item.category}><i className={`category-dot ${item.category.toLowerCase()}`} />{item.category.replace("_", " ")}<b>{money(item.spend, workspace.currency)}</b></span>
                ))}
                {data.categorySpend.length === 0 && <p>No campaign spend yet. Connect an ad account and sync insights.</p>}
              </div>
            </section>
    ),
    "custom-metrics": (
            <section className="surface metrics-card" id="custom-metrics">
              <div className="surface-heading"><div><h2>Custom metrics</h2><p>Your pinned formulas</p></div><span className="formula-mark">ƒx</span></div>
              {data.metrics.filter((metric) => metric.isPinned).map((metric) => (
                <div className="custom-metric-row" key={metric.id}>
                  <span><strong>{metric.name}</strong><small>{metric.formula}</small></span>
                  <b>{formatMetric(metric.formula, metric.format)}</b>
                </div>
              ))}
              {data.metrics.filter((metric) => metric.isPinned).length === 0 && (
                <p className="empty-copy">Pin a formula over your synced metrics to track a custom KPI here.</p>
              )}
              {hasRole(membership.role, "ANALYST") && (
                <form action={createMetricAction} className="metric-form">
                  <input type="hidden" name="workspaceId" value={workspace.id} />
                  <label>
                    <span>Metric name</span>
                    <input name="name" placeholder="True MER" required minLength={2} maxLength={60} />
                  </label>
                  <label>
                    <span>Formula</span>
                    <input name="formula" placeholder="netSales / performanceSpend" required maxLength={300} />
                  </label>
                  <label>
                    <span>Display as</span>
                    <select name="format" defaultValue="number"><option value="number">Number</option><option value="currency">Currency</option></select>
                  </label>
                  <p>Fields: netSales, grossSales, adSpend, performanceSpend, orders, clicks, impressions, conversions, discounts, refunds. Use + - * / and parentheses.</p>
                  <button className="button button-light" type="submit">Save &amp; pin metric</button>
                </form>
              )}
            </section>
    ),
    classifications: (
          <section className="surface campaign-classifications">
            <div className="surface-heading">
              <div><h2>Campaign spend categories</h2><p>Classify campaigns for performance, branding, and retention views</p></div>
            </div>
            {!hasRole(membership.role, "OPERATOR") && (
              <p className="empty-copy">An operator or admin can edit campaign categories.</p>
            )}
            {data.campaigns.length === 0 ? (
              <p className="empty-copy">Campaigns will appear here after syncing an advertising account.</p>
            ) : (
              <div className="classification-list">
                {data.campaigns.slice(0, 8).map((campaign) => (
                  <form action={setCampaignCategoryAction} className="classification-row" key={campaign.id}>
                    <input type="hidden" name="workspaceId" value={workspace.id} />
                    <input type="hidden" name="campaignId" value={campaign.id} />
                    <span className={`channel-logo ${campaign.platform.toLowerCase()}`}>{campaign.platform === "META" ? "∞" : campaign.platform === "SHOPIFY" ? "S" : "G"}</span>
                    <span className="classification-name"><strong>{campaign.name}</strong><small>{platformLabels[campaign.platform]}</small></span>
                    {hasRole(membership.role, "OPERATOR") ? (
                      <>
                        <select name="category" aria-label={`Category for ${campaign.name}`} defaultValue={campaign.category}>
                          {categories.filter((category) => category !== "ALL").map((category) => <option key={category} value={category}>{category.replace("_", " ")}</option>)}
                        </select>
                        <button className="button button-light" type="submit">Save</button>
                      </>
                    ) : <span className="read-category">{campaign.category.replace("_", " ")}</span>}
                  </form>
                ))}
              </div>
            )}
          </section>
    ),
    integrations: (
          <section className="surface integrations-panel" id="integrations">
            <div className="surface-heading"><div><h2>Connected platforms</h2><p>Sync status for this workspace</p></div></div>
            <div className="integration-cards">
              {(["SHOPIFY", "META", "GOOGLE_ADS"] as Platform[]).map((platform) => {
                const connected = connectedPlatforms.has(platform);
                return (
                  <div className="integration-card" key={platform}>
                    <span className={`channel-logo ${platform.toLowerCase()}`}>{platform === "SHOPIFY" ? "S" : platform === "META" ? "∞" : "G"}</span>
                    <span><strong>{platformLabels[platform]}</strong><small>{connected ? "Connected · Sync ready" : "Connect to import data"}</small></span>
                    <span className={`integration-status ${connected ? "connected" : ""}`}>{connected ? "Connected" : "Not connected"}</span>
                  </div>
                );
              })}
            </div>
          </section>
    ),
  };

  return (
    <AppShell
      active="overview"
      title="Overview"
      user={session.user}
      memberships={memberships}
      workspace={workspace}
      role={membership.role}
      topbarRight={(
        <>
          <span className="live-indicator"><i /> Live data</span>
          <span className="topbar-date">
            {lastSyncedAt ? `Last sync ${lastSyncedAt.toLocaleString()}` : "No syncs yet"}
          </span>
        </>
      )}
    >
          <div className="page-heading">
            <div>
              <p className="eyebrow">PERFORMANCE OVERVIEW</p>
              <h1>Good morning{session.user.name ? `, ${session.user.name.split(" ")[0]}` : ""} <span>✦</span></h1>
              <p className="muted">Your commerce and marketing performance, together.</p>
            </div>
            <div className="heading-actions">
              <form method="get" className="range-form">
                <input type="hidden" name="workspace" value={workspace.id} />
                <label className="sr-only" htmlFor="start-date">Start date</label>
                <input id="start-date" type="date" name="start" defaultValue={isoDate(rangeStart)} />
                <span>to</span>
                <label className="sr-only" htmlFor="end-date">End date</label>
                <input id="end-date" type="date" name="end" defaultValue={isoDate(rangeEnd)} />
                <button className="button button-light" type="submit">Apply</button>
              </form>
            </div>
          </div>

          {(firstParam(params.metricError) || firstParam(params.metricSaved)) && (
            <div className={firstParam(params.metricError) ? "notice notice-error" : "notice notice-success"}>
              {firstParam(params.metricError) ?? "Custom metric saved."}
            </div>
          )}
          {(data.mismatchedCurrencyOrderCount > 0 || data.mismatchedCurrencyInsightCount > 0) && (
            <div className="notice notice-warning">
              Some records are excluded because their currency differs from this workspace ({workspace.currency}):{" "}
              {data.mismatchedCurrencyOrderCount} orders and {data.mismatchedCurrencyInsightCount} ad insights.
            </div>
          )}

          <form method="get" className="filters-panel">
            <input type="hidden" name="workspace" value={workspace.id} />
            <input type="hidden" name="start" value={isoDate(rangeStart)} />
            <input type="hidden" name="end" value={isoDate(rangeEnd)} />
            <div className="filters-title"><span>View filters</span><span className="filter-count">Adjust reported data</span></div>
            <div className="filter-controls">
              <label className="toggle-filter"><input type="checkbox" name="includeTest" defaultChecked={filters.includeTest} /> Include test orders</label>
              <label className="toggle-filter"><input type="checkbox" name="includeCancelled" defaultChecked={filters.includeCancelled} /> Include cancelled</label>
              <label className="text-filter">Exclude note containing<input name="excludeNote" placeholder="e.g. influencer" defaultValue={filters.noteContains} /></label>
              <label className="text-filter">Exclude sales channel
                <select name="excludeChannel" defaultValue={filters.excludeChannel}>
                  <option value="">None</option>
                  {data.availableChannels.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
                </select>
              </label>
              <label className="text-filter">Spend category
                <select name="spendCategory" defaultValue={spendCategory}>
                  {categories.map((category) => <option key={category} value={category}>{category === "ALL" ? "All spend" : category.replace("_", " ")}</option>)}
                </select>
              </label>
              <button className="button button-light" type="submit">Update view</button>
            </div>
          </form>

          <DashboardLayoutEditor
            workspaceId={workspace.id}
            initialLayout={normalizeLayout(dashboard?.layout)}
            widgets={widgets}
            canEdit={hasRole(membership.role, "ANALYST")}
          />
          <footer className="page-footer"><span>AD Tool · Built for better decisions</span><span>Data in {workspace.currency} · Values use completed platform syncs</span></footer>
    </AppShell>
  );
}
