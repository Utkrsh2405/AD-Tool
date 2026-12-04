import { MembershipRole, Platform } from "@prisma/client";
import { AppShell, PageNotice } from "@/app/components/app-shell";
import {
  archiveProductSetAction,
  createProductSetAction,
  evaluateProductSetAction,
  publishProductSetAction,
} from "@/app/product-sets/actions";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_GOOGLE_ITEM_ID_TEMPLATE,
  DEFAULT_META_ITEM_ID_TEMPLATE,
  PRODUCT_SET_CONDITIONS,
  PRODUCT_SET_GROUPS,
  describeTree,
  productFields,
  productOperators,
  productRuleTreeSchema,
} from "@/lib/product-sets/rules";
import { hasRole } from "@/lib/roles";
import { signResource } from "@/lib/signed-token";
import { firstParam, type SearchParamRecord } from "@/lib/view-params";
import { requireWorkspaceContext } from "@/lib/workspace-context";

function feedUrl(destinationId: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return `${base}/api/product-sets/${destinationId}/feed?token=${signResource("product-set-feed", destinationId)}`;
}

export default async function ProductSetsPage({ searchParams }: { searchParams: Promise<SearchParamRecord> }) {
  const params = await searchParams;
  const context = await requireWorkspaceContext(params);
  const { workspace } = context;
  const canEdit = hasRole(context.membership.role, MembershipRole.OPERATOR);
  const [productSets, productCount] = await Promise.all([
    prisma.productSet.findMany({
      where: { workspaceId: workspace.id, status: { not: "ARCHIVED" } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, description: true, status: true, rules: true, lastEvaluatedAt: true,
        _count: { select: { items: true } },
        destinations: {
          select: {
            id: true, platform: true, externalCatalogId: true, externalSetId: true, customLabelIndex: true,
            customLabelValue: true, lastSyncedAt: true, lastSyncError: true,
          },
        },
      },
    }),
    prisma.shopifyProduct.count({ where: { workspaceId: workspace.id } }),
  ]);

  return (
    <AppShell
      active="product-sets"
      title="Product sets"
      user={context.user}
      memberships={context.memberships}
      workspace={workspace}
      role={context.membership.role}
    >
      <div className="page-heading">
        <div>
          <p className="eyebrow">CATALOG</p>
          <h1>Product sets</h1>
          <p className="muted">Group synced Shopify products with rules and publish them as Meta catalog product sets or Google Merchant Center custom labels. {productCount} products synced.</p>
        </div>
      </div>
      <PageNotice error={firstParam(params.error)} success={firstParam(params.success)} />

      {canEdit ? (
        <section className="surface feature-section">
          <div className="surface-heading"><div><h2>New product set</h2><p>Text matching is case-insensitive. Empty conditions are ignored.</p></div></div>
          <form action={createProductSetAction} className="feature-form">
            <input type="hidden" name="workspaceId" value={workspace.id} />
            <label>Name<input name="name" required minLength={2} maxLength={80} placeholder="Summer best sellers" /></label>
            <label>Description<input name="description" maxLength={500} placeholder="optional" /></label>
            <label>Groups combine with
              <select name="combinator" defaultValue="AND"><option value="AND">AND (all groups)</option><option value="OR">OR (any group)</option></select>
            </label>
            {Array.from({ length: PRODUCT_SET_GROUPS }, (_, groupIndex) => (
              <fieldset key={groupIndex} className="condition-group">
                <legend>Group {groupIndex + 1}{groupIndex > 0 ? " (optional)" : ""}</legend>
                <label>Conditions combine with
                  <select name={`group${groupIndex}Combinator`} defaultValue="AND"><option value="AND">AND</option><option value="OR">OR</option></select>
                </label>
                {Array.from({ length: PRODUCT_SET_CONDITIONS }, (_, conditionIndex) => {
                  const prefix = `g${groupIndex}c${conditionIndex}`;
                  return (
                    <div key={conditionIndex} className="condition-row">
                      <select name={`${prefix}Field`} defaultValue="" aria-label={`Group ${groupIndex + 1} condition ${conditionIndex + 1} field`}>
                        <option value="">—</option>
                        {Object.entries(productFields).map(([value, field]) => <option key={value} value={value}>{field.label}</option>)}
                      </select>
                      <select name={`${prefix}Operator`} defaultValue="contains" aria-label={`Group ${groupIndex + 1} condition ${conditionIndex + 1} operator`}>
                        <optgroup label="Text">{["equals", "not_equals", "contains", "not_contains", "starts_with"].map((op) => <option key={op} value={op}>{productOperators[op as keyof typeof productOperators]}</option>)}</optgroup>
                        <optgroup label="Tags & collections">{["includes", "excludes"].map((op) => <option key={op} value={op}>{op}</option>)}</optgroup>
                        <optgroup label="Number">{["gt", "gte", "lt", "lte", "eq"].map((op) => <option key={op} value={op}>{productOperators[op as keyof typeof productOperators]}</option>)}</optgroup>
                      </select>
                      <input name={`${prefix}Value`} maxLength={200} aria-label={`Group ${groupIndex + 1} condition ${conditionIndex + 1} value`} />
                    </div>
                  );
                })}
              </fieldset>
            ))}
            <fieldset className="condition-group">
              <legend>Meta destination (optional)</legend>
              <label>Catalog ID<input name="metaCatalogId" inputMode="numeric" placeholder="1234567890" /></label>
              <label>Item ID template<input name="metaItemIdTemplate" placeholder={DEFAULT_META_ITEM_ID_TEMPLATE} /></label>
            </fieldset>
            <fieldset className="condition-group">
              <legend>Google Merchant Center destination (optional)</legend>
              <label>Custom label
                <select name="googleLabelIndex" defaultValue=""><option value="">None</option>{[0, 1, 2, 3, 4].map((index) => <option key={index} value={index}>custom_label_{index}</option>)}</select>
              </label>
              <label>Label value<input name="googleLabelValue" maxLength={100} placeholder="defaults to set name" /></label>
              <label>Country<input name="googleCountry" maxLength={2} placeholder="US" /></label>
              <label>Merchant Center ID<input name="merchantCenterId" placeholder="optional" /></label>
              <label>Item ID template<input name="googleItemIdTemplate" placeholder={DEFAULT_GOOGLE_ITEM_ID_TEMPLATE} /></label>
            </fieldset>
            <button className="button button-primary" type="submit">Save product set</button>
          </form>
          <p className="form-hint">Item ID templates support {"{productId}"}, {"{variantId}"}, {"{sku}"} and {"{country}"} and must match the IDs your catalog uses.</p>
        </section>
      ) : null}

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Product sets</h2><p>Published sets refresh after each Shopify product sync.</p></div></div>
        {productSets.length === 0 ? <p className="empty-copy">No product sets yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Set</th><th>Rules</th><th>Products</th><th>Destinations</th><th>Status</th>{canEdit ? <th /> : null}</tr></thead>
            <tbody>
              {productSets.map((set) => {
                const tree = productRuleTreeSchema.safeParse(set.rules);
                return (
                  <tr key={set.id}>
                    <td>{set.name}{set.description ? <small className="cell-note">{set.description}</small> : null}</td>
                    <td>{tree.success ? describeTree(tree.data) : "Invalid rules"}</td>
                    <td>{set._count.items}{set.lastEvaluatedAt ? <small className="cell-note">evaluated {set.lastEvaluatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC</small> : null}</td>
                    <td>
                      {set.destinations.length === 0 ? "—" : set.destinations.map((destination) => (
                        <div key={destination.id} className="destination">
                          <strong>{destination.platform === Platform.META ? "Meta" : "Google"}</strong>{" "}
                          {destination.platform === Platform.META
                            ? `catalog ${destination.externalCatalogId}${destination.externalSetId ? ` → set ${destination.externalSetId}` : ""}`
                            : `custom_label_${destination.customLabelIndex} = ${destination.customLabelValue}`}
                          {destination.platform === Platform.GOOGLE_ADS && canEdit ? (
                            <small className="cell-note">Supplemental feed URL: <code>{feedUrl(destination.id)}</code></small>
                          ) : null}
                          {destination.lastSyncError ? <small className="cell-note error-text">{destination.lastSyncError}</small> : null}
                        </div>
                      ))}
                    </td>
                    <td><span className={`status-pill ${set.status.toLowerCase()}`}>{set.status}</span></td>
                    {canEdit ? (
                      <td className="row-actions">
                        <form action={evaluateProductSetAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="productSetId" value={set.id} /><button className="button" type="submit">Re-evaluate</button></form>
                        <form action={publishProductSetAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="productSetId" value={set.id} /><button className="button button-primary" type="submit" disabled={set.destinations.length === 0}>Publish</button></form>
                        <form action={archiveProductSetAction}><input type="hidden" name="workspaceId" value={workspace.id} /><input type="hidden" name="productSetId" value={set.id} /><button className="button button-danger" type="submit">Archive</button></form>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </AppShell>
  );
}
