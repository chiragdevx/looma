# LOOMA Project Handoff

> **Continuation Document for AI Assistants and Engineers**  
> *Last Updated: August 2026*

---

## 1. Product Identity

- **Product Name**: **LOOMA** (Spelling: `L-O-O-M-A`)
- **Parent Brand**: **Green Pixxel** (Spelling: `G-r-e-e-n  P-i-x-x-e-l`)
- **Connected Tenant / Commerce Store**: **Buddhaji** (Private D2C Brand)
- **Role Distinction**: LOOMA is the multi-channel commerce intelligence and financial ledger software platform; Buddhaji is the active client/store tenant.

---

## 2. Production Architecture

### Tech Stack
- **Frontend**: React 18 (Vite SPA) + Tailwind CSS + Lucide Icons + Recharts
- **Backend API**: Node.js Express server running as Serverless Functions on Vercel (`api/index.js` -> `server/index.js`)
- **Database**: Neon Serverless PostgreSQL (via `pg` connection pool with SSL) with an SQLite fallback for local offline testing
- **Hosting & Deployment**: Vercel Production (`https://temporary-swift-lagoon-8cc3vi5.vercel.app`)

### Integration Architecture
1. **Shopify**: REST & GraphQL Admin API / DB ingestion. Ingests orders, line-item quantities, financial status, customer locations, products, and variant pricing.
2. **Shiprocket**: REST Direct API integration. Ingests all account shipments, AWBs, courier deduction breakdowns (forward freight, RTO freight, courier GST, COD fees), real-time delivery statuses, and channel/pickup metadata.
3. **Meta Ads**: Graph API Marketing Insights. Ingests daily base ad spend, impressions, clicks, purchases, campaign names, and ad set names.
4. **Authentication**: Google OAuth 2.0 Token Verification (`google-auth-library`) with secure HttpOnly SameSite JWT session cookies (`buddhaji_session`) and mandatory production email allowlist.

### Environment Variable Names (Keys Only — Never Secret Values)
- `DATABASE_URL` / `POSTGRES_URL` (Neon PostgreSQL connection string)
- `SESSION_SECRET` / `JWT_SECRET` (JWT signing secret for private sessions)
- `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` (Google OAuth Client ID)
- `ALLOWED_EMAILS` (Comma-delimited allowlist of authorized administrator emails)
- `ENABLE_DEV_AUTH_BYPASS` (Boolean flag for local development bypass only)
- `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` (Direct Shiprocket integration credentials)
- `META_ACCESS_TOKEN` / `META_AD_ACCOUNT_ID` (Meta Marketing API credentials)
- `SHOPIFY_STORE_DOMAIN` / `SHOPIFY_ACCESS_TOKEN` (Shopify Admin API credentials)
- `MCP_ENDPOINT` (Multi-channel pipeline sync webhook endpoint)

---

## 3. Canonical Data Contracts

Every metric in LOOMA follows strict source-of-truth ownership:

| Domain | Canonical Source | Rules & Guarantees |
|---|---|---|
| **Orders & Commerce** | **Shopify** | Canonical source for placed orders, order lines, units, gross GMV, and product pricing. |
| **Logistics & Fulfillment** | **Shiprocket** | Canonical source for delivery outcomes (`DELIVERED`, `IN_TRANSIT`, `NDR`, `AWAITING_DISPATCH`, `RTO`), distinct AWBs, courier base freight, and courier GST. |
| **Payment Classification** | **Shiprocket** (Primary) / Shopify (Fallback) | Original `payment_mode` from Shiprocket is immutable (an order classified as COD remains COD historically, regardless of subsequent delivery remittance). |
| **Marketing & Ads** | **Meta Ads API** | Canonical source for base ad spend and driver SKU attribution rules. |
| **Forbidden Heuristic** | **Meta Purchase Counts** | **NEVER** use Meta pixel purchase counts for revenue, order counts, or Blended CPP. Meta pixels suffer from duplicate events and attribution drift. |

### Fundamental Entity Distinctions
- **Order**: A distinct commercial transaction (`COUNT(DISTINCT shopify_order_id)`).
- **Order Line**: A distinct SKU entry within an order (Shopify stores line items per row).
- **Unit**: Physical item quantity (`SUM(quantity)` across line items).
- **Shipment**: A fulfillment package generated in Shiprocket.
- **AWB**: Air Waybill tracking identifier assigned by courier partner.

