# P&L Source-of-Truth Lock & Effective-Dated Product Cost History Walkthrough

## Summary of Completed Hardening

We have established and locked the permanent financial data contract for Buddhaji and implemented effective-dated historical product cost versioning (`product_cost_history`).

---

## 1. Permanent P&L Source-of-Truth Rules Enforced

| P&L Field / Metric | Permanent Canonical Source | Calculation / Enforcement Rule |
| :--- | :--- | :--- |
| **Product Name** | `Shopify` | Extracted directly from live Shopify Catalog. |
| **SKU** | `Shopify Canonical SKU` | Normalized identifier (`S429`, `S256`, `S533`, `S336`, `S561`, `S5000`, `S494`, `S537`, `S107`). |
| **Placed Orders** | `Shopify` | `COUNT(shopify_orders)` — never substituted with Meta results or Shiprocket shipments. |
| **Placed Units** | `Shopify` | `SUM(shopify_line_items.quantity)` — never inferred from GMV. |
| **Selling Price / Revenue** | `Shopify` | Actual line-item placement economics (independent of current catalog price). |
| **Delivery Status & Rate** | `Shiprocket` | Courier-confirmed status (`Delivered`, `In Transit`, `NDR`, `RTO`). |
| **Shipping / Courier Cost** | `Shiprocket Ledger` | Actual deductions: Forward freight + RTO freight + Weight adjustments + COD fees + Courier GST. |
| **Ad Spend** | `Meta Marketing API` | Daily ad set insights spend + 18% Ad GST (`Raw Spend = Attributed + Unmatched`). |
| **Driver-SKU Attribution** | `Ad Set Name Rule` | Case-insensitive: `rb` → `S533`, `gyro` → `S256`, `tube` → `S5000`, `cap` → `S336`, `thigh` → `S561`. |
| **Cost Per Purchase (CPP)** | `Cross-Platform Calculated` | $\text{CPP} = \frac{\text{Meta Attributed Base Spend for Driver SKU}}{\text{Shopify Placed Orders for Driver SKU in Same Period}}$. |
| **Landed COGS** | `product_cost_history` | Effective-dated based on `shopify_orders.created_at`. Changing cost today never alters historical P&L. |
| **Packaging Cost** | `Bundled in COGS` | Explicitly configured as ₹0.00. |
| **Prepaid Remittance** | `Shopify / PG` | Collected cash from prepaid orders. |
| **COD Remittance** | `Shiprocket` | Net settled cash collected from courier COD settlements. |
| **Total Cash Remittance** | `Calculated` | `Prepaid Remittance + COD Remittance` (explicitly separated from Delivered Revenue). |
| **Razorpay / PG Fee** | `Calculated` | `Prepaid GMV × 2% + 18% GST`. |
| **Magic Checkout Fee** | `Calculated` | `Total Placed GMV × 0.65% + 18% GST`. |
| **Product GST** | `Calculated` | `Base Net Revenue = Gross / 1.05`, `Output GST = Gross − Base`. |
| **ITC** | `Calculated` | `Ad GST + Courier GST + PG GST + Checkout GST`. |
| **Net GST Payable** | `Calculated` | $\max(0, \text{Output GST} - \text{Total ITC})$. |
| **PAT & ROI** | `Calculated Live` | $\text{Base Net Rev} - \text{Base Ads} - \text{Realized COGS} - \text{Shipping} - \text{PG Fees} - \text{Checkout} - \text{Net GST}$. |

---

## 2. Effective-Dated Product Cost Architecture

1. **Table Schema**:
   - Created `product_cost_history` table in both SQLite and PostgreSQL (Neon) schemas:
     - `id`, `product_id`, `sku`, `landed_cogs`, `sourcing_cost`, `effective_from`, `effective_to`, `note`, `source_reference`, `created_at`, `updated_at`.
2. **Initial Baseline Seed**:
   - Seeded open-ended baseline versions (`1970-01-01T00:00:00.000Z` $\rightarrow$ `NULL`) for all 9 active products:
     - `S429`: ₹106
     - `S256`: ₹248
     - `S533`: ₹103
     - `S336`: ₹128
     - `S561`: ₹148
     - `S5000`: ₹200
     - `S494`: ₹93
     - `S537`: ₹338
     - `S107`: ₹178
3. **Lookup & Splitting Logic**:
   - Lookups evaluate `effective_from <= order_created_at < effective_to`.
   - New versions automatically truncate or slice overlapping intervals, ensuring 0 interval collisions.
4. **Order-by-Order Evaluation**:
   - Realized COGS is calculated as $\sum (\text{Delivered Quantity} \times \text{Version Landed COGS})$.
   - Missing cost versions trigger `Historical Cost Missing` flags.

---

## 7. Rebuild of Shiprocket Intelligence Data Contract

### Core Architecture & Entity Separation
1. **Source Population vs Reconciliation**:
   - Primary KPI cards derive strictly from the scoped Shiprocket order cohort.
   - Denominator for Delivery Rate is strictly **Scoped Shiprocket Orders** ($\frac{634}{894} = \mathbf{70.9\%}$), eliminating invalid $634 / 585$ math.
   - Shopify matching is contained entirely within **Section B: Shopify ↔ Shiprocket Logistics Reconciliation**.

2. **Rigorous Status Contract (Summing to 100% of Scoped Orders)**:
   - **Delivered**: $634$
   - **In-Transit**: $89$
   - **Active NDR**: $0$
   - **Awaiting Dispatch**: $50$ (True warehouse queue / manifest pending)
   - **RTO / Returned**: $121$
   - **Cancelled**: $0$
   - **Unknown / Other**: $0$
   - **Status Sum Assertion**: $634 + 89 + 0 + 50 + 121 + 0 + 0 = \mathbf{894} \equiv \mathbf{Scoped\ Orders}$.

