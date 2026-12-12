# LOOMA Account Migration Handoff Document

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Classification**: Agent Migration & Context Preservation Checkpoint  
> **Timestamp**: 2026-08-26T17:30:00+05:30  
> **Repository Path**: `C:\Pratham\P&L Calculator Dynamic`

---

## A. Project Overview

- **Product**: LOOMA — Multi-Tenant D2C E-Commerce Financial Intelligence, Commerce Analytics, and Contribution-Margin / P&L Calculation Platform (Green Pixxel).
- **Reference Connected Merchant**: Buddhaji (`tenant_id = 'buddhaji'`).
- **Local Working Path**: `C:\Pratham\P&L Calculator Dynamic`
- **Technology Stack**:
  - **Frontend**: React 18.3.1 (SPA), Vite 6.1.0, Tailwind CSS 3.4.17, Lucide Icons, Recharts, Custom CSS Design Tokens (`index.css`).
  - **Backend**: Node.js (v20+, ES Modules `"type": "module"`), Express 4.19.2.
  - **Database Engine**: PostgreSQL `looma_dev` on `localhost:5432` (`pg` connection pool).
- **Production Status**: **UNTOUCHED & ISOLATED**. Neon Cloud PostgreSQL and Vercel Serverless deployments are completely untouched.

---

## B. Canonical System Architecture

1. **Source of Truth Matrix**:
   - **Shopify**: Sole source of truth for product catalog identity, variant IDs, and commercial order lines.
   - **Shiprocket**: Sole source of truth for shipment tracking milestones, AWBs, and billed freight deductions.
   - **Meta Ads**: Sole source of truth for marketing ad spend, clicks, impressions, and conversions.
   - **LOOMA PostgreSQL (`looma_dev`)**: Persistent historical analytics ledger and reconciled transaction store.
2. **Distinct Data Grains**:
   - **Order Grain**: Unique customer purchase intent (Shopify `order_id`).
   - **Shipment Grain**: Fulfillment unit created in courier system (Shiprocket `shipment_id`).
   - **AWB Grain**: Individual courier tracking identifier (Shiprocket `awb_code`).
3. **7 Canonical Shipment Lifecycle States**:
   - `DELIVERED`: Terminal completed forward delivery (Code 7).
   - `FINAL_RTO`: Terminal completed return to origin (Code 10 / RTO Delivered).
   - `ACTIVE_NDR`: Forward customer delivery attempt failed (`UNDELIVERED`, `NDR`). Never classified as RTO.
   - `NEW`: Open pre-dispatch orders (Codes 1, 2, 3, 4, 5, 23, 24, 25, Manifest). Excluded from rate denominators.
   - `IN_TRANSIT`: In-flight forward shipments (6, 11, 38, 39, 41, 42, 46) and unresolved return-leg shipments (8, 9, 17, 18, 19, 20).
   - `CANCELLED`: Order cancellations. Excluded from rate denominators.
   - `EXCEPTION`: Lost, Damaged, Disposed Off (Codes 21, 22). Excluded from delivery rate denominators.
4. **Universal Multi-Tenancy**: All database tables and queries are strictly scoped by `tenant_id`. No hardcoded brand defaults in universal code paths.
5. **No Silent Zero Defaults**: Missing financial or catalog data must remain `null` / "No Data", never silently defaulted to 0 or 100%.

---

## C. Recently Completed Systems & Milestones

1. **Shiprocket API Retention Diagnosis**: Proved Shiprocket `/orders` API returns orders 90+ days back (2,500+ orders verified) and `POST /courier/track/awbs` accepts historical AWBs indefinitely. No 3-day or 30-day API retention cutoff.
2. **Historically Durable PostgreSQL Ledger**: Built non-destructive UPSERT/APPEND incremental sync in `incrementalSyncService.js`.
3. **NDR Recovery Engine**: Implemented canonical forward NDR tracking, strict event chronology ($\text{first\_forward\_ndr} < \text{delivered}$), and dynamic range recovery ($r_{\text{ndr}} = \frac{\text{Recovered Del}}{\text{Recovered Del} + \text{Failed RTO Lifecycle}}$).
4. **Channels Operational vs Analytical NDR Reconciliation**: Reconciled Channels `Active NDR` (operational retry state) vs Delivery Rate `NDR_OPEN` (analytical cohort).
5. **Delivery Rate Engine Order-Grain Deduplication**: Solved the Nebulizer (`S429`) 83 Orders vs 92 Pipeline issue by deduplicating split shipments/synthetic AWBs to 1:1 order grain ($\text{Unfulfilled} + \text{Transit} + \text{NDR} + \text{Delivered} + \text{RTO} = \text{Total Orders}$).
6. **Dynamic Date-Range UI Reactivity**: Verified across Last 7 Days, Last 30 Days, This Month, and Maximum via end-to-end Puppeteer browser automation.

