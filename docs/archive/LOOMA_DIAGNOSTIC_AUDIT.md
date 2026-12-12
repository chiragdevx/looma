# LOOMA Full Product Diagnostic & Architectural Audit

> **Confidential Engineering & Product Review**  
> *Prepared: August 22, 2026*  
> *Target: LOOMA Commerce Intelligence Platform (Connected Tenant: Buddhaji)*  
> *Auditor Roles: Senior SaaS Product Architect, Ecommerce/D2C Finance Systems Expert, Data Engineer, Senior Full-Stack Engineer, QA Engineer, Product Designer, Business Owner*

---

## A. Executive Summary (The 10 Critical Conclusions)

1. **Split-Brain Financial Engine (P0)**: LOOMA currently calculates core financial KPIs in two completely separate backend files (`intelligenceReadService.js` for Overview/Diagnostics and `projectionEngine.js` for P&L Dual-Ledger). They have divergent logic: `intelligenceReadService.js` erroneously deducts assumed COGS ITC from Net GST, while `projectionEngine.js` correctly excludes it. This creates numerical discrepancies between Overview Net PAT and P&L Net PAT.
2. **Workspace Fragmentation (P1)**: The product has 10 top-level sidebar items. Several are clones or redundant toggles: `Settled vs Projected` is literally `PnLIntelligenceView` with `mode='split'`; `Product 360°` is an identical clone of Overview when "All Products" is selected; `Catalog & Rules` and `Product Catalog` are two separate pages modifying the same product catalog.
3. **Entity Grain Confusion (P0)**: In `shopify_orders`, every row represents an **order line**, not a Shopify order. While recent fixes added distinct order ID counting in main aggregation loops, several secondary queries still mix row count (`COUNT(*)`), distinct order count (`COUNT(DISTINCT shopify_order_id)`), shipment count (`COUNT(shipment_id)`), and AWB count.
4. **Baseline Sample Threshold Missing (P1)**: `computeHistorical30DayBaseline()` calculates delivery probabilities on small sample sizes (even $N=1$) without enforcing the mandatory 50-sample completed order threshold, risking volatile 0% or 100% projections on newly introduced SKUs.
5. **Divergent Date Lineage (P1)**: The Overview read model filters Shiprocket ledger entries via a Shopify order ID cohort (`cohortOrderIdSet`), while the P&L dual-ledger filters Shiprocket ledger entries by `shiprocket_ledger.order_date >= startDate`. For orders placed on the last day of a month and shipped the next day, Overview and P&L evaluate different shipment cohorts.
6. **Payment Gateway Fee Basis Mismatch (P1)**: In `intelligenceReadService.js`, Payment Gateway fees are calculated on **placed prepaid GMV** (transaction fee at checkout), whereas in `projectionEngine.js`, they are calculated on **delivered prepaid gross revenue**. Payment gateways charge fees upon card/UPI capture at order placement, not upon courier delivery.
7. **Hardcoded Audit Secrets in Code (P0)**: `server/middleware/auth.js` has a hardcoded static string for `x-audit-secret` rather than comparing against a dynamic environment variable (`process.env.AUDIT_SECRET`), representing a security exposure in public repositories.
8. **Dead Frontend Components (P2)**: 8 unused components (`HeaderMonochrome`, `HeaderWorkspace`, `Navbar`, `SummaryCards`, `TopKpiCards`, `TrackingGrid`, `McpSyncModal`, `ProductCatalogModal`) remain in `client/src/components/`, adding bundle weight and maintenance confusion.
9. **Global Filter Leakage (P2)**: The Global Product Selector is permanently displayed in the top header across all screens, including `System Settings` and `Shiprocket Intelligence` where product scoping is either unsupported or structurally meaningless.
10. **Vanity Reporting vs. Operator Actionability (P2)**: Most screens present static numbers without contextual deltas, anomaly alerts, or clear business decisions (e.g. "Which ad should I turn off right now? Which SKU is causing courier weight discrepancies?").

---

## B. What LOOMA Should Be (Ideal Product Vision)

