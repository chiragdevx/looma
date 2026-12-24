# LOOMA Architecture

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Classification**: Multi-Tenant D2C E-Commerce Financial Intelligence & Ledger Platform  
> **Status**: Verified Canonical Architecture Specification  
> **Document Purpose**: HOW LOOMA IS BUILT and NON-NEGOTIABLE system rules. Relatively stable.

---

## 1. Product Purpose

LOOMA is a standalone, multi-tenant D2C e-commerce financial intelligence, commerce analytics, and contribution-margin / P&L calculation platform. It automates the ingestion, reconciliation, and financial analysis of multi-channel commerce data for direct-to-consumer (D2C) brands.

### Reference Tenant vs. Universal Platform
- **LOOMA** is the brand-agnostic software platform.
- **Buddhaji** is currently the primary reference tenant and active connected merchant used for real-world verification, integration testing, and edge-case validation.
- **Strict Rule**: Buddhaji is tenant data, NOT the universal domain model. All domain logic, calculations, and database structures must remain completely brand-agnostic and work seamlessly if any other D2C merchant connects their store.

---

## 2. Technology Stack

### Frontend
- **Framework**: React 18.3.1 (Single-Page Application)
- **Tooling & Dev Server**: Vite 6.1.0 (local dev port `3000`, API proxy target `http://localhost:5000`)
- **Styling**: Tailwind CSS 3.4.17 with custom CSS design tokens
- **Typography**: `@fontsource/manrope` (primary body / tabular numerals), `@fontsource/syne` (display / brand headings)
- **Icons**: `lucide-react` (0.475.0)
- **Charts & Data Visualization**: `recharts` (2.15.1)
- **Exports & Utilities**: `xlsx` (0.18.5), `clsx`, `tailwind-merge`, `canvas-confetti`

### Backend
- **Runtime**: Node.js (v20+ / ES Modules `"type": "module"`)
- **Server Framework**: Express 4.19.2
- **Middleware**: `cookie-parser` (1.4.7), `cors` (2.8.5), `dotenv` (16.4.5)
- **Authentication**: `jsonwebtoken` (9.0.2), `google-auth-library` (9.15.1), custom multi-tenant session verification

### Database
- **Primary & Production**: PostgreSQL (`pg` 8.13.3 connection pool)
- **Local Development**: PostgreSQL `looma_dev` on `localhost:5432` (or dynamic `DATABASE_URL` / `POSTGRES_URL`)
- **SQLite Fallback**: `sql.js` (1.12.0) memory/file engine preserved exclusively for isolated tests and offline fallbacks when no PostgreSQL environment variable exists. (Fail-closed in production).

### Hosting & Deployment
- **Platform**: Vercel Serverless Architecture
- **Configuration**: `vercel.json` routing `/api/(.*)` to serverless handler `api/index.js` and all other routes to static SPA bundle `client/dist`.

---

## 3. Environment Architecture

```mermaid
graph LR
    subgraph LocalDev ["Local Development Environment"]
        ClientDev["Vite Dev Server (Port 3000)"]
        ServerDev["Express API (Port 5000)"]
        LocalPG[("Local PostgreSQL: localhost:5432 / looma_dev")]
        ClientDev -->|/api Proxy| ServerDev
        ServerDev --> LocalPG
    end

    subgraph ProductionEnv ["Production Environment (Isolated)"]
        VercelCDN["Vercel Edge / SPA CDN"]
        ServerlessFn["Vercel Serverless API (/api)"]
        NeonPG[("Neon Cloud PostgreSQL")]
        VercelCDN --> ServerlessFn
        ServerlessFn --> NeonPG
    end
```

### Critical Environment Safety Rules:
1. **Zero Silent Mutation**: Local development tasks must NEVER connect to, query, or mutate the production Neon database.
2. **Explicit User Consent**: Any production migration, credential update, or deployment requires explicit user instruction.
3. **Fail-Closed DB Connectivity**: When PostgreSQL is configured, the application must connect to PostgreSQL. It must NEVER silently fall back to SQLite if PostgreSQL fails.

---

## 4. Multi-Tenant Architecture

### Tenant Ownership Model
- Every business table in the schema contains a mandatory `tenant_id VARCHAR(255)` column:
  - `products`, `product_cost_history`, `shopify_orders`, `shiprocket_ledger`, `shiprocket_passbook`, `meta_insights`, `manual_costs`, `tenant_connections`, `product_delivery_rates`, `financial_cost_rules`, `monthly_delivery_rate_snapshots`.
- Tenant membership is established via `tenant_memberships` (`user_id`, `tenant_id`, `role`).

### Tenant Resolution & Isolation Rules:
1. **Fail-Closed Resolution**: `resolveAuthenticatedTenant(req)` resolves tenant strictly from validated user memberships or verified `x-tenant-id` header within authorized scopes. If no membership exists, request is rejected with `401/403`.
2. **No Global Defaults**: No merchant-specific defaults (e.g. Buddhaji SKUs, shipping rates, GST slabs, gateway fees) may ever be hardcoded into universal code paths.
3. **Database Queries**: All SELECT, INSERT, UPDATE, and DELETE operations across business entities must filter by `tenant_id = ?`.

### Role-Based Access Control (RBAC) & Team Invitations Model
- **Roles & Authority Matrix**:
  - `admin` (maps legacy `owner`): Full administrative authority. Manage team members, issue 7-day cryptographic invitations, update member roles, revoke invitations, configure channel API credentials/connections, edit Landed COGS and GST slabs, configure delivery rates, and trigger syncs.
  - `manager`: Operational authority. Edit Landed COGS and GST slabs, configure delivery rates, record operating overhead expenses, trigger multi-channel syncs, view all P&L analytics. Restricted from managing team members, roles, or API credentials.
  - `basic_access`: Read-only authority. Access all dashboards, Executive Command Center, P&L intelligence, Delivery Rate Engine, channel analytics, and reports. Zero mutation capabilities.
- **Protection Invariants**:
  - **Last Admin Guard**: A workspace must retain at least one active Admin at all times; demoting or removing the final Admin is strictly blocked.
  - **Self-Removal Guard**: Users cannot remove themselves from a workspace.
  - **7-Day Cryptographic Invitations**: Invitations are stored in `team_invitations` with a 256-bit cryptographically secure token (`crypto.randomBytes(32).toString('hex')`) and expire after 7 days.
  - **Zero-Barrier Acceptance**: Recipients can join via 1-click shareable URL (`/invite?token=...`) or simply authenticate via Google / Dev Login; `autoAcceptPendingInvitationsForUser` links them automatically.

---

## 5. Source-of-Truth Matrix

| Domain / Concept | Canonical Source of Truth | Storage Table / Entity | Fallback / Derived Rule |
| :--- | :--- | :--- | :--- |
| **Catalog & Products** | **Shopify Store Admin API** | `products` | Canonical product identity. Shiprocket never creates catalog products. |
| **Orders & Commercials** | **Shopify Orders API** | `shopify_orders` | Placed GMV, order creation date, financial status, line items. |
| **Logistics & Shipments** | **Shiprocket API** | `shiprocket_ledger`, `shiprocket_passbook` | AWBs, delivery statuses (`DELIVERED`, `RTO`, `NDR`), billed freight. |
| **Paid Marketing** | **Meta Marketing API** | `meta_insights` | Daily ad spend, impressions, clicks, attributed purchases. |
| **Current Economics** | **Merchant Configuration** | `products` | Current landed COGS, GST slab. Missing values remain `null`. |
| **Historical Economics** | **Effective-Dated History** | `product_cost_history` | Historical landed COGS, sourcing cost, GST slab by date interval. |
| **Projected Delivery Rates** | **Delivery Rate Engine** | `product_delivery_rates` | Canonical source for projected delivery rate assumptions. |
| **Historical Monthly Rates** | **Frozen Monthly Snapshots** | `monthly_delivery_rate_snapshots` | Versioned, immutable closed-month delivery rate baselines. |
| **Operating Expenses** | **Documented Manual Costs** | `manual_costs` | Invoice-backed overhead, rent, payroll, software subscriptions. |
| **Dynamic Fee Rules** | **Cost Rule Engine** | `financial_cost_rules` | Configurable rules for PG fees, fast checkout, platform commissions. |
| **Live Actuals P&L** | **Transaction Event Ledger** | Cross-engine read model | Actual delivered revenue, billed freight, actual ad spend, settled fees. |
| **Projected Model P&L** | **Forward-Looking Model** | Cross-engine read model | Modeled delivery rate $\times$ Placed GMV, modeled freight, projected fees. |

