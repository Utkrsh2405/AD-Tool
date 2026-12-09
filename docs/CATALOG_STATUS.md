# Catalog Manager: product status

Source: `src/lib/catalog-manager/products/status.ts` (`deriveStatus`), listing in `src/server/catalog-manager/products/query.ts`.

## Which products are listed
Products that are ACTIVE on Shopify, for the current organisation. Draft and archived products never reach ads.

## Status definitions (mutually exclusive)
A product gets exactly one status, so tab counts always add up to **All** and each count equals the number of rows in that tab.

Inputs per product:
- Stop-loss: member of the system product set "Stoploss excluded". Its scope is the platforms of that set's `ProductSetSync` catalogs (none = every platform).
- Manual exclusion: `ProductOverride` field `EXCLUDE`, value `{ platforms: [] }` (all platforms) or `{ platforms: ["META"] }` etc.
- Catalog items: `CatalogItemMap.platformStatus` per connected catalog.

Excluded platforms = union of stop-loss scope and manual exclusion scope. "All platforms" = platforms the org has a catalog for (Meta and Google when none is connected).

| Status | Rule |
|---|---|
| Excluded | Excluded from every platform. |
| Partially excluded | Excluded from some, but not all, platforms. |
| Disapproved | Not excluded anywhere, and at least one catalog item has `platformStatus` starting with REJECT, DISAPPROV, DECLIN or ERROR. |
| Active | Everything else. |

Precedence: Excluded, then Partially excluded, then Disapproved, then Active. A product that is both partially excluded and disapproved shows as Partially excluded (the rejection reasons are still visible in the platform column).

Variant-level exclusion is not modelled (a product is the unit), so "some variants" is not used.

## Availability
Store value: in stock when `Product.totalInventory > 0`. A `AVAILABILITY` override replaces it.

## Overrides
`ProductOverride` rows are applied at push/feed time via `applyOverrides()` in `src/lib/catalog-manager/overrides/apply.ts` (and `isExcludedOn()` for EXCLUDE). Load them with `loadOverrides(orgId, productIds)` from `src/server/catalog-manager/overrides/store.ts`. They are never written to Shopify. Image crop/resize settings live in `OrgSettings.config.catalog.image` (`{ width, height, mode: "fill" | "zoom" }`).