**LOOMA is the single source of financial and operational truth for a D2C brand owner.**

It should answer 5 core business questions in under 30 seconds every morning:
1. **Did I make or lose money yesterday / this week / this month?** (Net Settled PAT vs. Realistic Projected PAT).
2. **Which products are truly driving profit, and which are bleeding cash on ads and RTO?** (Unit economics combining COGS, Freight, PG/Magic fees, and Meta Spend).
3. **Where is my cash right now?** (Prepaid gateway payouts vs. Pending COD courier collections vs. Realized Net COD remittances).
4. **Which fulfillment leaks need immediate intervention?** (Active NDRs exceeding 48h, weight discrepancies, and courier overcharges).
5. **Which Meta campaigns should I scale, maintain, or kill?** (Blended CPP and ROAS grounded in real Shopify orders, not inflated pixel purchases).

---

## C. Current Architecture Audit

### 1. Ingestion & Storage Architecture
```
[Shopify Admin API]  ──>  [shopify_orders] table (1 row per order-line)
[Shiprocket Direct]   ──>  [shiprocket_ledger] table (1 row per shipment/AWB)
[Meta Marketing API]  ──>  [meta_insights] table (1 row per campaign/adset/date)
[Product Settings]    ──>  [products] & [product_cost_history]
```
- **Database**: Neon Serverless PostgreSQL (Production) / SQLite `tracker.sqlite` (Local Dev fallback).
- **Abstractions**: `server/db/database.js` provides `queryAllAsync()`, `queryOneAsync()`, and `executeAsync()` with automatic `?` to `$N` parameter normalization.

### 2. Read Layer & Calculation Duplication
Currently, calculation logic is split across:
- `server/services/intelligenceReadService.js`: Serves Overview, Commerce, Logistics, Marketing, and Product 360 APIs.
- `server/services/projectionEngine.js`: Serves P&L Dual-Ledger (`/api/ledger/` and `/api/ledger/summary`).
- `client/src/utils/calculations.js`: Client-side duplicate calculation formulas.

---

## D. User Journey Audit (Screen-by-Screen Review)

| Workspace | Intended User Question | Does It Answer Clearly? | Genuinely Useful Data | Redundant / Confusing Elements | Recommended Action |
|---|---|---|---|---|---|
| **Overview** | "How is my store performing overall?" | **Yes, high clarity.** | Net PAT, Delivered Revenue, Delivered Orders, Delivery Success Rate, Cash Remittance cards. | "Delivered Gross Revenue" in Cash card is redundant with headline Delivered Revenue. | **Keep & Polish.** Align Net PAT formula strictly with P&L engine. |
| **P&L Intelligence** | "What are my true product-level unit economics?" | **Yes, after recent fixes.** | Parent-child SKU rows (COD vs Prepaid), landed COGS, shipping base, ad spend allocation, Net PAT. | Column selector is overwhelming (25+ columns). Default mode was Settled; now Projected. | **Keep as Core Centerpiece.** Streamline column presets. |
| **Settled vs Projected** | "What is my projected variance vs cash settled?" | **Partially (confusing).** | Projected vs Settled Delta columns. | It is literally `PnLIntelligenceView` with `mode='split'`. Having it as a separate sidebar item is redundant. | **MERGE into P&L Intelligence.** Eliminate as a standalone sidebar item. |
| **Shopify Intelligence** | "What are my order sales trends, AOV, and customer locations?" | **Moderate.** | State geographic table, sales trend chart, placed GMV vs AOV. | Shows "Delivered" and "RTO" metrics that are better analyzed in Logistics. | **Keep as Commerce Deep Dive.** Clean up fulfillment overlap. |
| **Shiprocket Intelligence** | "What is happening inside my courier operations?" | **High clarity.** | Scoped orders, AWBs, status breakdown (Delivered, Transit, NDR, RTO), freight deductions, Shopify match rate. | "Other" channel breakdown details can confuse non-technical users. | **Keep as Logistics Deep Dive.** |
| **Ads Intelligence** | "Which ad campaigns are working?" | **Moderate.** | Spend trend, Scaling Matrix, Campaign Table with attributed driver SKUs. | Scaling Matrix uses Meta pixel purchases in some secondary cards; needs strict Shopify attribution emphasis. | **Keep as Marketing Deep Dive.** |
| **Product 360°** | "How is a specific SKU performing end-to-end?" | **High when SKU selected; broken on ALL.** | Full product lifecycle (Shopify sales -> Meta spend -> Courier outcomes -> Net margin). | When "All Products" is selected, it renders an exact replica of the Overview screen. | **Convert into a drill-down Drawer / Modal** from P&L and Catalog rather than a top-level sidebar page. |
| **Product Catalog** | "What are my product costs and GST slabs?" | **High.** | Landed COGS edit, GST slab configuration, cost history timeline, backdate impact preview. | Does not allow configuring Meta attribution rules (which is on a separate page). | **MERGE with Catalog & Rules** into one unified "Catalog & Product Rules" center. |
| **Catalog & Rules** | "How are Meta campaigns mapped to SKUs?" | **High.** | Campaign/Adset string contains rules mapping to driver SKUs. | Disconnected from the product pricing/COGS catalog page. | **MERGE into Product Catalog.** |
| **System Settings** | "How is my multi-store scope configured?" | **High.** | Shiprocket Store Data Scope rules (CHANNEL_ONLY vs CHANNEL_AND_PICKUP), live scope preview, integration status. | Diagnostic buttons look like production actions. | **Keep under System Settings.** |