---

## D. Current Delivery Rate Engine State

Verified live browser baseline across presets:

| Preset | Date Bounds | NDR Recovery | Portfolio DR | Total Scoped Orders | Nebulizer S429 Orders |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Last 7 Days** | Aug 19 – Aug 25 | **16.7%** (1 Del / 5 RTO / 7 Open) | **91.1%** | 236 Orders | 83 Orders (8 Unf, 66 Tr, 0 NDR, 9 Del, 0 RTO) |
| **Last 30 Days** | Jul 27 – Aug 25 | **37.1%** (39 Del / 66 RTO / 21 Open) | **95.0%** | 641 Orders | 110 Orders (8 Unf, 66 Tr, 0 NDR, 36 Del, 0 RTO) |
| **This Month** | Aug 1 – Aug 25 | **38.2%** (29 Del / 47 RTO / 21 Open) | **98.0%** | 504 Orders | 110 Orders (8 Unf, 66 Tr, 0 NDR, 36 Del, 0 RTO) |
| **Maximum** | Jan 1 – Aug 26 | **37.1%** (46 Del / 78 RTO / 21 Open) | **95.0%** | 666 Orders | 110 Orders (8 Unf, 66 Tr, 0 NDR, 36 Del, 0 RTO) |

---

## E. Current Open Task

### Objective
**Complete the Final Delivery Rate Engine Cleanup**:
1. Remove all manual delivery-rate override behavior (disable/ignore legacy manual rates in DB, remove override UI/modals from frontend).
2. Ensure every delivery rate (COD, Prepaid, Blended, Portfolio) is **100% source-derived and automatic** from eligible order counts.
3. If denominator $= 0$, return `null` / "No Data" (never fallback to 80%, 90%, 95%, or 100%).
4. Reconcile the Last 7 Days portfolio rate mathematically and explain why 90.5% vs 91.1% was reported earlier.
5. Verify in the actual browser UI across Last 7 Days and Last 30 Days.

---

## F. Verified Shiprocket Facts

1. **No 3-day or 30-day API limit**: Orders going back 90+ days are queryable via `/orders` API.
2. **Historical AWB Tracking**: `POST /courier/track/awbs` accepts AWBs over 43+ days old with full activity logs.
3. **Delivery Boost Separation**: Delivery Boost operational tabs represent IVR/WhatsApp customer intervention workflows and must never contaminate canonical logistics NDR Recovery.
4. **Multiple Attempts vs Distinct AWBs**: Multiple delivery attempts accumulate on single AWBs; LOOMA's invariant is $1\text{ AWB} = 1\text{ NDR cohort member}$.

---

## G. Non-Negotiable Business & Accounting Rules

1. **Mode-Specific Expected Delivery Rate Formula**:
   $$\text{Expected Rate}_{\text{mode}} = \frac{D_{\text{mode}} + (r_{\text{ndr}} \times N_{\text{mode}})}{D_{\text{mode}} + R_{\text{mode}} + N_{\text{mode}}} \times 100\%$$
   Where $D =$ Delivered, $R =$ Failed/RTO outcome, $N =$ Unresolved forward NDR, $r_{\text{ndr}} =$ Active range NDR recovery rate.
2. **Order-Weighted Blended Delivery Rate**:
   $$\text{Blended Rate} = \frac{\text{Expected COD Delivered} + \text{Expected Prepaid Delivered}}{\text{Eligible COD Orders} + \text{Eligible Prepaid Orders}} \times 100\%$$
   Never average mode percentages: $\frac{\text{COD\%} + \text{Prepaid\%}}{2}$ is strictly forbidden.
3. **Live Actuals vs Projected Model**: Live Actuals requires physical terminal `FINAL_RTO` receipt before accounting restock/deduction. Modeled delivery rates apply only to forward projections.
4. **Single Logistics SKU Grain**: Multi-variant products sharing a merchant SKU (e.g. S336) share ONE physical delivery rate.

---

## H. Key Files and Services

