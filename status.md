# LOOMA Project Status

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Document Purpose**: Concise current state of the project (< 150 lines).

---

### Last Updated
**2026-12-16**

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

- P&L backlog: the delivery-rate engine (`productDeliveryRateService.getTenantDeliveryFallbacks`) still defaults to 50% COD / 100% prepaid and reads unprefixed global `settings`; the marketing break-even ROAS card in `intelligenceReadService.js` uses fixed 1.85/2.65 ROAS and 0.5 prepaid share; refunded units are not credited back to COGS (restock unknown). 21 pre-existing failures across delivery-rate, channel audit, payment classification, Shiprocket retention and Shopify ingestion suites are unchanged.
- Delivery regression check on 2026-12-16: three database-dependent Shiprocket hard gates failed on local S336 variant count and missing expected S533/delivered shipment volumes. The focused provider tests and 43 financial identity assertions passed.
- The Fit Company P&L needs landed COGS, packaging cost and GST slab for its 6 synced products, plus payment-gateway and checkout fee rates, before margins can be computed.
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

1. **2026-12-16** — Delivery Rates and its projected-rate consumers count active and completed RTOs as failed forward deliveries. Physical returns remain in progress until completed; existing frozen Shiprocket snapshots are unchanged.

1. **2026-12-12** — Team access: invitation links now let logged-out invitees set a password (or sign in to an existing account) and join via `POST /api/auth/invite-join` (token-verified). Admins can add users manually (`POST /api/team/members`, email + temporary password + role); new accounts must change the password at first sign-in (`users.must_change_password`, `POST /api/auth/change-password`), existing accounts are only added to the workspace. Covered by `server/test/teamManualAndInviteJoin.test.js`.

1. **2026-12-12** — P&L calculation popovers: click (i) on the hero cards, every cost line, the 5 profit steps, each cost-breakdown card, each product's profit and the GST section to see the formula with live figures, data source, status and links for missing inputs (`CalculationPopover.jsx`, `pnlCalculations.js`). Rows reconcile to the server results; the GST section now treats only verified courier GST as ITC.

1. **2026-12-12** — Personal production deployment: Vercel Hobby project `looma` (region `sin1`) at https://looma-kappa-two.vercel.app backed by Neon project `looma` (Singapore, PostgreSQL 17) seeded from local `looma_dev`. Signup restricted to the owner email; dev auth bypass off; secrets live only in Vercel environment variables. Deploys run from the Vercel CLI (`vercel deploy --prod`) because the Vercel GitHub app is not installed.

1. **2026-12-12** — P&L end-to-end correction (both engines + P&L UI): ex-GST revenue at product slab (Option B superseded), Meta spend incl. 18% GST in CM3 and excluded from ITC, courier cost before verified courier GST, net GST no longer double-deducted from profit, Shopify refunds ingested (`shopify_orders.refunded_amount`) and applied once, cancelled orders excluded, variant-first product matching (no blank-SKU ghosts), missing fee/COGS/GST/freight/delivery inputs stay `null` (borrowed constants removed), projected fee outputs fixed, UI shows GST on sales and no longer rebuilds profit client-side. Shopify catalog synced for `the-fit-company` (6 products, 170 orders).

1. **2026-12-12** — Shopify Dev Dashboard apps (Client ID + Secret, 24-hour renewing token) can be connected from the Advanced tab of the Connect Shopify dialog. The managed-token scope check now accepts any `read_*` scope and still rejects write scopes. Local store connected and synced (45 orders).

1. **2026-12-12** — Lorrigo automatic key recovery. The connect dialog accepts an optional Lorrigo login (stored encrypted with the key). When Lorrigo rejects the saved key (401/403), `lorrigoAuthRecovery.js` logs in, regenerates or creates the API key, and saves it; the probe runs at most every 5 minutes per tenant, with a 10-minute cooldown after a failed recovery (connection shows ERROR). Orders reads retry 5xx and network failures with backoff. The login/key endpoints (`/auth/login`, `/users/api-keys`) are undocumented and not yet confirmed against a live account.

1. **2026-12-11** — Signed-in LOOMA Test verified that the existing Lorrigo API key can directly retrieve an original Zoho tax invoice. The read-only check selects a published invoice linked to a verified Shopify parcel, checks the PDF signature and returns only access status. The signed-out request is blocked. All 26 focused cases and the scoped PDF access fixture passed.

1. **2026-12-11** — Lorrigo Billing and Passbook browser requests confirmed the saved-key API routes. All 20 lines of a published invoice reconciled their billed components. Signed-in LOOMA Test now reads invoice categories automatically as Live Actuals opens and after Sync. Eight matched parcels showed ₹810, comprising ₹498 forward shipping and ₹312 excess weight. Six invoice categories show only for rows that reconcile exactly. Passbook stays separate, and both the invoice detail API and seller CSV lacked per-parcel GST. Lorrigo Sync succeeded. Twenty-six focused cases and the client build passed.

1. **2026-12-11** — Added a signed-in, Test-only Shopify payment evidence check. The connected store confirmed nine Razorpay payments and no fee records in Shopify's order transactions. A signed-out request was denied. Shopify's schema validator and 17 focused backend tests passed.

1. **2026-12-11** — Lorrigo invoices match older parcels outside the selected channel only with the tenant's exact Shopify order and tracking evidence. Live Actuals shows ₹1,758 for 18 billed parcels on November 17 and in the wider report, including ₹977 forward shipping, ₹428 return shipping, ₹312 excess weight and ₹41 COD fees. The top expense card now displays that verified invoice subtotal while the full courier total is pending. Verified the ₹1,758 row in Test after the report's Refresh fetched Lorrigo invoices again.

1. **2026-12-11** — The Meta retry succeeded after its 44-minute window. The Test report matched the full ₹9,507.59 of recorded base ad spend to Shopify products for November 12–December 11, with zero unassigned.

1. **2026-12-11** — The P&L charts use recorded courier components and verified payment amounts. Missing amounts display as Not Available and verified zero values display as zero. Removed sample ad return and profit figures. Signed-in Test showed ₹3,706.92 in the projected courier step and separate ₹1,488.00 parcel-report and ₹2,169.00 wallet amounts in Live Actuals. Seven rendering cases, eight client checks, 23 focused backend cases, and the frontend build passed. The backend run also passed all 43 financial-identity assertions.

1. **2026-12-11** — Test distinguishes Meta review, delivery and status events from destination edits. It reads ad details in account batches and remembers Meta's retry window per workspace and account. Twenty-one focused checks passed, including two consecutive syncs proving that a saved retry window leaves ordinary spend imports working. The signed-in report returned ₹18,672.35 in projected sales and ₹3,706.92 in projected courier costs for 56 orders after the release. Final profit still requires verified fee inputs.