---

## E. Metric & Financial Logic Audit

### 1. Headline Formulas & Divergences

| Metric | Canonical Formula | `intelligenceReadService.js` Implementation | `projectionEngine.js` Implementation | Status / Risk |
|---|---|---|---|---|
| **Base Net Revenue** | $\frac{\text{Delivered Gross Revenue}}{1 + \text{GST Slab}}$ | `pf.deliveredRevenue / (1 + gstSlab)` | `settledGrossRev / (1 + productGstSlab)` | **Consistent.** |
| **Output GST** | $\text{Gross Revenue} - \text{Base Net Revenue}$ | `pf.deliveredRevenue - baseNetRev` | `settledGrossRev - settledBaseNetRev` | **Consistent.** |
| **Input Tax Credit (ITC)** | $\text{Courier GST} + \text{PG GST} + \text{Checkout GST} + \text{Meta GST}$ | `itcCogs + itcShipping + itcPg + itcCheckout + itcMeta` | `itcAdGst + itcShippingGst + itcPgGst + itcCheckoutGst` | **CRITICAL MISMATCH (P0).** `intelligenceReadService` incorrectly adds `itcCogs`. |
| **Net GST Payable** | $\max(0, \text{Output GST} - \text{Total ITC})$ | `Math.max(0, outputGst - totalItc)` | `Math.max(0, settledOutputGst - totalItc)` | Output diverges due to ITC mismatch above. |
| **Payment Gateway Fee** | $\text{Placed Prepaid GMV} \times 2\% \times 1.18$ | `prepGmv * 0.02` | `settledPrepaidGmv * 0.02 * 1.18` | **MISMATCH (P1).** `projectionEngine` uses delivered prepaid GMV instead of placed prepaid GMV. |
| **Magic Checkout Fee** | $\text{Total Placed GMV} \times 0.65\% \times 1.18$ | `pf.placedGmv * 0.0065` | `totalPlacedGmv * 0.0065 * 1.18` | Base is consistent; GST handling differs. |
| **Terminal Delivery Rate** | $\frac{\text{Delivered}}{\text{Delivered} + \text{Final RTO}}$ | `delivered / (delivered + rto)` | `settledDelivered / (settledDelivered + rto)` | **Consistent.** |
| **Blended CPP** | $\frac{\text{Attributed Meta Base Spend}}{\text{Distinct Placed Orders}}$ | `metaSpend / distinctOrders` | `g.baseAdSpend / g.ordersDispatched` | **Consistent.** |

---