3. **Freight Deductions Traceability**:
   - Total Scoped Freight: **₹69,618.82** (Base: ₹58,999.00 + Courier GST: ₹10,619.82).
   - Derived exclusively from descendants of the scoped order set.

4. **Section B — Shopify ↔ Shiprocket Reconciliation**:
   - **Shopify Placed Orders**: $585$
   - **Matched Shopify Orders**: $585$
   - **Unmatched Shopify Orders**: $0$
   - **Shiprocket Orders without Shopify Match**: $309$ ($19$ Custom + $1$ WhatsApp + $41$ Other unlinked).

5. **Production Verification**:
   - Headless browser verification executed on live production (`https://temporary-swift-lagoon-8cc3vi5.vercel.app`).
   - Verified screenshot artifact saved at `shiprocket_intelligence_last30d_live.png`.

## 3. UI & Verification

- **Catalog View**:
  - Modal for updating product costs with `datetime-local` picker (defaulting to Asia/Kolkata time).
  - Backdated cost detection: previews affected historical orders and requires explicit confirmation.
  - "Cost History" drawer for viewing complete version chronologies.
- **Master Sheet Grid**:
  - Source provenance tooltips on all headers.
  - Clear separation between Cash Remittance and Delivered Gross Revenue.
- **Automated Tests**:
  - `tests/costHistory.test.js` verified Tests A, B, C, D, E, F, G.
- **Live Production Verification**:
  - Deployed to Vercel (`https://temporary-swift-lagoon-8cc3vi5.vercel.app`).
  - Verified `costHistoryAudit` on Neon PostgreSQL.

---

## 4. Comparative Ad Intelligence Command Center Overhaul (LOOMA Executive Standard)

1. **Executive Color Scheme & Zero Suggestions**:
   - Replaced pink, neon purple, and blue gradients with LOOMA's True OLED Black (`#000000`), Executive Slate, and LOOMA Emerald (`#10B981`) accents.
   - Removed all prescriptive advice boxes (e.g. "Mobile-Native Commerce Reality"), keeping purely objective diagnostic numbers and tables.
2. **Official App Logos**:
   - Added authentic vector SVGs for **Instagram** (dual-gradient icon), **Facebook** (official blue badge), and **Threads** (classic glyph), replacing generic text labels.
3. **Product-Wise Comparative Scope**:
   - Added an executive Product Scope selector dropdown at the top of the command center (`🌟 All Products (Portfolio)` + specific product concepts).
   - Platform, Placement, Creative Format, and Device dimensions automatically dynamically filter and scale to the active product.
4. **Dedicated Products Comparison Matrix**:
   - Added the `🛍️ Products` tab providing a comprehensive head-to-head comparison table across all catalog concepts: Spend, Placed Volume, CPP, ROAS, Platform Mix (IG/FB), Format Split (Video/Static), Device Split (Android/iOS), and Delivery Rate, complete with a 1-click "Filter Dimensions ➔" button.
5. **3-Way Devices Breakdown**:
   - Upgraded Devices from a binary view to a 3-way platform breakdown: **Google Android (App & Web)** (with Android robot logo), **Apple iOS (iPhone & iPad)** (with Apple logo), and **Desktop Web** (with desktop monitor icon).
6. **Verification**:
   - Client bundle built cleanly (`npm run build`) in 12.09s with 0 errors.
   - Full accounting test suite (`liveActualsAccountingAndTransparency.test.js`) passed 100% (5/5 tests).

---

## 5. Inline In-Page Ad Intelligence Workbench (No Popups & Default Wide Flowchart)

### Overview
Replaced the fixed modal overlay (`fixed inset-0 z-50 bg-black/80`) with a dedicated **in-page analytical workbench** rendered directly on the `/marketing` page, with the creative mockup hidden by default for maximum flowchart width.

### Key Changes
1. **In-Page Analytical Workbench (`AdsIntelligenceView.jsx`)**:
   - The workbench is rendered as an in-page container (`w-full h-[850px] rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-xl flex flex-col overflow-hidden animate-fadeIn my-6 scroll-mt-6`) right below the Advertised Products.
   - When a user clicks "Product Flowchart" or "Ads (10)" on any product card, the page automatically and smoothly scrolls to the workbench (`scrollIntoView({ behavior: 'smooth', block: 'start' })`).
   - Removed modal background dimming and body overflow locking (`document.body.style.overflow = 'hidden'`), preserving normal page scrolling.
   - Clean header with the Driver SKU badge, Product Name, Active Ads counter, and a `[✕ Close Workbench]` button to collapse the section.
2. **Creative Mockup Hidden (OFF) by Default**:
   - Defaulted `showPreviewColumn = false` so the AdFlowchart starts with full wide screen real estate.
   - Merchants can open the preview on demand using either the sleek `[ 👁️ Preview  ● ]` pill toggle in the toolbar or the physical notch button (`[ ▶ ]`) on the split divider.
   - Resizer handle allows dynamic dragging between 260px and 540px.
3. **Zero Floating Popups**:
   - Removed all modal popups (`fullscreenActivePopup`) from the Flowchart canvas; toolbar includes an `[Expand Canvas]` full-width toggle that expands the flowchart across 100% of the workbench by collapsing the ads sidebar.
4. **Verification**:
   - Client production build (`cmd /c "npm run build"`) passed with zero errors in 15.08s (`dist/assets/AdsIntelligenceView-Bj04lP99.js` 168.20 kB).
   - Live actuals accounting test suite (`liveActualsAccountingAndTransparency.test.js`) passed 100% (5/5 tests).