---

## 4. Shiprocket Store Data Scope

Multi-store Shiprocket accounts mix shipments across different Shopify channels and custom manual orders. LOOMA enforces a strict, configurable Store Scope engine:

### Architecture
- Evaluated via `isShipmentInStoreScope(shipment, scope)` in `server/services/shiprocketDirectService.js`.
- Saved dynamically in Neon PostgreSQL `settings` under key `shiprocket_store_data_scope`.

### Channel Qualification Rules
1. **Dedicated Channels (e.g. `Buddhaji (Shopify_9)`)**: `matchRequirement: 'CHANNEL_ONLY'`. All orders qualifying under this channel belong to Buddhaji.
2. **Mixed Channels (e.g. `CUSTOM`, `WhatsApp`)**: `matchRequirement: 'CHANNEL_AND_PICKUP'`. Orders qualify **only** if both the channel ID matches AND the pickup location / address matches Buddhaji's configured warehouse.
3. **Foreign Rows**: Any shipment from other Shopify channels or mismatched pickup locations is strictly excluded.

### Unified Scope Propagation
The scope predicate is evaluated centrally in `intelligenceReadService.js` and reused identically across:
- Overview / Command Center
- Shiprocket Logistics Intelligence
- P&L Financial Dual-Ledger
- Product 360° and Diagnostics

---

## 5. P&L Financial Intelligence Contracts

### Modes
- **Projected (Default)**: Accrual/predictive financial model incorporating realized deliveries + probability-weighted in-transit outcomes + historical baseline delivery rates.
- **Realized (Settled)**: Confirmed cashflow economics only. Reflects confirmed delivered revenue, confirmed courier deductions, and realized COGS.
- **Compare / Split**: Side-by-side variance analysis showing Delta between Realized and Projected.

### Core Mathematical Formulas
- **Terminal Delivery Rate**: `Delivered / (Delivered + Final RTO)` (Excludes active in-transit and awaiting dispatch from denominator).
- **Base Net Revenue**: `Gross Delivered Revenue / (1 + Product GST Slab)`
- **Output GST**: `Gross Delivered Revenue - Base Net Revenue`
- **Eligible Input Tax Credit (ITC)**: `COGS ITC + Courier Base ITC (18%) + PG Fee ITC (18%) + Checkout Fee ITC (18%) + Meta Spend ITC (18%)`
- **Net GST Payable**: `MAX(0, Output GST - Total Eligible ITC)`
- **Net Profit After Tax (PAT)**: `Base Net Revenue - (Realized COGS + Base Shipping + Base PG Fees + Base Checkout Fees + Attributed Meta Base Spend + Net GST Payable)`
- **Blended CPP**: `Attributed Meta Base Spend / Distinct Shopify Placed Orders` (Direct Meta API only).
- **Meta Spend COD/Prepaid Split**: Proportional by placed order count:
  $$\text{COD Spend} = \text{Product Meta Spend} \times \frac{\text{COD Orders}}{\text{Total Product Orders}}$$
  $$\text{Prepaid Spend} = \text{Product Meta Spend} - \text{COD Spend}$$
  Enforces exact identity: $\text{COD Spend} + \text{Prepaid Spend} = \text{Product Attributed Spend}$.

### Financial Configuration Safety
- No silent zero COGS or GST slabs. If a product lacks Landed COGS or GST slab configuration, its status displays `Configuration Required` and Net PAT reflects only verified products.

---

## 6. Routing & UI Architecture

- **URL-Based Workspace Routing**: Native synchronization with `window.history` (`pushState`, `replaceState`, `popstate`).
  - `/overview` → Executive Command Center
  - `/pnl` → P&L Financial Intelligence
  - `/shopify` → Shopify Intelligence
  - `/products` → Product Catalog
  - `/shiprocket` → Shiprocket Intelligence
  - `/marketing` / `/ads` → Ads Intelligence
  - `/product-360` → Product 360°
  - `/settled-projected` → Settled vs Projected Dual-Ledger
  - `/system-catalog` / `/catalog` → Catalog & Meta Rules
  - `/system-settings` / `/settings` → System Settings