## F. Data Source, Entity & Cohort Audit

### 1. The Entity Grain Hierarchy
```
Commercial Grain:
  [Shopify Order] (1) ──< [Shopify Order Line / SKU] (N) ──< [Unit Quantity] (M)

Logistics Grain:
  [Shopify Order] (1) ──< [Shiprocket Order] (1..N) ──< [Shipment] (1..N) ──< [AWB] (1)
```

### 2. Entity Grain Risks Identified
1. **Shopify Order-Lines vs Orders**: `shopify_orders` contains one row per line-item. Any query executing `COUNT(*)` without `DISTINCT shopify_order_id` will overcount multi-item orders.
2. **Shipment vs Order Discrepancy**: 609 distinct Shiprocket orders generate 613 shipments in the Last 30D cohort due to split shipments. The UI must never label shipment counts as order counts.
3. **Leading `#` in Order IDs**: Shopify stores `#B26373406J` while Shiprocket stores `B26373406J`. Join keys must always normalize order IDs by stripping `#`.

### 3. Date / Cohort Semantics
- **Shopify Cohort**: Orders placed between `startDate` and `endDate` by `order_created_at`.
- **Logistics Fulfillment Cohort**: Shipments associated with the above Shopify order cohort, regardless of whether delivery occurred inside or outside the date window.
- **Shiprocket Source Population**: Orders received by Shiprocket within `order_date >= startDate AND order_date <= endDate`.
- **Meta Spend Cohort**: Actual ad spend incurred between `startDate` and `endDate`.

---

## G. Cross-Page Inconsistencies & Metric Dictionary

| Metric ID | Recommended Canonical Label | Unified Formula | Correct Source |
|---|---|---|---|
| `METRIC_PLACED_ORDERS` | **Placed Orders** | `COUNT(DISTINCT shopify_order_id)` | Shopify |
| `METRIC_GROSS_GMV` | **Gross Placed GMV** | `SUM(total_gmv)` grouped by distinct order | Shopify |
| `METRIC_DELIVERED_ORDERS` | **Delivered Orders** | `COUNT(DISTINCT order_id WHERE status='DELIVERED')` | Shiprocket (Scoped) |
| `METRIC_DELIVERED_REV` | **Delivered Revenue** | `SUM(order_gmv WHERE status='DELIVERED')` | Shopify Economics of Delivered Cohort |
| `METRIC_DELIVERY_RATE` | **Delivery Success Rate** | $\frac{\text{Delivered}}{\text{Delivered} + \text{Final RTO}} \times 100$ | Shiprocket (Terminal Cohort) |
| `METRIC_META_SPEND` | **Meta Base Spend** | `SUM(spend_base)` | Meta Marketing API |
| `METRIC_BLENDED_CPP` | **Blended CPP** | $\frac{\text{Attributed Meta Base Spend}}{\text{Distinct Placed Orders}}$ | Meta Spend ÷ Shopify Orders |
| `METRIC_REALIZED_COGS` | **Realized Landed COGS** | $\sum (\text{Delivered Units} \times \text{Effective COGS})$ | Cost History on `order_created_at` |
| `METRIC_NET_PAT` | **Net Profit (PAT)** | $\text{Base Net Rev} - \text{Base OpEx} - \text{Net GST}$ | Unified Financial Engine |

---

## H. Code Architecture & Regression Risks

```
Current Fragmented Architecture:
[API Route: /overview] ──> [intelligenceReadService.js] ──> Custom P&L Formula (Has COGS ITC Bug)
[API Route: /ledger]   ──> [projectionEngine.js]       ──> Custom P&L Formula (No COGS ITC)
[API Route: /commerce] ──> [intelligenceReadService.js] ──> Custom Shopify Summary
[API Route: /logistics]──> [shiprocketDirectService.js] ──> Custom Shiprocket Breakdown

Recommended Unified Architecture:
[Any API Route] ──> [Canonical Data Repository] ──> [Single Unified Financial Engine] ──> Consistent UI
```

---

## I. UI / UX & Information Architecture Audit

