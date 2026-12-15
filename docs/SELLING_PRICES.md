# Selling prices from supplier costs

Suppliers type their prices into their private supplier page. Once staff approve a price, the system works out the
selling price by itself. You only set your markups. Nothing is hard-coded per item any more.

## How each selling price is found (first match wins)

| Order | Source | Rule |
|---|---|---|
| 1 | Fixed by owner | A price you typed in the "Fixed price" column. The formula never replaces it. Seeded with the confirmed 15kWh battery GHS24,000 and 12kW inverter GHS15,000. Flagged if it falls below cost × (1 + minimum markup). |
| 2 | Supplier cost + markup | Current approved supplier cost × (1 + markup), rounded **up** to the whole cedi. Markup = your markup for that item if set, else the standard markup (25%), never below the minimum (15%). |
| 3 | Current price list | Items with no approved supplier cost keep today's price from the pricing workbook (Catalog tab). |
| 4 | No price | Customers see "price on quotation". |

"Current approved cost" ignores superseded, expired, suspended-supplier and unmapped prices. With several suppliers
for one item, you choose: most recently approved (default), lowest, or highest cost.

## Where it shows

- **Staff console > Packages & pricing > Selling prices** (owner edits, supervisor reads): standard and minimum markup,
  per-item markup, fixed prices, cost basis, and the switch "Show package prices on the Solar Mall". Table: SKU,
  supplier, cost, markup, selling price, source, last confirmed, alerts. CSV downloads of selling prices and of
  package prices (`approved_package_prices_<date>.csv`) contain selling prices only.
- **Pricing workbook**: two tabs, `Selling_Prices` and `Package_Prices`, rewritten after every approval, every markup
  change, and on "Update workbook tabs". The workbook is private; it shows costs so you can check margins.
- **Solar Mall**: component prices come live from `portal.prices` (cached 10 minutes; the static file is the offline
  fallback). Package prices (materials + installation, excl. tax) appear only after you switch them on, and only for
  packages where every BoQ line has a price. `portal.recommend` returns `customerPrice` on the same terms.
- **Never to customers**: costs, markups, supplier names. Tested in `tests/package-prices.test.js`.

## Not changed

- Live `Pricing.gs` (33 SKUs / 1,774 lines, `portal.quote`, quotations) is untouched. Issued quotations and invoices,
  and therefore Paystack amounts, never move when a cost changes; new quotations are priced by staff.
- Settings are stored in Script Property `SUPPLIER_SETTINGS` (same JSON as the supplier portal) as `standardMarkup`,
  `minMarkup`, `skuMarkup`, `fixedPrices`, `costBasis`, `showPackagePrices`.

## Paste into Apps Script

1. Add new files `PackagePrices.gs` and `PackagePriceConfig.gs`.
2. Replace `Router.gs`, `Suppliers.gs`, `CustomerPortal.gs`, `Recommendation.gs`, `Index.html`.
3. Deploy > Manage deployments > Edit > New version.
4. Open Packages & pricing, check the table, then press "Update workbook tabs".

`PackagePriceConfig.gs` is generated (`npm run build:price-config`) from `engineering/catalogue/owner_prices.csv` and
`engineering/out/boq_v2.csv`. It holds item names, BoQ quantities and owner prices only, no costs.