- **State Preservation**: Page reload preserves the active workspace, date range preset, custom date bounds, and selected product SKU.
- **Browser History**: Browser Back and Forward buttons navigate seamlessly between workspaces.
- **Header & Navigation**:
  - Global searchable Product Selector with Active vs Other catalog categorization.
  - Interactive Date Range picker with Kolkata timezone awareness.
  - Account Avatar dropdown with profile info and sign-out.
  - Duplicate sync button removed from top header (retained in sidebar footer).

---

## 7. Key Files Directory

| Path | Purpose |
|---|---|
| `client/src/App.jsx` | Main React application canvas, auth initialization, modal management |
| `client/src/context/GlobalFilterContext.jsx` | Central state management, URL routing sync, timezone date resolvers |
| `client/src/components/Sidebar.jsx` | Left navigation sidebar with LOOMA branding and channel sync trigger |
| `client/src/components/GlobalHeader.jsx` | Top header with product selector, date picker, and user profile dropdown |
| `client/src/components/ProductSelector.jsx` | Searchable combobox scoping metrics by product |
| `client/src/components/views/CommandCenterView.jsx` | Executive Command Center overview, KPI strips, profit waterfall |
| `client/src/components/views/PnLIntelligenceView.jsx` | P&L Financial Intelligence container and mode switcher |
| `client/src/components/MasterSheetGrid.jsx` | High-density financial ledger grid with parent-child row hierarchies |
| `client/src/components/views/ShiprocketIntelligenceView.jsx` | Dedicated Shiprocket logistics analysis and Shopify reconciliation |
| `server/services/intelligenceReadService.js` | Unified canonical read model across Shopify, Shiprocket, and Meta |
| `server/services/projectionEngine.js` | Dual-ledger financial engine (Settled vs Projected vs Split) |
| `server/services/shiprocketDirectService.js` | Shiprocket API client, Store Scope predicate, live direct audits |
| `server/services/metaAdsService.js` | Meta Ads attribution engine and rule-based driver SKU matching |
| `server/services/costHistoryService.js` | Effective-dated Landed COGS history and version resolution |
| `server/db/database.js` | Neon PostgreSQL connection pool and universal query abstraction |
| `server/routes/intelligence.js` | REST API routes for analytics, diagnostics, and deep audits |
| `server/routes/ledger.js` | REST API routes for P&L dual-ledger rows and summaries |
| `vercel.json` | Vercel Serverless routing and SPA fallback rewrite configuration |

---

## 8. Production Verification

- **Production URL**: `https://temporary-swift-lagoon-8cc3vi5.vercel.app`
- **Git Branch**: `main`
- **Latest Commit**: `e50026ced86aeca328f8bb7a66f9c14433f4517a`
- **Clean Working Tree**: Verified (`nothing to commit, working tree clean`).
- **Live Verifications Passed**:
  - Direct URL loading on `/overview` and `/pnl`
  - Page refresh on `/pnl` persists `/pnl`
  - Browser Back navigation functions across history stack
  - LOOMA branding rendering across all views

---

## 9. Known Remaining Work & Next Milestones

1. **User Visual Sign-Off**: Confirm all product-level numbers in P&L match user expectations for custom date ranges.
2. **COD Remittance Settlement API**: If Shiprocket exposes automated bank remittance settlement endpoints in the future, integrate them into the `Actual COD Remitted` card (currently displays honest "Data unavailable" pending API).
3. **Multi-Store Tenant Management**: Expand UI to support switching between multiple store configurations beyond Buddhaji.

---

## 10. Safety Rules for Continuation

> [!CAUTION]
> **Strict Engineering Guidelines — Read Before Modifying Code**

1. **NEVER Print Secrets**: Do not log or display JWT secrets, database connection strings, API tokens, or audit keys.
2. **NEVER Reset Neon Database**: Production Neon DB stores live operational history, cost version baselines, and catalog settings. Do not execute destructive `DROP TABLE` or broad `TRUNCATE` queries.
3. **NEVER Create a New Vercel Project**: All deployments must target the existing Vercel project `temporary-swift-lagoon-8cc3vi5`.
4. **NEVER Rebuild from Scratch**: Extend and refine the existing architecture.
5. **NEVER Use Meta Pixel Purchases as Canonical Truth**: Placed orders and revenue must strictly originate from Shopify.
6. **Preserve Scope Predicate**: Any new logistics or revenue queries must use `isShipmentInStoreScope(shipment, scope)` to prevent multi-store data pollution.