---

## 6. Product Identity Model

### Canonical Identity Specification:
- **Canonical Variant Identity**: `tenant_id` + `shopify_variant_id` (Unique index: `idx_products_tenant_variant`).
- **Product Grouping**: `tenant_id` + `shopify_product_id`.
- **Merchant SKU**: Attribute/lookup field, **NOT** global identity.

### Non-Negotiable Product Rules:
1. **Duplicate SKUs Are Valid**: Multiple variants sharing the exact same SKU (e.g. size/color variations) must coexist without collisions or overwrite.
2. **Multi-Tenant SKU Coexistence**: Different merchants using the same SKU (e.g., `DEFAULT`, `S100`, `ITEM-1`) are strictly isolated by `tenant_id`.
3. **Blank SKUs Are Valid**: Products/variants with null or empty SKUs in Shopify are preserved as canonical items; LOOMA never fabricates artificial merchant SKUs.
4. **No SKU Suffixing**: Never append artificial suffixes like `-V2`, `-COPY`, or timestamps to force uniqueness on merchant SKUs.
5. **Shiprocket Cannot Create Products**: Logistics records without matching Shopify catalog items are flagged as unmapped fulfillments; Shiprocket never inserts rows into `products`.

---

## 7. Product Economics Architecture

```mermaid
graph TD
    OrderEvent["Shopify Order Event (Order Date: T)"]
    Lookup{"Query product_cost_history for SKU / Variant"}
    Lookup -->|effective_from <= T < effective_to| Version["Exact Cost Version Resolved"]
    Lookup -->|No matching historical record| CacheCheck{"Fallback to products table cache"}
    CacheCheck -->|Values present| CurrentCost["Use Current Landed COGS & GST Slab"]
    CacheCheck -->|Values null/empty| ConfigReq["CONFIGURATION_REQUIRED (COGS = null, GST = null)"]

    Version --> Calculate["Compute Unit Net COGS & GST Amount"]
    CurrentCost --> Calculate
    ConfigReq --> Alert["Flag Row as 'Requires Attention' (Never Default to 0)"]
```

### Effective-Dated Versioning:
- Historical economics are tracked in `product_cost_history`:
  - `product_id`, `sku`, `landed_cogs`, `sourcing_cost`, `product_gst_slab`, `effective_from`, `effective_to`, `source_reference`, `tenant_id`.
- **Resolution Interval**: `effective_from <= order_timestamp AND (effective_to IS NULL OR order_timestamp < effective_to)`.
- **GST Slabs**: Standard valid GST rates (e.g. `0.03`, `0.05`, `0.18`).
- **Missing Value Handling**: If COGS or GST is missing, it remains `null`. It is **NEVER** silently converted to zero.

---

## 8. Financial Accounting Principles

LOOMA adheres to strict double-entry and contribution-margin financial identities:

### Metric Hierarchy & Waterfall:
1. **Gross Placed GMV**: Total commercial order value before cancellations/RTOs.
2. **Delivered GMV**: Customer-paid order value (including shipping charged to the customer) from orders with terminal status `DELIVERED`, net of Shopify customer refunds on those lines.
3. **Base Net Revenue (Revenue Ex-GST)**:  
   $$\text{Base Net Revenue} = \frac{\text{Delivered GMV}}{1 + \text{Product GST Slab}}$$
4. **Landed COGS (Delivered Units)**:  
   $$\text{Landed COGS} = \sum (\text{Delivered Quantity} \times \text{Resolved Landed COGS})$$
5. **Gross Profit / Contribution Margin 1 (CM1)**:  
   $$\text{CM1} = \text{Base Net Revenue} - \text{Landed COGS}$$
6. **Direct Fulfillment Costs**:
   - **Projected P&L (Forward Cohort Economics)**: Projected freight is evaluated from store-historical average shipping costs per SKU ($\text{Projected Freight} = \text{Placed Orders} \times \text{SKU Historical Average Cost}$).
   - **Live Actuals P&L (Settled Transaction Ledger - Solution A)**: Shipping charges reflect actual shipments dispatched/manifested during the selected date window (`awb_assign_date` or `order_date` fallback in `[startDate, endDate]`), capturing all packages physically dispatched on that date regardless of order placement date. Multi-item AWB freight charges are unit-proportionally apportioned across line items ($\text{fraction}_i = q_i / \sum q_j$), guaranteeing 100% mathematical reconciliation ($\sum \text{Product Shipping} \equiv \text{Portfolio Shipping}$ down to ₹0.00).
7. **Payment Processing & Checkout Fees**: Payment gateway fees on eligible prepaid GMV and Fast/Magic Checkout fees on all placed GMV, at the product rate or else the workspace rate. A missing rate keeps the fee and every margin below it `null`.
8. **Contribution Margin 2 (CM2)**:  
   $$\text{CM2} = \text{CM1} - \text{Fulfillment Costs} - \text{Payment Fees}$$
   Fulfillment costs and fees are deducted before GST when the courier GST split is verified (claimable input credit); without a verified split the billed courier amount is the cost.
9. **Direct Marketing Spend (Ad Spend incl. 18% GST)**: Performance advertising spend (Meta Ads, Google Ads). In India, marketing platforms invoice statutory 18% GST on top of base media spend ($\text{Total Ad Spend} = \text{Base Spend} \times 1.18$). Both Projected P&L and Live Actuals deduct the full billed ad spend (inclusive of 18% GST) to calculate Contribution Margin 3 (CM3) and Operating EBITDA, reflecting true cash outflow from bank accounts, while preserving pre-tax base spend and 18% Input Tax Credit (ITC) for balance sheet GST reconciliation.
10. **Contribution Margin 3 / EBITDA**:  
    $$\text{CM3 / EBITDA} = \text{CM2} - \text{Total Billed Ad Spend (incl. 18\% GST)} - \text{Marketing Cost Rules}$$
    Marketing Cost Rules (`financial_cost_rules`, category `MARKETING`, `PERCENTAGE` of `DELIVERED_SALES`, no filters) charge their rate on projected delivered sales in Projected P&L and on confirmed delivered sales in Live Actuals. A matching rule with filters, another basis, or an effective range covering only part of the period makes the marketing cost and dependent profit unavailable.
11. **Operating Overhead**: Allocated manual costs (rent, payroll, tools, agency fees), deducted at the pre-GST amount plus any GST that cannot be claimed as input credit; claimable GST stays out of profit. The P&L portfolio includes product-assigned costs once; a product-filtered P&L includes only its assigned costs, not shared portfolio overhead.
12. **EBIT / Operating Profit**: $\text{EBITDA} - \text{Depreciation/Amortization} - \text{Overhead}$.
13. **GST Pass-Through**: Output GST on sales and claimable input GST are excluded from revenue and costs, so net GST payable is never deducted from these margins again. Cash profit after settling GST equals EBITDA. Meta GST is a billed cost, not input credit.
14. **Taxes & Net Profit (PAT)**: Net GST payable is balance sheet tax reconciliation ($\text{Output GST} - \text{ITC}$). The P&L displays estimated Meta GST from the canonical pre-tax ad calculation and keeps it outside statutory credits. Statutory Meta input credit requires verified billing evidence. PAT is calculated only when tax liabilities are explicitly configured.

