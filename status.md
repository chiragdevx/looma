# LOOMA Project Status

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Document Purpose**: Concise current state of the project (< 150 lines).

---

### Last Updated
**2026-12-24**

---

## Current Environment

- **Production Live**: `https://looma.greenpixxel.com` (Vercel + GoDaddy DNS + Oracle Cloud Always Free PostgreSQL 16 on `140.245.29.113:5432`)
- **LOOMA Test**: [The Fit Company P&L](https://looma-lorrigo-test.vercel.app/pnl?preset=last_30d&includeToday=true), deployment `dpl_9gWdoJb2fqZ1gjDd6xiEhEmzL2vs`.
- **Local Frontend App**: Vite Dev Server on `http://localhost:3000`
- **Local Backend API**: `http://localhost:5000`, started 2026-12-24 on the hosted Neon production database with full read/write at the user's request (dev auth bypass off). Local edits and syncs change live data.
- **Local Database**: PostgreSQL `looma_dev` on `localhost:5432` (connected and healthy; explicitly override `DATABASE_URL` when starting the API because root `.env` points to hosted Neon).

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

- Root `.env` points to hosted Neon instead of local `looma_dev`, and the backend loads it automatically. Never start the API or run sync/schema operations without explicitly overriding `DATABASE_URL` to local PostgreSQL.
- The user confirmed payment gateway and checkout fees are 0%. The saved cost rules `Payment Gateway Fee` (2%) and `Magic Checkout Fee` (0.65%) for `the-fit-company` still say otherwise and should be switched off; the combined P&L already uses the 0% settings.
- Projected does not model the second courier charge when a returned prepaid order is re-sent. Shiprocket-only orders split into several parcels take one outcome for the whole order. The Ad Canvas creative mockup still shows a fixed brand name and like count.
- Live Actuals days on the daily graph remain unavailable when period freight evidence is incomplete.
- P&L operating-cost work is incomplete: Cost & Fee Rules other than Marketing Costs (percentage of delivered order value) are not consistently applied, overlapping costs are not yet withheld from projected profit, and legacy actual fee paths may use estimates. Marketing Cost Rules apply to projected, live and Product 360 settled profit. Do not treat P&L profit as a complete accounting of all operating costs.
- P&L backlog: the delivery-rate engine (`productDeliveryRateService.getTenantDeliveryFallbacks`) still defaults to 50% COD / 100% prepaid and reads unprefixed global `settings`; refunded units are not credited back to COGS (restock unknown). 21 pre-existing failures across delivery-rate, channel audit, payment classification, Shiprocket retention and Shopify ingestion suites are unchanged.
- Delivery regression check on 2026-12-16: three database-dependent Shiprocket hard gates failed on local S336 variant count and missing expected S533/delivered shipment volumes. The focused provider tests and 43 financial identity assertions passed.
- [ ] **The Fit Company payment and courier settlement** — Shopify returned 47 COD orders and 9 Razorpay payments for November 12–December 11. Shopify Admin's order transaction fee field is for Shopify Payments. The signed-in Test cost list has two seeded defaults from December 7: 2% when the Shopify order tag does not contain COD (9 matches) and 0.65% when it contains Magic (56 matches). Neither is a confirmed merchant rate. The fee preview counts distinct orders but takes only the first matching Shopify item amount on orders with multiple items. The combined projection bypasses Dynamic Cost rules and uses COD to determine checkout fee eligibility. Projected fees and final profit remain unavailable. The user will supply Razorpay as a Dynamic Cost. Actual Razorpay fees, any separate Shopify bill charges, and itemized courier tax require records from the billing providers.
- [ ] **The Fit Company delivery coverage** — November 12–December 11 has 56 Shopify orders. Shopify reports 24 unfulfilled lines without tracking; all 32 tracked lines were located in Lorrigo. Four have OUT_FOR_PICKUP, which LOOMA has not classified yet, and two have CANCELLED_SHIPMENT while Shopify still says fulfilled. These account for the 30 unverified lines. One shipment is delivered. The orders query also filters by order creation date; Lorrigo supports a separate delivery-date filter. A fixture reproduced a shared-SKU matching gap. [Lorrigo List Orders](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/orders/list-orders.md)
- [ ] **Lorrigo dashboard basis** — Looma's Lorrigo reports filter by order creation date and count orders, including orders not yet booked and cancelled orders. Lorrigo's Shipments dashboard counts forward shipments by AWB-assigned date. For Dec 1–20 Looma shows 28 RTO and Lorrigo shows 29; the extra RTO order was created in November. The production Lorrigo scope now includes `SFX_brands`.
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

1. **2026-12-24** — Sales Truth → Orders Placed now shows a daily stacked COD/Prepaid chart with an Orders/Value (₹) switch (`DailyPaymentMixChart.jsx`, `paymentMix.js`). No API change. Real data, Nov 24–Dec 23: 168 COD + 34 prepaid = 202 orders, matching the database. The unreleased Budget Planner was removed at the user's request. Deployed 2026-12-24 to https://looma-kappa-two.vercel.app (commit `605d39b`, `dpl_88dgsp5aBMz3V5Ti9JWKZcZxPVht`).

1. **2026-12-24** — Accounting corrections after a full calculation audit. Ads: break-even ROAS comes from the projected P&L, invented purchases/funnel/benchmark figures removed from Ad Canvas and Marketing, "Net Contribution Margin" replaced with Projected Profit After Ads. P&L: product filter scopes ad spend and is shown on the page, one margin basis, returned prepaid orders keep product cost (user confirmed they are re-sent), daily graph days calculated from their own facts. Also: Data Health overheads and GST, Product 360 commission/overheads, one delivery-rate definition, Shopify AOV and order counts, scheduled costs, 1% GST entry, custom-period costs, failed refunds, line-level tax and discounts, COD gateway names, exact `test` tag. Shiprocket-only: COD rate, unpriced parcels, basket freight, returns in transit. Tests: `server/test/financialCorrections.test.js`, `client/test/adEconomics.test.js`. Verified: full suite with outside network blocked gave 452 pass / 86 fail, against 440 pass / the same 86 failures before; client build passed. Read-only check on real data (Nov 24–Dec 23): projected profit −₹22,394.05 (was −₹22,397.08) and the days sum to it; ads previously lumped into one "SCALE" group now split into five, four of them below break-even. A dry-run sync of 240 Shopify orders would save identical rows. Deployed 2026-12-24 to https://looma-kappa-two.vercel.app (commit `605d39b`, `dpl_88dgsp5aBMz3V5Ti9JWKZcZxPVht`).

1. **2026-12-23** — Added an independent Daily Profit & Loss section with date, ledger and fixed-cost controls, chart options, summary and breakdown. The endpoint first allocated period totals across days (replaced 2026-12-24 by calculating each day from its own facts) and withholds profit when period evidence is unavailable. Nine focused domain and local PostgreSQL integration tests passed, including tenant isolation and invalid dates; Vite build and synthetic chart-control checks passed. Local baseline output was byte-identical with daily mode off. Earlier read-only hosted verification reconciled Projected CM3 and EBITDA; Live Actuals stayed unavailable for incomplete freight evidence. Deployed 2026-12-24 to https://looma-kappa-two.vercel.app (commit `c000581`, `dpl_AbnD7tyD8mk67XziGibtRy1KExBm`); page, bundle and signed-out 401 checked, signed-in chart not checked. `looma.greenpixxel.com` serves a different build and was not updated.

1. **2026-12-20** — Lorrigo reads every page: Lorrigo reports `hasMore: false` on page 1, so reading now follows `totalPages`. A read whose count differs from Lorrigo's `total` is retried once and then fails. Previously every Lorrigo report saw only the 100 newest orders: Dec 1–20 showed 20 delivered of 34. NDR Recovery now counts Lorrigo's per-order `ndr` record, resolved by the parcel's current outcome. The Sync button now re-reads the whole selected range from Shopify, Meta, Shiprocket and Lorrigo, with a 45-second limit per provider. It waits for an automatic sync already running instead of reusing that run's result. It compares the provider's total with the records read and stored, and marks a provider failed on mismatch; the tooltip lists each result. Automatic sync on page load keeps the 3-day refresh.

1. **2026-12-16** — Marketing Cost Rules: Cost & Fee Rules gained category Marketing Costs and basis Delivered Order Value; the P&L deducts them before CM3 and lists each rule in the (i) popovers, Money Spent card and breakdown. Live Neon (`the-fit-company`): added "Marketing commission" 5% from 2026-11-01 (replaced rule "pratham"); replaced "Miscellaneous expenses" with Warehouse rent ₹11,000 and Calling rent ₹3,000 monthly from 2026-11-01. Deployed to https://looma-kappa-two.vercel.app (commit `f666f97`).

1. **2026-12-16** — P&L lists each operating cost separately in the (i) popovers, the Money Spent card and the Cost & Profit Breakdown; it includes SKU-allocated manual costs in portfolio totals and excludes shared overhead from product-filtered views. Overheads now deduct GST that cannot be claimed as input credit. Manual-cost read errors propagate instead of appearing as zero. Deployed with `f666f97`.

1. **2026-12-16** — Delivery Rates and its projected-rate consumers count active and completed RTOs as failed forward deliveries. Physical returns remain in progress until completed; existing frozen Shiprocket snapshots are unchanged.

1. **2026-12-12** — Team access: invitation links now let logged-out invitees set a password (or sign in to an existing account) and join via `POST /api/auth/invite-join` (token-verified). Admins can add users manually (`POST /api/team/members`, email + temporary password + role); new accounts must change the password at first sign-in (`users.must_change_password`, `POST /api/auth/change-password`), existing accounts are only added to the workspace. Covered by `server/test/teamManualAndInviteJoin.test.js`.

1. **2026-12-12** — P&L calculation popovers: click (i) on the hero cards, every cost line, the 5 profit steps, each cost-breakdown card, each product's profit and the GST section to see the formula with live figures, data source, status and links for missing inputs (`CalculationPopover.jsx`, `pnlCalculations.js`). Rows reconcile to the server results; the GST section now treats only verified courier GST as ITC.

1. **2026-12-12** — Personal production deployment: Vercel Hobby project `looma` (region `sin1`) at https://looma-kappa-two.vercel.app backed by Neon project `looma` (Singapore, PostgreSQL 17) seeded from local `looma_dev`. Signup restricted to the owner email; dev auth bypass off; secrets live only in Vercel environment variables. Deploys run from the Vercel CLI (`vercel deploy --prod`) because the Vercel GitHub app is not installed.

1. **2026-12-12** — P&L end-to-end correction (both engines + P&L UI): ex-GST revenue at product slab (Option B superseded), Meta spend incl. 18% GST in CM3 and excluded from ITC, courier cost before verified courier GST, net GST no longer double-deducted from profit, Shopify refunds ingested (`shopify_orders.refunded_amount`) and applied once, cancelled orders excluded, variant-first product matching (no blank-SKU ghosts), missing fee/COGS/GST/freight/delivery inputs stay `null` (borrowed constants removed), projected fee outputs fixed, UI shows GST on sales and no longer rebuilds profit client-side. Shopify catalog synced for `the-fit-company` (6 products, 170 orders).

1. **2026-12-12** — Shopify Dev Dashboard apps (Client ID + Secret, 24-hour renewing token) can be connected from the Advanced tab of the Connect Shopify dialog. The managed-token scope check now accepts any `read_*` scope and still rejects write scopes. Local store connected and synced (45 orders).

1. **2026-12-12** — Lorrigo automatic key recovery. The connect dialog accepts an optional Lorrigo login (stored encrypted with the key). When Lorrigo rejects the saved key (401/403), `lorrigoAuthRecovery.js` logs in, regenerates or creates the API key, and saves it; the probe runs at most every 5 minutes per tenant, with a 10-minute cooldown after a failed recovery (connection shows ERROR). Orders reads retry 5xx and network failures with backoff. The login/key endpoints (`/auth/login`, `/users/api-keys`) are undocumented and not yet confirmed against a live account.