### 1. Navigation Restructuring
Currently, LOOMA has **10 workspaces** in the sidebar. We recommend consolidating into **5 focused workspaces**:

```
Current (10 Sections):                  Proposed Consolidated (5 Workspaces):
├── COMMAND CENTER                      ├── 1. Overview (Command Center)
│   ├── Overview                        ├── 2. P&L Financials (with Realized / Projected / Split modes)
│   └── P&L Intelligence               ├── 3. Channel Intelligence (Shopify, Shiprocket, Meta tabs)
├── COMMERCE                            ├── 4. Product Catalog & Cost Rules (Pricing, COGS, Meta Rules)
│   ├── Shopify Intelligence            └── 5. System Settings (Store Scope, Integrations, Audit)
│   └── Product Catalog                 
├── LOGISTICS                           *(Product 360° becomes a contextual slide-over drawer)*
│   └── Shiprocket Intelligence         
├── MARKETING                           
│   └── Ads Intelligence                
├── FINANCE & DEEP DIVE                 
│   ├── Product 360°                    
│   └── Settled vs Projected            
└── SYSTEM                              
    ├── Catalog & Rules                 
    └── System Settings                 
```

---

## J. Security & Reliability Risks

1. **Hardcoded Audit Secret (P0)**: In `server/middleware/auth.js` line 32, `req.headers['x-audit-secret'] === 'buddhaji_audit_secure_key_2026_verify'` is hardcoded. This must be replaced with `process.env.AUDIT_SECRET`.
2. **Hardcoded Date in Audit Endpoint (P1)**: In `server/routes/intelligence.js` line 196, `/audit-deep` has a hardcoded date filter `order_date >= '2026-07-23'`. It should accept dynamic query bounds.
3. **Session Secret Fallback (P1)**: If `SESSION_SECRET` is omitted from environment variables, it falls back to a hardcoded string. In production, missing `SESSION_SECRET` should throw an error on startup.

---

## K. Features to Remove, Merge, or Simplify

1. **REMOVE**: `Settled vs Projected` standalone sidebar entry (it is already a mode toggle inside P&L).
2. **REMOVE**: 8 dead components (`HeaderMonochrome`, `HeaderWorkspace`, `Navbar`, `SummaryCards`, `TopKpiCards`, `TrackingGrid`, `McpSyncModal`, `ProductCatalogModal`).
3. **MERGE**: `Catalog & Rules` (Meta Attribution) into `Product Catalog` as a dedicated tab per product.
4. **SIMPLIFY**: `Product 360°` into a modal/slide-over drawer triggered by clicking any SKU in P&L, Overview, or Catalog.
5. **SIMPLIFY**: Global Header product selector — hide or disable on System Settings and Shiprocket Logistics where product scoping is not applicable.

---

## L. Better Alternative Product Model

1. **Anomalies & Leakage Bar**: Top-of-page alert ribbon detecting courier weight discrepancy spikes, unprofitable ad campaigns, or unconfigured SKUs.
2. **Cash Velocity Ribbon**: A clean, unambiguous cash waterfall:
   $$\text{Prepaid Captured} + \text{Expected COD Inflow} - \text{Courier Deductions} = \text{Net Cash Velocity}$$
3. **One-Click Action Triggers**: Direct links from loss-making SKUs to their Meta attribution rules or COGS cost versioning.

---

## M. Prioritized Issue Backlog