---

## 9. Live Actuals vs. Projected P&L

| Dimension | Live Actuals Ledger | Projected Economics Model |
| :--- | :--- | :--- |
| **Purpose** | Real-time event ledger & settled performance | Forward-looking unit economics & daily forecasting |
| **Revenue Basis** | **Shopify Orders Received** (Gross Placed GMV); Net Sales = Gross Sales − COD RTO Reversals − Customer Refunds; margins use Net Sales ÷ (1 + GST slab) | Placed GMV $\times$ Projected Delivery Rate (prepaid net of refunds); margins use the ex-GST value |
| **Freight Basis** | Actual deductions from `shiprocket_ledger`/`passbook` | Courier zone matrix / historical average shipping cost |
| **Ad Spend Basis** | Actual ingested `meta_insights` spend | Actual ingested `meta_insights` spend |
| **In-Transit Orders** | Included in Gross Sales & Net Sales as active orders until RTO occurs; WIP tracked | Modeled to terminal delivery using Delivery Rate Engine |
| **Accounting Treatment**| Real-time transaction ledger (unclosed in short-term; settled in long-term) | Operational planning & scaling matrix |

**Strict Isolation Rule**: Projected freight or delivery rate assumptions must NEVER be mixed into or labeled as Live Actuals.

**Daily P&L Chart**: Each day is calculated from its own orders, products, returns, ad spend and prorated overheads. Period-level rates (delivery rate, average courier cost) apply to every day in the range. Days may differ from the period total only by rounding, which goes to the largest day; a larger gap means some activity has no day, so that component is withheld. Actual Shiprocket freight uses dispatch dates. Missing evidence is never converted to zero.

**Returned Prepaid Orders**: Prepaid orders returned to origin are sent again. The sale is kept and the full product cost is charged in both ledgers. Stock is credited back only when the customer was fully refunded. The extra courier charge for the second parcel is not modelled in Projected.

**Percentages**: Margins and cost shares on the P&L page divide by sales after returns and refunds, including GST.

**Product-Filtered Reports**: Revenue, ads and costs must share the same product scope. A product carries its matched ads plus an equal share of catalog-wide ads, measured across all active products sold in the period. In combined-courier workspaces, ads without a verified product stay in the store total and the filtered product's profit is unavailable.

**Ad Break-Even**: Break-even ROAS is placed order value ÷ (projected CM2 − marketing rules), against ad spend including GST. Target ROAS also reserves the target return on projected sales. With missing costs or no orders there is no threshold, and a product that loses money before ads has no break-even. Thresholds are multiplied by 1.18 when a screen shows spend before GST. Sales credited to an ad are Meta purchases × observed average order value and must be labelled as estimates. Metrics Meta does not supply are never filled from benchmarks.

---

## 10. Delivery Rate Engine