- **Backend Calculation Core**: `server/services/productDeliveryRateService.js` (owns `getAllProductDeliveryRates`, `calculateSingleModeDeliveryRateMetrics`, `calculateDeliveryRateMetrics`).
- **Backend Read Service**: `server/services/intelligenceReadService.js` (owns P&L analytics reads).
- **Backend NDR Service**: `server/services/shiprocketClassifier.js` (canonical 7-state classifier).
- **Backend Routes**: `server/routes/products.js`, `server/routes/intelligence.js`.
- **Database Connection**: `server/db/database.js`.
- **Date Resolver**: `server/utils/dateResolver.js`.
- **Frontend Catalog View**: `client/src/components/views/ProductCatalogView.jsx`.
- **Frontend Global Filters**: `client/src/context/GlobalFilterContext.jsx`.
- **Frontend API Client**: `client/src/utils/api.js`.

---

## I. Test Verification Commands

Run tests from project root (`C:\Pratham\P&L Calculator Dynamic`):

```bash
# Run comprehensive Delivery Rate Engine audit suite
node --test server/test/deliveryRateEngineIntegrityAudit.test.js

# Run Channels NDR & RTO reconciliation suite
node --test server/test/channelsNdrAndRtoReconciliation.test.js

# Run Shiprocket retention & durable ledger suite
node --test server/test/shiprocketRetentionAndDurableLedger.test.js

# Run NDR dynamic date reactivity suite
node --test server/test/ndrDateReactivityEndToEnd.test.js

# Run full server test suite
npm test --prefix server
```

---

## J. Frontend Build Command

```bash
# Build frontend cleanly
cd client && npm run build
```

---

## K. Local Run Commands (No Secrets)

```bash
# Start backend server (Port 5000)
cd server && npm start

# Start frontend Vite dev server (Port 3000)
cd client && npm run dev
```

---

## L. Production Safety Restrictions

- **NEVER** connect to or mutate Neon Cloud PostgreSQL during local development.
- **NEVER** deploy to Vercel without explicit user instruction.
- **NEVER** run production database migrations or modify production environment variables.
- **NEVER** print, log, or commit tokens, passwords, or secrets.

---

## M. Next Steps for Fresh Agent

1. Read `AGENTS.md`, `architecture.md`, `status.md`, and `MIGRATION_HANDOFF.md`.
2. Inspect `git status` and recent diffs in `server/services/productDeliveryRateService.js`.
3. In `server/services/productDeliveryRateService.js`:
   - In `getAllProductDeliveryRates()`, ensure `codDeliveryRate` and `prepDeliveryRate` come strictly from `codAutoRate` and `prepAutoRate`.
   - Remove `skuManual.cod.manualDeliveryRate` overrides at lines 1315-1316.
   - When eligible count $= 0$, return `null` instead of falling back to default percentages.
4. In `client/src/components/views/ProductCatalogView.jsx`:
   - Remove manual override modal (`overrideModalProduct`, `handleSaveOverrideModal`).
   - Remove "Override Delivery Rate" options from row action menus.
   - Ensure table display shows `No Data` when rate is `null`.
5. Reconcile portfolio rate math for Last 7 Days (summing eligible counts vs product weighting) to confirm exact canonical value.
6. Run `node server/test/testBrowserRender.js` to verify rendered browser UI across all presets.
7. Run `npm test` and `cd client && npm run build`.

---

# FRESH ANTIGRAVITY ACCOUNT BOOTSTRAP PROMPT

Copy and paste the following prompt when starting in a fresh Antigravity session:

```text
/goal

You are continuing development on LOOMA Commerce Intelligence (Green Pixxel).
Project Root: C:\Pratham\P&L Calculator Dynamic

Follow the mandatory startup sequence:
1. Read AGENTS.md, architecture.md, status.md, and MIGRATION_HANDOFF.md.
2. Check `git status` to inspect current working state.
3. Confirm environment target is strictly LOCAL PostgreSQL (localhost:5432 / looma_dev).
4. Do NOT touch Neon Cloud PostgreSQL, do NOT deploy to Vercel.

CURRENT ASSIGNED TASK:
Complete the Final Delivery Rate Engine Cleanup:
- Remove/disable all manual delivery-rate override behavior in calculation services and frontend UI.
- Ensure COD, Prepaid, and Blended delivery rates are 100% source-derived from eligible order counts.
- Return null / "No Data" when eligible denominator = 0 (no hardcoded 80%, 90%, 95%, 100% fallbacks).
- Resolve the Last 7 Days portfolio rate discrepancy (90.5% vs 91.1%) mathematically and verify in browser.
- Run tests, build frontend cleanly, and capture browser verification screenshots.
```