| ID | Severity | Area | Problem | Evidence | Recommended Direction | Impact | Effort | Confidence |
|---|---|---|---|---|---|---|---|---|
| **BUG-01** | **P0** | Finance Engine | `intelligenceReadService.js` deducts COGS ITC from Net GST | Line 515: `itcCogs = pf.realizedCogs * gstSlab` | Remove COGS ITC from `intelligenceReadService.js` | High | Small | High |
| **BUG-02** | **P0** | Security | Hardcoded audit secret in `server/middleware/auth.js` | Line 32: hardcoded verification string | Read from `process.env.AUDIT_SECRET` | High | Small | High |
| **BUG-03** | **P1** | P&L Engine | PG Fee calculated on delivered gross rev instead of placed prepaid GMV in `projectionEngine.js` | Line 349: `settledPgFee = settledPrepaidGmv * pgFeeRate` | Change basis to placed prepaid GMV | High | Small | High |
| **BUG-04** | **P1** | Forecasting | Historical baseline ignores 50-sample minimum threshold | `computeHistorical30DayBaseline` sets rate on $N \ge 1$ | Enforce $\ge 50$ completed orders; else fallback | High | Medium | High |
| **BUG-05** | **P1** | Architecture | Split-brain calculation between `intelligenceReadService` and `projectionEngine` | Two separate P&L calculation loops in codebase | Centralize all financial math into single module | High | Medium | High |
| **BUG-06** | **P1** | Lineage | Overview and P&L use different Shiprocket date filtering approaches | Overview uses Shopify cohort match; P&L filters by `order_date` | Unify date lineage to Shopify cohort matching | High | Medium | High |
| **BUG-07** | **P2** | Navigation | Redundant sidebar workspaces (`Settled vs Projected`, `Product 360°`, `Catalog & Rules`) | `App.jsx` lines 164-210 | Consolidate from 10 to 5 clean workspaces | High | Medium | High |
| **BUG-08** | **P2** | UI Cleanup | 8 dead frontend component files remaining in codebase | `HeaderMonochrome.jsx`, `TrackingGrid.jsx`, etc. | Delete unreferenced dead files | Low | Small | High |
| **BUG-09** | **P2** | UX Scoping | Product selector shown on screens where SKU filtering is unsupported | `GlobalHeader.jsx` always renders ProductSelector | Conditionally display selector on applicable views | Medium | Small | High |
| **BUG-10** | **P2** | Diagnostics | Hardcoded dates in `/api/intelligence/audit-deep` | `intelligence.js` line 196: `2026-07-23` | Make audit query bounds dynamic | Low | Small | High |

---

## N. Recommended Rebuild / Refactor Sequence

```
Phase 0: Mathematical & Security Lock
├── Fix BUG-01 (Remove COGS ITC from intelligenceReadService)
├── Fix BUG-02 (Secure AUDIT_SECRET in auth middleware)
└── Fix BUG-03 (Align PG fee basis to placed prepaid GMV)

Phase 1: Financial & Calculation Engine Centralization
├── Extract unified financial calculator function shared by Overview and P&L
├── Enforce 50-sample minimum threshold on historical delivery rates
└── Unify date filtering lineage across all endpoints

Phase 2: Navigation & Information Architecture Consolidation
├── Merge "Settled vs Projected" into P&L Intelligence
├── Merge "Catalog & Rules" into Product Catalog
├── Convert "Product 360°" into a contextual drawer
└── Remove 8 dead component files

Phase 3: UI Polish & Anomaly Intelligence
├── Add context-aware product selector visibility
└── Introduce operator alerts (Weight discrepancies, NDRs > 48h, unconfigured SKUs)
```

---

## O. Things We Should NOT Touch Yet
1. **Neon Database Schema**: Tables (`shopify_orders`, `shiprocket_ledger`, `meta_insights`, `products`, `product_cost_history`) are stable and operational.
2. **Vercel Infrastructure**: Serverless deployment and routing in `vercel.json` are working flawlessly.
3. **Manual Settings**: Do not overwrite configured store scopes, landed COGS baselines, or GST slabs in the Neon database.

---

## P. Questions Requiring Business-Owner Decision
1. **Payment Gateway Fee Treatment on RTO/Cancellations**: Does the payment gateway refund transaction fees on customer returns, or are gateway fees 100% non-refundable operating sunk costs? (Currently modeled as non-refundable sunk cost upon placement).
2. **Packaging Cost Separation**: Should packaging cost remain bundled into Landed COGS, or broken out as an independent variable line item in the P&L?
3. **Product 360° UX Preference**: Do you prefer Product 360° as a contextual slide-over drawer from P&L/Overview, or as a dedicated full-page workspace?
