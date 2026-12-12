# LOOMA Project Status

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Document Purpose**: Concise current state of the project (< 150 lines).

---

### Last Updated
**2026-12-11**

---

## Current Environment

- **Production Live**: `https://looma.greenpixxel.com` (Vercel + GoDaddy DNS + Oracle Cloud Always Free PostgreSQL 16 on `140.245.29.113:5432`)
- **LOOMA Test**: [The Fit Company P&L](https://looma-lorrigo-test.vercel.app/pnl?preset=last_30d&includeToday=true), deployment `dpl_9gWdoJb2fqZ1gjDd6xiEhEmzL2vs`.
- **Local Frontend App**: Vite Dev Server on `http://localhost:3000`
- **Local Backend API**: Express on `http://localhost:5000`
- **Local Database**: PostgreSQL `looma_dev` on `localhost:5432` (connected and healthy)

---

## Current Working Baseline

- **Lorrigo connector (isolated development)**: Connections Hub verifies and encrypts the workspace API key. Fulfillment Truth limits Lorrigo orders to the workspace's channel and pickup scope and supports individual and combined courier views. Live Actuals reuses the key for published seller invoice lines. The current provider guide lists manual regeneration and immediate invalidation of the prior key, with no documented expiry date or automatic renewal flow. [API key guide](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2.md)
- **P&L & Financial Engines**: Projected P&L, Live Actuals, Scaling Matrix ROAS, and Canonical Financial Engine use dynamic per-tenant/SKU values (`tenant_id` isolated, zero hardcoded brand defaults, `null` vs `0` preserved, 18% GST on ad spend).
- **UI & Mobile Experience**: Brand-agnostic UI with Workspace Brand Accent picker, native iOS-style mobile bottom pill nav (`MobileBottomNav.jsx`), slide-over drawer (`Sidebar.jsx`), and dual-theme (True OLED Black / Executive Slate).
- **1-Click API Integrations**:
  - **Meta Ads**: 1-Click Facebook OAuth with Business Manager + Ad Account picker (`tenant_connections` `CONNECTED` in `looma_dev`).
  - **Shiprocket**: 1-step API User connect with auto-scope, auto-refresh, and quick API deep-link.
  - **Shopify**: `buddhaji.myshopify.com` is `CONNECTED` in `looma_dev`. 1-Click OAuth backend + `LOOMA` Dev App credentials (`looma-1`) are configured in `.env`; Public App registration (\$19 one-time) is intentionally deferred until paid launch (new merchants can onboard free via Custom App Admin API Token tab).
- **Background Sync & Ad Canvas**: Non-blocking ~10s incremental sync on reload/Sync click; dedicated `/ad-canvas` studio with floating glassmorphic panels.

---

## Current Known Issues / Backlog

- [ ] **The Fit Company payment and courier settlement** — Shopify returned 47 COD orders and 9 Razorpay payments for November 12–December 11. Shopify Admin's order transaction fee field is for Shopify Payments. The signed-in Test cost list has two seeded defaults from December 7: 2% when the Shopify order tag does not contain COD (9 matches) and 0.65% when it contains Magic (56 matches). Neither is a confirmed merchant rate. The fee preview counts distinct orders but takes only the first matching Shopify item amount on orders with multiple items. The combined projection bypasses Dynamic Cost rules and uses COD to determine checkout fee eligibility. Projected fees and final profit remain unavailable. The user will supply Razorpay as a Dynamic Cost. Actual Razorpay fees, any separate Shopify bill charges, and itemized courier tax require records from the billing providers.
- [ ] **The Fit Company delivery coverage** — November 12–December 11 has 56 Shopify orders. Shopify reports 24 unfulfilled lines without tracking; all 32 tracked lines were located in Lorrigo. Four have OUT_FOR_PICKUP, which LOOMA has not classified yet, and two have CANCELLED_SHIPMENT while Shopify still says fulfilled. These account for the 30 unverified lines. One shipment is delivered. The orders query also filters by order creation date; Lorrigo supports a separate delivery-date filter. A fixture reproduced a shared-SKU matching gap. [Lorrigo List Orders](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/orders/list-orders.md)
- [ ] **Actuals delivered-sales export** — The two Excel export paths read placed sales into the Delivered Sales column. For November 12–December 11, current product rows hold ₹37,394.40 placed and ₹599 confirmed delivered. The Live Actuals summary correctly shows ₹599 as Confirmed Delivered Cash. The exports need to use the same delivery evidence.

- [ ] **Test Marketing response time** — The latest signed-in seven-day filter change displayed 47 campaigns after 7.4 seconds. It took 6.9 seconds to first byte, including 6.9 seconds of report calculation. The previous measurement took 18.6 seconds to first byte, including 9.0 seconds of calculation. The latest 30-day calculation took 5.3 seconds. Hosted samples are variable.
- [ ] **Customer retention evidence** — Imported Shopify orders do not store a stable customer identifier. Keep repeat purchases, retention and lifetime value unavailable until the provider supplies a verified identifier across orders.
- [ ] **Shiprocket billing history** — The public Statement Details endpoint returns one wallet-balance row and ignores date and paging fields. LOOMA uses shipment amounts and eligible posted movements already stored for the workspace. Complete wallet-history sync needs a supported transaction feed. The isolated Lorrigo Connection Test workspace has no enabled Shiprocket credential. Historical merchant charges and rows stored before this change have not been reconciled. [Shiprocket developer release notes](https://apidocs-test.shiprocket.in/releases/2026-10/)

- [ ] **Lorrigo posted courier transactions** — Test shows ₹1,758 in published bills for 18 matched Shopify parcels. A separate set of 32 matched parcels has completed forward-shipping wallet movements: ₹2,159 debited and ₹122 credited for ₹2,037 net. The reviewed wallet and invoice sets share zero parcel numbers. The ₹1,859 source invoice includes two custom parcels at ₹101. Original tax bills show ₹283.58 and ₹922.88 total GST where the billing response reported zero. The mixed invoice's GST cannot be assigned to the Shopify subset. One open credit note has no applied invoice. Full courier costs still lack complete records. [API key guide](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2.md)

- [ ] **Legacy reference settings** — Unprefixed rows remain for the reference workspace. Workspace Settings and the affected reporting paths now restrict legacy fallback to that workspace where required.

---

## Next Recommended Tasks (Commercial SaaS Roadmap)

1. **Subscription Billing**: Free trial + Razorpay / Stripe recurring plans.
2. **Public Shopify App**: Enable when ready for App Store (\$19 one-time); Custom App Admin API Token works free right now.

---

## Recently Completed Milestones

1. **2026-12-11** — Signed-in LOOMA Test verified that the existing Lorrigo API key can directly retrieve an original Zoho tax invoice. The read-only check selects a published invoice linked to a verified Shopify parcel, checks the PDF signature and returns only access status. The signed-out request is blocked. All 26 focused cases and the scoped PDF access fixture passed.

1. **2026-12-11** — Lorrigo Billing and Passbook browser requests confirmed the saved-key API routes. All 20 lines of a published invoice reconciled their billed components. Signed-in LOOMA Test now reads invoice categories automatically as Live Actuals opens and after Sync. Eight matched parcels showed ₹810, comprising ₹498 forward shipping and ₹312 excess weight. Six invoice categories show only for rows that reconcile exactly. Passbook stays separate, and both the invoice detail API and seller CSV lacked per-parcel GST. Lorrigo Sync succeeded. Twenty-six focused cases and the client build passed.

1. **2026-12-11** — Added a signed-in, Test-only Shopify payment evidence check. The connected store confirmed nine Razorpay payments and no fee records in Shopify's order transactions. A signed-out request was denied. Shopify's schema validator and 17 focused backend tests passed.

1. **2026-12-11** — Lorrigo invoices match older parcels outside the selected channel only with the tenant's exact Shopify order and tracking evidence. Live Actuals shows ₹1,758 for 18 billed parcels on November 17 and in the wider report, including ₹977 forward shipping, ₹428 return shipping, ₹312 excess weight and ₹41 COD fees. The top expense card now displays that verified invoice subtotal while the full courier total is pending. Verified the ₹1,758 row in Test after the report's Refresh fetched Lorrigo invoices again.

1. **2026-12-11** — The Meta retry succeeded after its 44-minute window. The Test report matched the full ₹9,507.59 of recorded base ad spend to Shopify products for November 12–December 11, with zero unassigned.

1. **2026-12-11** — The P&L charts use recorded courier components and verified payment amounts. Missing amounts display as Not Available and verified zero values display as zero. Removed sample ad return and profit figures. Signed-in Test showed ₹3,706.92 in the projected courier step and separate ₹1,488.00 parcel-report and ₹2,169.00 wallet amounts in Live Actuals. Seven rendering cases, eight client checks, 23 focused backend cases, and the frontend build passed. The backend run also passed all 43 financial-identity assertions.

1. **2026-12-11** — Test distinguishes Meta review, delivery and status events from destination edits. It reads ad details in account batches and remembers Meta's retry window per workspace and account. Twenty-one focused checks passed, including two consecutive syncs proving that a saved retry window leaves ordinary spend imports working. The signed-in report returned ₹18,672.35 in projected sales and ₹3,706.92 in projected courier costs for 56 orders after the release. Final profit still requires verified fee inputs.

1. **2026-12-11** — Corrected and reconciled the Meta GST display. The current November 12–December 11 Marketing and Live Actuals reports agree on ₹9,522.79 of recorded base spend, ₹1,714.10 calculated GST and a displayed ₹11,236.89 total. Marketing attributes the full base amount to Shopify products. Calculated GST stays outside statutory credit, which still requires source bills. The frontend build passed.

1. **2026-12-11** — Verified ₹6,995.63 of Meta spend before GST across four Shopify products in the 30-day Test P&L. Shopify supplied product page addresses and Meta supplied the dated ad destinations. The signed-in dashboard showed the matched amounts, the store total retained unmatched spend, and both syncs succeeded. Eighteen focused checks, the isolated startup check, four Shopify checks, and the frontend build passed.

1. **2026-12-11** — The combined projected courier calculation counts each Shopify order once and apportions a shared basket’s charge by quantity. Signed-in LOOMA Test reconciled ₹3,706.92 for 56 orders to the sum of the three product rows. The local regression verified a ₹67.01 charge split into ₹22.34 and ₹44.67, including a product filter, and authenticated report checks passed. Posted payment fees and complete courier invoices are still missing.

1. **2026-12-11** — Synced Shopify tracking and matched 44 of 54 Shopify orders to scoped Lorrigo records. The signed-in 30-day report showed ₹16,968.39 projected sales and ₹3,571.53 projected freight, based on 35 closed outcomes and 21 qualifying historic shipment charges respectively. Today + Yesterday showed ₹4,678.20 projected sales and ₹927.13 projected freight. The Test P&L omitted seeded fee rates and unassigned product-level advertising. Required posted charges, itemized courier GST and final profit remain unavailable. Both courier connection options remain available. The frontend built and 14 focused checks passed after the final change.

1. **2026-12-11** — The Fit Company Shopify connection is saved in LOOMA Test. A Shopify-only sync returned Connected with a fresh sync timestamp, the catalog displayed 6 active items, and Sales Truth showed 52 orders from November 12 through December 11. This manually entered Shopify token expires after approximately 24 hours.

1. **2026-12-11** — Restored the Live navigation and report layout on LOOMA Test. Connections supports Shiprocket and Lorrigo, while Fulfillment offers individual and combined views when both are connected. The signed-in mobile Channels menu opened Fulfillment with only Lorrigo connected. The authenticated local fixture proved that two couriers reporting the same tracking number count the delivered order once and that verified delivery reaches P&L. Shiprocket uses its existing reporting path for periods and filters without activity from another configured courier. Lorrigo estimates remain separate and unverified actual charges are unavailable. The frontend build and 34 focused checks passed. The merchant’s P&L comparison remains pending.

1. **2026-12-11** — LOOMA Test matches the Shopify form on Live with 1-Click Shopify Connect and Advanced (Token). The signed-in Test workspace showed the prefilled store, masked token field, and Test Connection and Connect & Save controls. Chirag Parmar’s Chrome session opened The Fit Company’s Shopify Orders page. Lorrigo Sync remains available and previously refreshed 30 scoped orders. Eight client checks and the frontend build passed.

1. **2026-12-07** — Data Health distinguishes missing Shopify data from verified zero activity, reports catalog coverage only when products exist, and uses scoped Lorrigo parcel evidence and workspace cost history for delivered lines. The signed-in Test page shows unavailable orders, an empty catalog, available Meta results, and unavailable GST where the evidence is incomplete. A local fixture matched the P&L's ₹228.81 estimate on ₹1,500 of confirmed deliveries, verified an effective-dated slab and preserved unknown credits and verified zeros. Nineteen backend checks, eight client checks, and the frontend build passed.

1. **2026-12-07** — Workspace diagnostics reads only the signed-in workspace’s Shopify, Meta, Shiprocket and catalog rows. Reference maintenance routes require verified operator access on the local development database. The audit refresh uses the current workspace’s linked sources and its editor role. Thirteen local checks passed, including isolated diagnostic totals and hosted maintenance denial. The normal Data Health page rendered on the Test release.

1. **2026-12-07** — Product 360 uses verified delivered revenue by payment mode and configured prepaid fees. Unsupported mode-level splits and missing sources show Not Available. A local signed-in fixture reproduced the old ₹750/₹750 split, then verified ₹1,000 COD, ₹500 prepaid and ₹20 estimated gateway fees after the fix. The hosted browser verified the empty Test portfolio. Eleven backend checks, eight client checks, and the frontend build passed.

1. **2026-12-07** — Workspace refresh attempts linked providers and reports Lorrigo scope requirements before reading orders. A local fixture read only the selected channel and pickup, and skipped unlinked and disconnected providers. Freshness reads use workspace connection status. The browser verified Meta sync, the Shopify rejection, Lorrigo scope required, and no failed sync for unlinked Shiprocket. Ten backend checks, eight client checks, and the frontend build passed.

1. **2026-12-07** — Settings now reads the selected workspace’s Shopify domain, channel sync records, and financial values. Read-only roles cannot change them, and the Shiprocket scope preview reads only the selected workspace. The Test browser verified the store domain, absence of the unrelated Shiprocket date, unset rates, 0.65% input and the Costs & Fees link. Saving fractional and zero rates and switching recovery back to automatic passed in the local authenticated test. Nine backend checks, eight client checks, and the frontend build passed.

1. **2026-12-07** — Marketing, P&L and other canonical reports now reuse identical delivery queries within each report. Legacy ownerless delivery data stays in the reference workspace. With 100 ms of simulated database latency, the local seven-day report dropped from 49 to 31 reads and from 2.2 to 1.4 seconds with matching data availability. All 19 focused checks passed. Hosted browser checks covered Marketing, Projected P&L, Delivery Rates and Connections for The Fit Company.

1. **2026-12-07** — Logistics channels, pickup restrictions, and the backup all save in one transaction. Reports read channels and their pickup restrictions together. Lorrigo uses pickup IDs for restricted channel matching. A local test forced a midway write failure and confirmed that readers still saw the previous restriction during the save and after rollback. Clearing the scope also cleared the backup. Seven focused checks passed. The hosted Test scope still shows zero of six channels and zero included shipments.

1. **2026-12-07** — Startup on a ready isolated Test database now checks the schema in one read. Removed duplicate logistics schema initialization. At 100 ms per simulated round trip the local initialization fell from 1.05 seconds to 0.58 seconds, and startup sent one read instead of six statements. Six targeted tests passed. The promoted Test release returned 46 campaigns and published timing for the Test report and workspace requests.

1. **2026-12-07** — Test now identifies Lorrigo accounts that still need a store scope and offers direct Shopify reconnection for rejected tokens. An empty Lorrigo pickup restriction previews zero included parcels and cannot be saved. The browser verified zero matches, a disabled save button, the existing Shopify domain in its reconnect form, and the active Meta account. App documents send `Cache-Control: no-cache` and retry a missing startup bundle once. Eight client tests, five local PostgreSQL checks, and the frontend build passed.

1. **2026-12-07** — Marketing now identifies purchases attributed by Meta and counts actual Shopify orders when Shopify evidence is present. It leaves unmeasured visits, carts and checkouts unavailable. Removed the unsupported retention figures and mark billed freight unavailable when the report has no logistics evidence. One tenant-scoped read covers all three provider date ranges. Marketing skips unused freshness reads. A local simulation reduced the empty-workspace report from 55 to 49 queries and from 2.9 to 2.2 seconds. Four local PostgreSQL checks, 43 accounting checks, five client request tests and the frontend build passed. The Test browser verified 46 campaigns, Meta purchase labels, and unavailable courier charges in Live Actuals.

1. **2026-12-07** — Test reports now discard late responses from a previous workspace and reread the active workspace after switching. Reports started before sync cannot replace fresh cached results. On reload, automatic sync checks the signed-in session and waits for reads already underway. The header reports partial success from the provider results, verified with Meta succeeding while Shopify and Shiprocket did not sync in The Fit Company. Five targeted checks and the frontend build passed. Test health and the 46-campaign report were verified. The signed-in browser offered one Test workspace, so workspace switching was verified with isolated fixtures.

1. **2026-12-07** — Reused each workspace and provider's saved logistics scope within a report, batched legacy scope lookups, and reused the current delivery-rate calculation for the portfolio summary. Limited the legacy global Shiprocket scope to its reference workspace. The local empty-workspace report fell from 149 to 55 database queries. At 100 ms of simulated query latency, its execution fell from 5.8 to 1.8 seconds with matching availability output. All 13 focused checks passed. Verified the Test release in Marketing and Fulfillment.

1. **2026-12-07** — Audited the signed-in LOOMA Live reference workspace and LOOMA Test. Opened Chat, Sales, Fulfillment, Marketing, P&L, Products, Delivery Rates, Costs, Settings, Connections, Team, Data Health and Ad Canvas. Live Product 360 was reachable from a product. Test Product 360 requires imported catalog data. Released and verified the Test-only Shopify failure reporting and reconnect entry point, the historical order sync fix, and visible loading states. Meta remained scoped to The Fit Company and the report displayed 46 campaigns. The frontend build, 27 targeted checks and accounting smoke tests passed.

1. **2026-11-29** — Projected P&L displays the scoped Lorrigo estimate in its existing expense summary and Courier & Shipping card. The separate warning panel was removed. The Nov 29 test workspace's 90-day API read returned ₹4,330 for 56 of 72 eligible parcels. All 16 unpriced parcels had enough input data and successful API lookups, but the booked courier service was absent from the rate response. Quote amounts remain separate from the complete P&L totals and never enter Live Actuals.

1. **2026-11-29** — Shiprocket freight now subtracts posted parcel credits once and applies eligible adjustments by posting date. Direct and incremental sync preserve explicit zero return freight and leave missing freight components unknown. A posted wallet amount without tax detail leaves the courier GST and tax-dependent totals unavailable. Verified using focused tests, including a local PostgreSQL fixture that reconciles a later refund to two products and the portfolio. The frontend build passed.

1. **2026-11-29** — The isolated test app now shows a scoped Lorrigo current-rate estimate and priced-parcel count on P&L and Fulfillment Truth. It retains the original actual-cost and profit coverage rules. Both pages displayed the same 90-day subtotal and partial coverage. An authenticated shorter-period check priced all eligible parcels and an empty period returned no quote. No manual upload or support contact is required to use the estimate.

1. **2026-11-29** — Compared authenticated Orders and Tracking responses with the same parcels in the seller Wallet and inspected the official returned-parcel webhook sample. Orders can show zero shipping even when the wallet contains a debit. The tracking responses and sample contained shipment events without posted fees. The merchant selected API-only for ongoing retrieval. [Orders](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/orders/list-orders) · [Tracking](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/shipments/track-shipment)

1. **2026-11-29**: Cost & Fee Rules can use Lorrigo or Fulfillment Overview. Fixed parcel fees follow the selected scoped and deduplicated parcels. Percentage-of-freight estimates stay unavailable without billed freight. An authenticated local preview matched 25 Lorrigo parcels to a ₹50 simulation at ₹2 per parcel. Mixed and empty fixtures verified deduplication, data gaps, and valid zero. The browser verified the fixed and percentage previews without saving a rule. The frontend build, 82 fulfillment/accounting checks, and isolated legacy cost-rule suites passed.

1. **2026-11-29**: Combined Live Actuals freight details expose only scoped parcel ledger evidence and leave billed totals unavailable. A mixed fixture confirmed one shared parcel, the selected ₹65 ledger component, no invented posting date and unchanged Shiprocket-only reporting. The 82 focused tests and connected Lorrigo checks passed.

1. **2026-11-29**: The P&L keeps zero projected freight for a verified empty order cohort while billed courier charges stay unavailable. Combined forecast metadata no longer presents Shiprocket rates as its basis. Local fixtures verified both empty and positive-order cases. The browser retained the original sections and exported numeric zero for the projection and Not Available for the billed actual. The frontend build and 82 focused tests passed.

1. **2026-11-29**: LOOMA chat now reads the selected fulfillment provider or combined report, applies the selected date and product scope, and retains missing freight as Not Available in both prompt data and local answers. Local chat responses matched the Lorrigo reports and preserved zero tracked parcels on an empty date. The frontend build and 82 focused tests passed.

1. **2026-11-29**: Lorrigo order coverage and posted-charge coverage are independent. A local date with zero parcels still showed unavailable actual freight in Fulfillment, P&L, Data Health, and the settled ledger. The 81 focused tests passed.

1. **2026-11-29**: Sales and Marketing keep their original report sections and mark unavailable fulfillment-dependent metrics in place. Combined sales counts dispatched and delivered orders once. The local API checks, frontend build, and 80 focused tests passed.

1. **2026-11-29**: The +Today choice persists through navigation and reaches Overview, P&L, Fulfillment, Delivery Rates, Data Health, Product 360 and ledger reports. Local requests verified matching 90-day windows ending November 28 with today excluded and November 29 with today included. Data Health shows the report sections with unavailable values on request failure. The frontend build and 80 focused tests passed.

1. **2026-11-29**: P&L row details keep the cost breakdown visible with values marked Not Available where evidence is missing. Both public report buttons downloaded valid workbooks in the local workspace with no product rows. Browser fixtures confirmed numeric zero and unknown per-product freight remain distinct in both exports.

1. **2026-11-29**: Monthly delivery history retains both tables and shows disconnected or missing evidence. Product and payment filters use the selected providers. The dual ledger uses authenticated workspace data and verified product parcel outcomes. Local request checks verified two observed Lorrigo months, scope isolation, and unavailable billed charges. A mixed fixture verified a delivered product and a completed return on one order, plus partial coverage on provider failure. The frontend build and 80 focused tests passed.

1. **2026-11-29**: Combined fulfillment settles only the Shopify product lines proven by the matched parcel. Confirmed returns are separate from active returns and ambiguous lines stay unverified. Overview no longer shows an unsupported courier-cost benchmark. Lorrigo's current order response supplies product quantities.

1. **2026-11-29**: The combined Projected P&L uses SKU and payment-mode outcomes for delivery estimates. Missing evidence stays unavailable in projected revenue, goods cost, profit, totals, and exports while known order and cost inputs stay visible. Shiprocket's original forecast path is intact. The frontend build and 74 focused checks passed. Browser checks covered both P&L modes and the fixed-cost toggle with all original sections present.

1. **2026-11-29**: Product 360, Overview and Data Health preserve known activity and mark unavailable freight or dependent figures. The P&L export uses the same unavailable values. Local requests verified 29 scoped orders, 25 parcels, a 60% closed-outcome delivery rate, a verified zero for an empty product cohort and unknown billed freight. Browser checks verified Product 360 details and Data Health. The frontend build and 73 focused tests passed.

1. **2026-11-29**: Preserved product and payment evidence on shared parcels, kept failed parcels separate from the delivery outcome of their order, and kept incomplete provider charges visible after deduplication. Combined Shopify reconciliation requires verifiable storefront evidence. Enabled sources in an error state stay in coverage checks.

1. **2026-11-29**: Restored the original P&L cards, breakdown, five profit steps, product table, and GST with per-metric availability. Fulfillment and Delivery Rates keep the report panels for a selected source without evidence. Tests verified the Lorrigo cohort, disconnected Shiprocket, tenant isolation, and actual freight availability. The build and browser checks covered the restored P&L and individual and combined courier views.