- **Services**: `productDeliveryRateService.js` retains the established Shiprocket-only report. `providerDeliveryRateService.js` uses the shared fulfillment cohort for a single additional logistics source or for Overview.
- **Ownership**: Delivery Rates and its projected-rate consumers use source-derived delivery evidence. Overview deduplicates parcels and orders before calculating rates from delivered orders and RTOs, including active returns. An active return remains physically in progress and is not a completed return for accounting. Orders with unknown payment mode contribute to the provider blended rate only. A rate with no eligible orders is `null`.
- **Provider NDR Recovery**: A parcel with a recorded failed delivery attempt but no NDR event times (Lorrigo's order list carries only the latest tracking event) resolves by its current outcome: delivered counts as recovered, an active or completed RTO counts as failed, anything else stays open.
- **Provider History**: Where the report includes an additional logistics source, monthly history shows observed outcomes. The existing Shiprocket-only monthly snapshots retain their original calculation and versioning.
- **Monthly Snapshots**: `monthly_delivery_rate_snapshots` freezes historical observed and final delivery rates per closed month with versioning and provenance tracking.


---

## 11. Logistics & Freight Ownership

- **Fulfillment dashboard sources**: The dashboard can read one enabled logistics provider or combine their workspace-scoped parcels. Lorrigo uses the account's authorized order feed and its own saved channel and pickup selections. Shiprocket-only reporting retains its existing read model. Combined reporting resolves shared carrier/AWB parcels before applying product and payment filters. Lorrigo can link to a unique Shopify fulfillment tracking number and use the Shopify fulfillment's line quantities. A generic Shopify channel can link by order reference only when the channel is unambiguous and the order amount, destination state, and complete basket agree. A channel that explicitly identifies the connected Shopify storefront can still link by order reference. A failed parcel remains visible even when a different parcel establishes delivery for that order. Unverified Lorrigo billed freight remains unknown, including on shared tracking IDs, and any available Shiprocket freight is labeled partial in combined results.

- **Financial report source selection**: When Shiprocket data is available and the selected period, product, or payment mode has no Lorrigo activity, P&L retains the Shiprocket reporting path. An unconfigured second connection does not replace those results. Verified Lorrigo parcel outcomes feed the same P&L revenue, product-cost, and profit calculations. An inaccessible configured source makes combined figures incomplete. Carrier quotes are estimates and never enter settled freight or tax calculations.
- **Projected Delivery Coverage**: Shiprocket-only forecasts retain the established model. When Lorrigo participates, use up to 90 days of Shopify-linked deliveries and RTOs, including active returns, through the report end date. Use the SKU and payment-mode rate when it meets the existing 10-outcome threshold, then the workspace rate for that payment mode when it meets the threshold, then the workspace's blended observed rate. Show the eligible-order sample size. Without any eligible outcomes the dependent projections stay unavailable. Prepaid placed cash and known payment fees stay separate.
- **Projected Freight Coverage**: Estimate one shipment cost per Shopify order. Use the historical rate for orders containing one SKU when eligible and the workspace rate for shared baskets. Split a shared cost by known line quantity in paise, using the whole basket before filtering to one product. Keep the order total when missing quantities prevent a product-level split. For Lorrigo, sample nonnegative freight from the provider's past 30-day shipping-charge report for Shopify-linked parcels with a confirmed zero hold. Exclude shared parcels already represented by Shiprocket. A booking quote cannot establish this cost. Keep the fare and tax split unavailable without itemized evidence. Nonzero planned order demand requires an eligible billing sample, and verified empty demand retains zero projected freight.
- **Other P&L Cost Evidence**: In the combined workflow, payment estimates use saved product or workspace rates. Actual payment fees require recorded charges, which Shopify order payment modes alone cannot establish. An imported Shopify packing zero requires a matching cost record to establish confirmed zero. Show all Meta spend in the workspace total. In the combined P&L, a Meta daily spend row belongs to a product only when its source ad destination matches a Shopify-confirmed product address and the source timestamps and activity corroborate the destination for that day. Use the Shopify-verified variant when the link identifies one. Leave ambiguous destinations and unsupported older dates unassigned. Preserve direct catalog identity even when the SKU is blank.
- **Observed Delivery History**: Monthly provider reports group the selected product and payment cohort by order month. SKU rates use that SKU's parcel outcomes. A different product's delivery cannot settle its rate. Delivered and active or completed RTO outcomes enter the rate. Coverage identifies which sources supplied rows, and these observations do not create or modify Shiprocket's frozen snapshots.
- **Commerce Settlement Evidence**: For combined fulfillment, a Shopify line settles only from a linked parcel with explicit matching product evidence and a confirmed quantity. A unique single-unit line can use one explicit SKU match. Duplicate or conflicting quantities and products inferred from the commerce order do not prove delivery. An active return remains in transit. A delivery on one parcel does not realize sales or reverse costs for a different line on the same order.
- **Dual Ledger Scope**: The authenticated workspace owns the commerce, cost-history, advertising, and logistics reads for legacy ledger reports. For mixed fulfillment, the ledger uses the verified parcel and commerce joins, counts each linked order once at portfolio grain, and carries source coverage beside the existing row shape. The settled charge, tax, and profit fields remain unavailable whenever their evidence is incomplete.
- **Shiprocket Posted Adjustments**: Recognize available shipment charges at their dispatch basis. Apply eligible stored wallet adjustments by posting date within the reporting workspace and deduplicate by provider transaction ID. Subtract shipment refunds and exclude funding, COD remittances, and holds. For an overlapping charge type, apply the portion of posted debits that exceeds the shipment component to avoid counting the same charge twice. Partial history cannot establish a settled parcel total by itself. A wallet adjustment without an itemized GST amount can change gross cash freight while leaving the updated tax split unavailable. Preserve explicit zero return freight and treat missing charges as unknown. The public Statement Details endpoint only establishes the wallet balance. [Shiprocket developer release notes](https://apidocs-test.shiprocket.in/releases/2026-10/)
- **Lorrigo Passbook Contract** — Automated actuals require a supported merchant API that reads posted wallet entries or provides equivalent billing events with historical coverage. The seller passbook is the reconciliation reference. A booking receipt establishes its initial forward and COD charges. A cancellation receipt establishes its own refund. Neither proves the complete settlement of a parcel. Recognize posted logistics debits and credits on their posting dates. Deduplicate by workspace and immutable transaction ID, retain the original scoped parcel, and account separately for forward freight, RTO, COD fees, weight adjustments, reversals and itemized tax. Keep funding, COD remittances and unposted holds outside freight. Require separate tax evidence when the wallet does not itemize GST. Keep unavailable actuals null until coverage reconciles. [Booking receipts](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/shipments/one-click-create-order-book-courier) · [Cancellation receipts](https://speeding-trinity-410975.docs.buildwithfern.com/lorrigo-public-api-v2/shipments/cancel-shipment)
- **Actual Cost Coverage**: A combined report can present verified operating counts while courier deductions are incomplete. Cost-dependent totals remain unavailable when a connected fulfillment source or its required posted charges could not be read, or when selected parcels have unverified billed charges. An empty shipment cohort confirms zero shipping activity for the period. It cannot establish zero actual cost because a charge or credit for an older parcel may post during that period. A verified empty new-order cohort can independently establish zero projected freight. Non-empty combined projections require scoped freight evidence before reporting an estimate. Combined Live Actuals can list scoped parcel ledger deductions independently of billed totals. A parcel order date does not supply a billing posting date. Report sections and export actions remain present. Exports label unavailable totals and retain independent known amounts.
- **AWB Reconciliation**: AWBs in `shiprocket_ledger` map to `shopify_orders` via order number matching (`norm_order_id`).
- **Order-Level AWB Evaluation & Dynamic Unit-Proportional Line Apportionment**:
  - Shipping charges and carrier deductions are incurred at the order / AWB grain, never multiplied per line item.
  - Multi-item orders (orders with multiple distinct SKUs or multi-unit quantities) evaluate shipment deductions once from deduplicated AWBs in `shiprocket_ledger` and `shiprocket_passbook`.
  - All order-level shipping deductions (forward freight, RTO return freight, courier GST, COD charges, and weight discrepancy adjustments) are apportioned dynamically among the line items based on unit quantity proportion:
    $$\text{fraction}_i = \frac{q_i}{\sum q_j}$$
  - **Dynamic Weight Discrepancies & Late Debits**: Any weight discrepancies or late-arriving return/RTO adjustments recorded against an AWB in `shiprocket_passbook` or `shiprocket_ledger` are incorporated dynamically into total deductions and apportioned proportionally to product SKUs.
  - **Universal Reconciliation Invariant**: Guarantees $\sum \text{Product Shipping Freight} \equiv \text{Portfolio Shipping Freight}$ across all hero cards, pie charts, waterfalls, and scoreboard footers.
- **Store Scope Isolation**: `getShiprocketStoreScope()` applies pickup location and channel filters (`PRIMARY_ONLY` / `CHANNEL_AND_PICKUP`) to prevent multi-store account cross-contamination.
- **Passbook Reconciliation**: `shiprocket_passbook` tracks debit/credit transactions, wallet charges, and invoice deductions per AWB.

---

## 12. Cost & Fee Rule Engine

- **Service**: `server/services/costRuleEngine.js`
- **Storage**: `financial_cost_rules` table
- **Dynamic Capabilities**:
  - Supports percentage (`PERCENTAGE_OF_METRIC`) and fixed fee (`FIXED_PER_TRANSACTION` / `FIXED_PERIODIC`) rules.
  - Calculation bases: `SALES_AMOUNT`, `ORDER_COUNT`, `SUBTOTAL_AMOUNT`, `FREIGHT_AMOUNT`, `SHIPMENT_COUNT`.
  - Lorrigo and Fulfillment Overview cost previews use the scoped fulfillment read model. Fixed fees use deduplicated tracked parcels. Percentage previews require verified billing for the selected scope. Unknown estimates stay null.
  - Filter criteria: Order tags, financial status, fulfillment status, payment gateway names, product SKUs.
  - Multi-tenant isolated: rules belong strictly to `tenant_id`.

---

## 13. Integration Architecture

```mermaid
graph TD
    Shopify["Shopify Store Admin API (REST/GraphQL)"] -->|Orders, Products, Line Items| IngestService["Incremental Sync Service"]
    Shiprocket["Shiprocket API (Orders, Shipments, Passbook)"] -->|AWB Tracking, Billed Freight| IngestService
    Meta["Meta Graph API (Insights)"] -->|Daily Spend, Impressions, Clicks| IngestService
    GoogleAuth["Google Identity / OAuth 2.0"] -->|User Profile & Verified Email| AuthMiddleware["Auth & Session Manager"]

    IngestService --> DB[("PostgreSQL Database")]
    AuthMiddleware --> DB
```

### Connector Principles:
- **Shopify**: Owns product catalog identity and commercial order revenue.
- **Shiprocket**: Owns shipment fulfillment milestones and billed freight costs.
- **Meta Ads**: Owns marketing campaign ad spend.
- **Credential Storage**: Access tokens and API secrets are stored securely in environment variables or encrypted connection settings; **NEVER** printed to logs or committed to repositories.

---

## 14. Authentication & Security

- **Session Architecture**: Signed JWT containing `{ id, email, role, tenants, activeTenantId }` stored in an `HttpOnly`, `Secure` (in production), `SameSite=Lax` cookie (`looma_session` with fallback to `buddhaji_session`).
- **Audit Secret**: Optional automated test suite header `x-audit-secret` strictly matching `process.env.AUDIT_SECRET`.
- **Security Headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Credential Protection**: `.env`, `.env.production.local`, `.env.prod.local`, and private tokens are excluded via `.gitignore`.

---

## 15. Frontend Architecture

- **App Shell**: [`App.jsx`](file:///c:/Pratham/P&L%20Calculator%20Dynamic/client/src/App.jsx) managing active view, user session, and global filter context.
- **Theme Foundation**: Executive dual-theme design tokens defined in [`index.css`](file:///c:/Pratham/P&L%20Calculator%20Dynamic/client/src/index.css):
  - **Dark Mode (True OLED Black)**:
    - Main App Canvas: `#000000`
    - Card Surfaces: `#060606`
    - Raised Surfaces (Modals / Popovers): `#0A0A0A`
    - Subtle Trays / Headers: `#0E0E0E`
    - Borders: `rgba(255, 255, 255, 0.08)`
    - Primary Text: `#F4F4F5` (High-contrast off-white)
    - Secondary Text: `#A1A1AA` (Muted grey)
    - Accent: `#10B981` (Emerald)
  - **Light Mode (Executive Slate)**:
    - Canvas: `#F8FAFC`, Surfaces: `#FFFFFF`, Borders: `#E2E8F0`, Text: `#0F172A`, Accent: `#0F766E`.
- **Key Views**: `CommandCenterView`, `ProductCatalogView`, `PnLIntelligenceView`, `ChannelsView`, `AdsIntelligenceView`, `AdCanvasStudioView` (`/ad-canvas`), `ConnectionsView`, `SystemSettingsView`, `ManualCostsView`, `DataHealthView`, plus mobile shell `MobileBottomNav` (`Chat`, `P&L`, `Products`, `Channels`, `More`).

---

## 16. Database Tables (20 Verified Canonical Tables)

1. `users`: Authenticated user accounts and profile metadata.
2. `tenant_memberships`: User-to-tenant mapping with role-based access control.
3. `products`: Active and archived Shopify catalog items with current landed COGS and GST slab.
4. `product_cost_history`: Chronological, effective-dated versions of Landed COGS and GST slabs.
5. `shopify_orders`: Ingested commercial order lines from Shopify.
6. `shiprocket_ledger`: Ingested shipment status milestones, courier details, and ledger freight deductions.
7. `shiprocket_passbook`: Detailed transaction charges, wallet debits, and remittance events.
8. `meta_insights`: Daily ad spend, impressions, clicks, and attributed purchases from Meta Ads.
9. `product_delivery_rates`: Current AUTO/MANUAL projected delivery rate configuration per SKU and payment mode.
10. `monthly_delivery_rate_snapshots`: Frozen historical delivery rate records by closed month and version.
11. `financial_cost_rules`: Configurable dynamic percentage/fixed fee rules.
12. `manual_costs`: Documented operating expenses, rent, payroll, and recurring overhead.
13. `tenant_connections`: Health, synchronization timestamps, and status per external provider.
14. `logistics_connections`: Tracks provider-level connection credentials and sync metadata.
15. `logistics_scope_channels`: Relational multi-tenant mapping of active provider channels (e.g. `Shopify_9`, `CUSTOM`) included in logistics analytics.
16. `logistics_scope_pickup_locations`: Relational multi-tenant mapping of specific pickup locations allowed per channel.
17. `connector_sync_runs`: Audit trail of sync execution runs, records fetched, and errors.
18. `mcp_sync_logs`: Historical sync run logs and record counts.
19. `tracking_rows`: Legacy daily tracking records preserved for historical auditing.
20. `settings`: Key-value configuration store for tenant thresholds and parameters.

---

## 17. Non-Negotiable Architecture Rules

1. **Shopify Owns Catalog Identity**: Shopify is the sole canonical source of products and variants. Shiprocket never creates catalog items.
2. **Variant ID is Canonical**: `shopify_variant_id` (not SKU) is the canonical variant identifier.
3. **SKUs Are Not Globally Unique**: Multiple variants may share the same SKU; blank SKUs are valid; SKUs must never be mutated or suffixed.
4. **Tenant Scoping is Mandatory**: Every business row and query must be strictly scoped by `tenant_id`.
5. **No Silent Zero Defaulting**: Missing COGS, GST slabs, or fee rates remain `null`; they must never silently become `0`.
6. **Economics Are Effective-Dated**: Order financial calculations must resolve the cost/tax version applicable on the order date.
7. **No Mixing Actuals and Projections**: Live Actuals (immutable evidence) and Projected P&L (modeled assumptions) must never be conflated.
8. **Universal Code Contains Zero Brand Defaults**: Buddhaji-specific rules, SKUs, or fees belong in tenant database configuration, never hardcoded in universal services.
9. **Production Isolation**: Local development must never connect to or mutate production Neon or Vercel.
10. **Zero Secrets in Code or Repositories**: Credentials, tokens, and database passwords must never be committed or logged.

11. **Canonical Shipment Classifier & 7 Lifecycle States**: Shiprocket tracking events must be strictly classified into 7 mutually exclusive canonical states:
   - `DELIVERED`: Terminal completed forward delivery (Code 7).
   - `FINAL_RTO`: Terminal completed return to origin (Code 10 / RTO Delivered).
   - `ACTIVE_NDR`: Forward customer delivery attempt failed (`UNDELIVERED`, `NDR`). Never RTO! Participates in expected forward rate.
   - `NEW`: Open pre-dispatch orders (Codes 1, 2, 3, 4, 5, 23, 24, 25, Awaiting Dispatch, Manifest). Excluded from delivery rate denominator.
   - `IN_TRANSIT`: In-flight forward shipments. Forward transit is excluded from the delivery rate denominator; active return-leg shipments are counted as RTO for that rate while remaining physically in progress.
   - `CANCELLED`: Genuine order cancellations. Excluded from delivery rate denominator.
   - `EXCEPTION`: Lost, Damaged, Disposed Off (Code 21, 22). Excluded from delivery rate denominator.
   - `UNKNOWN`: Explicit unmapped fallback (must not silently enter calculation).
12. **Realized, Expected, and Blended Delivery Rate Formulas**:
   - **Delivery Rate**: Computed as $\text{Delivered} / (\text{Delivered} + \text{Active RTO} + \text{Final RTO})$. Active returns are failed forward deliveries, not physically completed returns.
   - **Dynamic Rolling 30-Day NDR Recovery ($r_{\text{ndr}}$)**: Dynamically calculated from forward NDR cases within the rolling 30-day window that reached terminal resolution: $\text{Recovered Deliveries} / (\text{Recovered Deliveries} + \text{Resolved Final RTO})$. Unresolved in-flight NDR cases are excluded from the recovery denominator. If sample is empty, surfaces `INSUFFICIENT DATA` without fabricating arbitrary percentages.
   - **Mode-Specific Expected Delivery Rate**:
     $$\text{Expected Rate}_{\text{mode}} = \frac{D_{\text{mode}} + (r_{\text{ndr}} \cdot N_{\text{mode}})}{D_{\text{mode}} + R_{\text{mode}} + N_{\text{mode}}} \times 100\%$$
   - **Order-Weighted Blended Delivery Rate**:
     $$\text{Blended Rate} = \frac{\text{Expected COD Delivered} + \text{Expected Prepaid Delivered}}{\text{Eligible COD Orders} + \text{Eligible Prepaid Orders}} \times 100\%$$
13. **Logistics SKU Grain for Shared Multi-Variants**: Multi-variant Shopify products that share the same merchant SKU (e.g. S336 Black and Pink) represent a single physical logistics entity and must be modeled as ONE row at the distinct logistics SKU grain in the Delivery Rate Engine. All associated Shopify variants consume that single shared delivery rate.
14. **NDR Analytical Outcome, Dynamic Range Ownership & Historical As-Of Safety**:
   - **Dynamic Date-Range Ownership**: The Delivery Rate page date picker is the single source of truth for both Delivery Rate calculations and NDR Recovery metrics. The NDR calculation dynamically accepts `preset`, `startDate`, `endDate`, `timezone`, and `rangeLabel` (e.g. `LAST 7 DAYS`, `LAST 30 DAYS`, `THIS MONTH`, `MAXIMUM`, `DD MMM – DD MMM`).
   - **Maximum Range Semantics**: When "Maximum" is selected, LOOMA evaluates all verified Shiprocket history currently available for the tenant, returning explicit boundary metadata (`availableFrom`, `availableTo`, `sourceCoverage: "100% of locally synced Shiprocket AWBs"`).
   - **Strict Event Chronology & As-Of Safety**: `NDR_DELIVERED` strictly requires $\text{first\_forward\_ndr\_at} < \text{delivered\_at}$ (strictly earlier). Equal timestamps ($\text{first\_ndr} == \text{delivered}$) are rejected. Historical snapshot evaluations evaluate tracking events strictly known as of the cutoff timestamp without future-event lookahead bias.
   - **NDR Recovery Analytics**: Evaluates forward delivery attempt success. An NDR shipment is classified as **Failed / Non-Recovered** the moment it enters a genuine RTO lifecycle (`RTO_INITIATED`, `RTO_REQUESTED`, `RTO_IN_TRANSIT`, `RTO_OFD`, `RTO_LOCK`, `RTO_NDR`, `RTO_DELIVERED`) because forward delivery has permanently ended. Evaluated denominator = $\text{Recovered Delivered} + \text{Failed RTO Lifecycle}$. Active forward NDRs awaiting re-attempt remain unresolved and participate in expected delivery rate modeling.
   - **Delivery Boost Dataset Isolation**: Shiprocket NDR Delivery Report metrics and Delivery Boost operational tabs (e.g. Unsuccessful, Delivered, RTO, Shipments Delivered) represent distinct datasets. Delivery Boost is an automated communication/intervention workflow product tracking orders subjected to IVR/WhatsApp customer escalation, whereas the canonical NDR Delivery Report measures genuine logistics forward delivery attempt failures. Delivery Boost counts must NEVER be fed into the canonical NDR Recovery formula.
   - **Financial Ledger & Live Actuals**: Follows strict physical accounting truth. Return inventory restock and final return freight settlement occur strictly upon terminal `FINAL_RTO` (`RTO_DELIVERED`). Active in-transit RTO packages remain WIP until physically received.

15. **Universal Multi-Tenant Logistics Connection Scope System**:
   - **Canonical Boundary Rule**: A Shiprocket record belongs to a LOOMA tenant's logistics analytics IF AND ONLY IF it matches the tenant's saved logistics scope.
   - **Hierarchy**: `tenant_id` $\rightarrow$ `provider` (`shiprocket`) $\rightarrow$ `channel_id` (enabled) $\rightarrow$ `pickup_location_ids` (`null` = all, or array of specific location IDs).
   - **Pre-Analytics Filtering**: Scope is enforced *before* analytics in all database queries and pipeline aggregations (Delivery Rates, NDR Recovery, Fulfillment Pipeline, and P&L).
   - **Zero Brand Hardcoding**: No hardcoded store names, channel IDs, or pickup locations in universal code paths. Channels and pickup locations are dynamically discovered at runtime via provider APIs (`/channels`, `/settings/company/pickup`).
   - **Fail-Closed Security**: If a tenant has no channels configured or empty scope, scope resolves to 0 analytics scope (nothing is included).
   - **Durable Non-Destructive Raw Ledger**: Scope changes never delete or mutate raw records in `shiprocket_ledger`. Analytics filters on the fly adhering to the active tenant scope.
16. **Dual-Grain Operational Pipeline & Operational Preset Semantics**:
   - **Dual Grain Separation**: Provider/Shipment Grain (`getShiprocketOperationalSnapshot`) tracks courier-level parcels and statuses directly from Shiprocket REST API with full pagination. Commercial Order Grain (`getAllProductDeliveryRates`) tracks distinct Shopify commercial orders with 1:1 order-level fulfillment status. Both grains coexist and must never be conflated.
   - **Rolling Operational Presets Include Today**: For operational logistics workflows (`Last 7 Days`, `Last 30 Days`, `Last 90 Days`), date resolution defaults `includeToday = true` under `Asia/Kolkata` timezone so that incoming NEW pre-dispatch orders and live updates are immediately accounted for in operational pipelines.
   - **Operational Pipeline Sum Invariant**: Total displayed operational orders strictly equals $\text{Unfulfilled} + \text{In Transit} + \text{NDR} + \text{Delivered} + \text{RTO} + \text{Exception}$. Cancelled and Unknown data health orders are segregated with $\text{Displayed} + \text{Cancelled} + \text{Unknown} \equiv \text{All Commercial Orders}$ proven across all date ranges.

17. **Canonical LOOMA UI/UX & Design System Standards**:
   - **Dual-Theme Design Tokens**:
     - Dark Mode: True OLED Black (`--app-bg: #000000`, `--surface: #09090B`, `--surface-subtle: #141417`, `--border: #27272A`, `--text-primary: #FAFAFA`).
     - Light Mode: Executive Slate (`--app-bg: #F8FAFC`, `--surface: #FFFFFF`, `--surface-subtle: #F1F5F9`, `--border: #E2E8F0`, `--text-primary: #0F172A`).
   - **Typography Architecture**:
     - Display / Executive Headings: `@fontsource/plus-jakarta-sans` / `@fontsource/inter` (`font-display font-extrabold tracking-tight`).
     - Standard Body & UI Controls: `@fontsource/inter` (`font-sans font-medium text-xs` / `text-sm` with `-0.011em` tracking).
     - Financial & Numerical Metrics: High-Contrast Monospace (`font-mono font-extrabold text-sm` / `text-base` / `text-3xl`).
   - **Apple Design & Fluid Physical Motion Standards (Emil Kowalski HIG)**:
     - **Instant Pointer-Down Response**: Zero-latency tactile feedback on press (`active:scale-[0.98] transition-transform duration-100 ease-out`).
     - **Interruptible Transitions**: Never lock out user input during transitions; animations start from the live presentation value and are smoothly reversible.
     - **Critically Damped Spring Physics**: Damping ratio 1.0 (smooth, zero bounce) for sheets, drawers, tabs, and popovers; damping 0.8 with bounce strictly reserved for momentum drag-releases or flicks.
     - **Origin-Anchored Spatial Consistency**: Menus, popovers, and modals expand from and return to their trigger element origin with symmetric enter/exit paths.
     - **Translucent Materials & Depth**: Smooth backdrop blur materials (`backdrop-blur-md`, `backdrop-blur-xl`) with dual-theme hairline borders (`border-white/10` / `border-black/5`).
   - **Fulfillment Pipeline 6-Category Palette**:
     - `1. Unfulfilled`: Slate / Blue-Grey (`bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20`).
     - `2. In Transit`: Vibrant Forward Blue (`bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20`).
     - `3. NDR`: Warning Amber (`bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20`).
     - `4. Delivered`: Terminal Success Emerald (`bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20`).
     - `5. RTO`: Terminal Return Rose (`bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20`).
     - `6. Cancelled`: Neutral Muted Zinc (`bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border-zinc-500/20`).
   - **Zero-Truncation Policy & Layout Matrix**:
     - Never compress 6 metrics into a single tight column causing text ellipses (`..`).
     - Always use a spacious **3-column × 2-row layout** (`grid grid-cols-3 gap-2`) with `whitespace-nowrap` for cards, table cells, and summary footers.
   - **Directional Trend Indicators**:
     - Month-over-Month (MoM) delivery rate velocity must be shown with high-contrast pills: `▲ +X.X%` (emerald), `▼ -X.X%` (rose), `0.0%` (zinc), or `—` (no prior baseline).
   - **Provider-Agnostic Source Tagging**:
     - Universal KPI cards and tables must use platform-level source descriptors (`Source: Fulfillment Truth`) rather than hardcoded aggregator brand names.

---

## 18. Known Architectural Risks & Technical Debt

### Risk 1: Multi-Store Fulfillment Scope Filtering
- **Status**: Resolved via Universal Multi-Tenant Logistics Connection Scope System (`logisticsScopeService.js`, `logistics_connections`, `logistics_scope_channels`, `logistics_scope_pickup_locations`).
- **Impact**: All shipments are strictly scoped by dynamic channel selection and optional per-channel pickup restrictions.

### Risk 2: Legacy Single-Tenant Settings Store
- **Status**: Hybrid tenant key prefixing (`tenantId:key`) in `settings` table with relational tables (`logistics_scope_channels`, `logistics_scope_pickup_locations`).
- **Impact**: Tenant-isolated relational tables prioritized; settings cached for rapid read fallback.

---

## 19. Architecture Change Log

- **2026-12-24** — Accounting corrections: daily P&L days are calculated from their own facts; returned prepaid orders keep their product cost; product-filtered reports scope ad spend; ad break-even comes from the projected P&L; delivery and RTO rates use delivered ÷ (delivered + active and completed RTO) on every fulfillment view; Shiprocket-only freight projections charge each order once and ignore unpriced parcels; scheduled product costs start on their effective date.
- **2026-12-23** — Added an independent daily P&L chart. Daily amounts allocate the selected-range ledger using activity weights and reconcile to available period totals; the chart is explicitly not a standalone settled daily ledger. Missing evidence remains unavailable.
- **2026-12-20** — Lorrigo order reads page by `totalPages` and must match the provider `total`. Manual Sync re-reads the selected range from each connected provider and verifies provider totals against records read and stored. Provider NDR Recovery uses a recorded failed attempt when event times are unavailable.
- **2026-12-16** — CM3 deducts Marketing Cost Rules charged as a percentage of delivered order value (projected delivered sales in Projected; confirmed delivered sales in Live Actuals).
- **2026-12-16** — P&L portfolio overhead includes product-assigned manual costs once; product-filtered P&L excludes shared portfolio overhead and includes only costs assigned to that product's SKU. Overheads include GST that cannot be claimed as input credit.
- **2026-12-16** — Delivery-rate reports and their projected-rate consumers count active RTOs as failed forward deliveries alongside completed RTOs. Physical return completion and Live Actuals remain separate. Existing frozen Shiprocket snapshots are not rewritten.

- **2026-12-12** — Superseded Option B (2026-09-07). Both P&L engines recognize revenue ex-GST at the product slab, deduct Meta spend including 18% GST, deduct courier cost before verified courier GST, and no longer subtract net GST payable from ex-GST profit. Shopify refunds are ingested per order line (`shopify_orders.refunded_amount`) and reduce delivered and net sales once; a COD RTO already reversed is not reduced again. Missing fee rates, delivery fallbacks and freight averages remain `null` instead of borrowed constants. Order lines resolve to catalog products by Shopify variant before SKU.

- **2026-12-11** — The P&L displays the calculated Meta GST estimate separately from statutory credit and no longer calculates GST on tax-inclusive ad spend.

- **2026-12-11** — Shopify catalog sync records the merchant storefront product address. Meta sync stores verified product IDs per ad and spend date independently of legacy naming rules. The combined P&L uses those links for product advertising costs and retains unmatched spend in the workspace total.

- **2026-12-11** — Projected courier charges now use one charge per Shopify order in the combined workflow. A shared basket uses the historical workspace rate, and product filtering retains only its quantity-weighted share of the order cost.

- **2026-12-11** — Added Shopify fulfillment tracking and corroborated order-detail matching for scoped Lorrigo parcels. Projected P&L now estimates delivery from linked historical outcomes and courier spend from verified past shipping charges. Posted actuals and itemized courier GST retain their own evidence requirements.

- **2026-12-11** — Restored the Live dashboard navigation on Test and confined the courier selector to Fulfillment. Documented when activity from a second provider enters the P&L and how existing Shiprocket reports behave when Lorrigo has no activity in the selected view.

- **2026-11-29** — Shiprocket Live Actuals use signed, dated shipment adjustments already stored for the workspace. Keep gross wallet deductions independent of tax evidence. Shipment sync no longer substitutes a forward rate for missing return freight or treats a benchmark as an actual charge.

- **2026-11-29** — Fulfillment and business P&L display a separate Lorrigo estimate for scoped parcels with an AWB, excluding cancellations. The lookup uses the merchant’s current serviceability rates, recorded dimensions, route, payment mode and exact booked service. The booking quote includes COD where applicable. Completed RTO adds the quoted return component. Unknowns and failed lookups reduce the displayed parcel coverage. A subtotal of known quotes cannot establish a settled cost, product allocation or tax credit. Lookups use the reporting workspace’s connection and require no file uploads.

- **2026-11-29**: Added Lorrigo and Fulfillment Overview to cost rule previews using scoped parcel evidence and independent billed-freight coverage.

- **2026-11-29** — Recorded the API-only source requirement for Lorrigo actual freight, seller-wallet cross-check and evidence limits of booking, cancellation and tracking responses.

- **2026-11-29**: Monthly delivery history and dual-ledger reports now apply provider-aware product evidence. Legacy ledger reads use the authenticated workspace throughout.

- **2026-11-29**: Combined settlement now uses verified parcel product quantities to recognize delivered sales and returned costs. Single-provider Shiprocket settlement keeps its existing calculation path.

- **2026-11-29**: Projected P&L now requires scoped delivery evidence for workspaces using non-Shiprocket fulfillment and reports missing delivery and freight inputs separately from recorded actuals. Shiprocket-only calculations retain their original assumptions.

- **2026-11-29**: Combined fulfillment keeps unique parcel outcomes and linked commerce order outcomes separate. Shopify joins require storefront evidence, while unverified provider charges remain pending after parcel deduplication.

- **2026-11-29**: Delivery Rates and fulfillment metrics now use the selected fulfillment cohort. Connected-provider coverage travels with operational reports, and unverified freight keeps cost-dependent financial metrics pending.

- **2026-11-29**: Added provider selection and scoped Lorrigo order reads to Fulfillment Truth. Existing Shiprocket ledgers remain the Shiprocket-only input, and Lorrigo's account feed is the source of Lorrigo fulfillment facts.
- **2026-11-26**: Completed True Multi-Tenant 1-Click API Connections & Native Mobile Shell: Removed all `buddhaji` `.env` connection fallbacks from `connectionManager.js` (zero hardcoded brand credentials), added Shopify OAuth HMAC verification and strict `tenantId` state validation, upgraded Meta Ads OAuth to v20.0 with `/me/businesses` discovery and 60-day long-lived token exchange, added dynamic `APP_URL`/accent color support (`looma_accent_color`), and introduced `MobileBottomNav.jsx` + `AdCanvasStudioView.jsx` (`/ad-canvas`).
- **2026-11-05**: Formalized Universal Multi-Tenant Integration Connectors Architecture: Eliminated hardcoded reference tenant (`buddhaji`) and environment variable fallbacks across all ingestion engines (`shopifyService.js`, `shiprocketDirectService.js`, `metaAdsService.js`), strictly restricting `process.env` fallback to local development when `tenantId === 'buddhaji'`. Upgraded `shiprocketDirectService` with per-tenant AES-256-GCM decrypted token resolution and partitioned cache keys (`${tenantId}:${email}`). Exposed full direct integration management across `SystemSettingsView.jsx` ("Integrations & APIs" tab embedding `ConnectionsView`), `SettingsModal.jsx` (direct Connect, Configure, and Disconnect actions with live testing), and `ChannelsView.jsx` (disconnection warning callouts with direct connection launchers).
- **2026-09-07**: Formalized Solution A (Actual Dispatch-Date Shipping & Product AWB Apportionment for Live Actuals P&L): Standardized that in Live Actuals P&L, Courier & Shipping expenses are recognized on the authentic physical dispatch date (`awb_assign_date` or manifest date) rather than order placement cohort date. When filtering by date (such as "Today"), the ledger captures all shipments handed over to couriers during that window (e.g. 50 shipments = ₹3,245.00 on 2026-09-07), correctly aligning with courier passbook debits. Enforced unit-proportional line-item allocation ($\text{fraction}_i = q_i / \sum q_j$) for multi-product orders by looking up Shopify order lines, guaranteeing that product-level shipping charges identically equal portfolio shipping down to the paisa ($\sum \text{Product Shipping} \equiv \text{Portfolio Shipping}$ with ₹0.00 difference). Projected P&L remains the forward-looking cohort unit-economics model using historical store averages.
- **2026-09-07**: Formalized Option B (Tax-Inclusive / Gross Cash Revenue) & Repaired Historical Inventory COGS: Standardized that both Projected P&L and Live Actuals recognize customer-paid Shopify sales revenue directly ($\text{Delivered Sales} = \text{Customer-Paid GMV}$), without deducting product-level 5% sales tax from the top line (retaining deductions strictly for Meta 18% statutory GST and courier logistics GST). Corrected legacy bulk-update errors in `product_cost_history` where 52 SKUs had erroneously recorded `0` landed costs during historical intervals, restoring authentic manufacturing baselines (e.g. S256 Gyro Ball = ₹248). On closed mature periods (such as July 2026), Projected P&L (+₹981 profit, 0.2% margin) and Live Actuals (+₹1,919 profit, 0.2% margin) achieved exact economic convergence.
- **2026-09-07**: Formalized Universal 18% Statutory GST on Performance Ad Spend: Standardized that all Meta performance advertising deductions in both Projected P&L and Live Actuals P&L (portfolio aggregations, product scoreboards, waterfall deductions, and unit economics modals) account for the non-negotiable 18% statutory GST on ad spend ($\text{Total Ad Spend} = \text{Base Spend} \times 1.18 = \text{Base Spend} + \text{Ad GST}$). Established transparent dual reporting exposing base ad spend, ad GST, and total billed ad spend, alongside both Net/Placed ROAS and Base ROAS across all intelligence engines and UI presentations.
- **2026-09-07**: Formalized Live Actuals Shopify Sales Recognition & Operational Transaction Ledger: Established that in Live Actuals, Sales occurs when an order is received in Shopify (`grossPlacedGmv`), regardless of whether it is unmanifested, in-transit, or delivered. Subtracted deductions for orders marked terminal RTO as revenue reversals ($\text{Net Sales} = \text{Shopify Gross Sales} - \text{RTO Returns Reversals}$). In-transit orders are tracked within Net Sales as active floating pipeline (WIP). Landed COGS is evaluated on placed units with Restocked RTO units credited back. Over short intervals (e.g. daily), Live Actuals reflects open/unclosed real-time operations, and over matured intervals (30–60+ days) settles into 100% closed economic truth.
- **2026-09-06**: Formalized Dynamic Order-Level AWB Shipping Calculation & Unit-Proportional Line Apportionment: Established that shipping freight and carrier deductions (forward freight, RTO return freight, courier GST, COD fees, and late-arriving weight discrepancies) are evaluated strictly at the order/AWB grain and apportioned unit-proportionally to each item in multi-line orders ($\text{fraction}_i = q_i / \sum q_j$). Late debits and adjustments on AWBs from `shiprocket_passbook` are dynamically incorporated into SKU costs, maintaining 100% mathematical reconciliation ($\sum \text{Product Shipping} \equiv \text{Portfolio Shipping}$).
- **2026-09-06**: Formalized Shiprocket API Dynamic Freight Integration & Frozen Header/Footer Scoreboard UI: Standardized that shipping freight in both Projected P&L and Cash Realized models is derived directly from authentic Shiprocket ledger billing deductions (`pf.shippingFreight` / `shiprocket_ledger.total_deductions`) with zero synthetic projection or hardcoded rates; established sticky frozen table headers and sticky aggregate totals footers with internal table scrolling (`max-h-[560px] overflow-y-auto`) for high-density financial scoreboards.
- **2026-09-05**: Formalized Multi-Tenant Role-Based Access Control (RBAC) & Team Invitations Architecture: Implemented three canonical roles (`admin`, `manager`, `basic_access`), last-admin demotion/removal protection, self-removal guard, 7-day cryptographic invite tokens via `team_invitations`, automated acceptance on user login, public token verification, and dedicated Team & Access workspace UI.
- **2026-09-02**: Integrated Apple Design & Fluid Physical Motion Standards (Emil Kowalski HIG): Installed `.agents/skills/apple-design/SKILL.md`, established zero-latency pointerdown tactile feedback (`active:scale-[0.98]`), interruptible spring transitions (damping 1.0 critically damped defaults, damping 0.8 momentum flicks), origin-anchored popover/modal geometry, translucent frosted materials, and executive typography with Plus Jakarta Sans & Inter.
- **2026-09-02**: Formalized Canonical LOOMA UI/UX & Design System Standards: Standardized dual-theme design tokens, typography rules, canonical 6-category color palette, zero-truncation $3 \times 2$ matrix layout rule, directional MoM trend indicators, and universal provider-agnostic source labeling (`Source: Fulfillment Truth`).
- **2026-09-02**: Formalized Canonical 6-Category Fulfillment Pipeline Architecture and Order-Level Prioritized Tracking Resolution: Segregated all Shiprocket operational statuses and API numeric codes into 6 canonical categories (`1. Unfulfilled`, `2. Cancelled`, `3. In Transit`, `4. NDR`, `5. RTO`, `6. Delivered`), enforced order-level deduplication prioritizing real carrier tracking AWBs over pre-dispatch placeholders, and integrated an in-app interactive Category Guide Modal mapping every Shiprocket status code.
- **2026-08-28**: Formalized Dual-Grain Operational Pipeline and Standardized Operational Preset Semantics: separated provider-grain live extraction (`getShiprocketOperationalSnapshot`) from commercial order-grain delivery analytics (`getAllProductDeliveryRates`), established `includeToday = true` under `Asia/Kolkata` timezone for rolling presets, standardized the operational pipeline sum invariant ($\text{Unfulfilled} + \text{Transit} + \text{NDR} + \text{Delivered} + \text{RTO} + \text{Exception} = \text{Displayed Total}$), and registered 3 logistics scope tables in canonical schema.
- **2026-08-27**: Built Universal Multi-Tenant Logistics Connection Scope System for Shiprocket: Generic database schema (`logistics_connections`, `logistics_scope_channels`, `logistics_scope_pickup_locations`), live dynamic API discovery, per-channel pickup location restrictions, pre-analytics fail-closed boundary filtering, live scope impact preview, non-destructive ledger persistence, and interactive scope configuration UI.
- **2026-08-26**: Formalized 100% source-derived automatic Delivery Rate Engine rule: eliminated all manual delivery-rate overrides and arbitrary fallbacks, requiring canonical rates to be computed strictly from observed and expected terminal fulfillment outcomes, with null / "No Data" when denominator is zero.
- **2026-08-26**: Formalized Dynamic Date-Range-Aware NDR Recovery, single date-range ownership from Delivery Rate page, Maximum available verified history boundaries, and strict Historical As-Of evaluation without future lookahead.
- **2026-08-26**: Formalized strict event chronology ($\text{first\_forward\_ndr\_at} < \text{delivered\_at}$) and strict assigned-date cohort boundaries for Shiprocket NDR Recovery Analytics.
- **2026-08-26**: Formalized distinction between NDR Recovery Analytics (RTO lifecycle initiation = Failed NDR attempt) and Accounting Terminal Truth (`FINAL_RTO` terminal receipt).
- **2026-08-26**: Formalized 7 canonical Shiprocket shipment status states (`DELIVERED`, `FINAL_RTO`, `ACTIVE_NDR`, `NEW`, `IN_TRANSIT`, `CANCELLED`, `EXCEPTION`), established rolling 30-day dynamic NDR recovery calculation, order-weighted blended rate, and single logistics SKU grain for shared multi-variants.
- **2026-08-25**: Implemented True OLED Black (`#000000`) theme architecture across frontend design tokens.
- **2026-08-25**: Enforced effective-dated GST slab versioning in `product_cost_history` alongside Landed COGS.
- **2026-08-25**: Established canonical Product Identity model prioritizing `shopify_variant_id` and dropping global SKU uniqueness.
- **2026-08-25**: Implemented dynamic `financial_cost_rules` engine for configurable payment gateway and platform fees.
