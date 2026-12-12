# LOOMA — Accounting-Ready Financial Architecture & Governance Specification

> **Platform**: LOOMA Commerce Intelligence (Parent: Green Pixxel)  
> **Classification**: D2C Financial Intelligence & Accounting-Ready Multi-Channel Ledger  
> **Status**: **LOCKED ARCHITECTURAL SPECIFICATION**  
> **Guiding Principle**: *"Every rupee must be traceable to a source, documented manual entry, or clearly labeled estimate."*

---

## 1. Executive Summary & Vision

LOOMA's long-term product objective is an **extremely accurate, auditable D2C P&L that seamlessly evolves into full accounting functionality**.

While current execution focuses on core management reporting, every component of the financial engine is designed to prevent architectural dead-ends. The system cleanly separates:
1. **Management P&L**: Operational decision-making engine combining verified historical actuals with explicitly labeled, status-specific projections ($N \ge 50$ baseline rule).
2. **Closed / Accounting P&L**: Strict double-entry event ledger containing **only booked, verified, and reconciled transactions** for closed accounting periods.

---

## 2. Monetary Component Provenance Classification Schema

Every monetary value in LOOMA is tagged with an explicit provenance status. **Silent substitution of zero or hardcoded defaults for missing data is strictly forbidden.**

```mermaid
graph TD
    Raw[Raw Financial Input] --> Check{Is Configuration & Source Available?}
    Check -->|No / Missing| CR[CONFIGURATION_REQUIRED: Amount = null]
    Check -->|Active Unresolved| INC[INCOMPLETE: Non-Terminal Event]
    Check -->|Source Ingested| SV[SOURCE_VERIFIED: Immutable API Record]
    Check -->|Matched Across Ledgers| REC[RECONCILED: Verified Match]
    Check -->|Documented Manual Entry| MV[MANUAL_VERIFIED: Invoice-Backed]
    Check -->|Historical Model N>=50| EST[ESTIMATED: Management P&L Only]

    SV --> Booked[Booked Accounting Ledger]
    REC --> Booked
    MV --> Booked
    EST --> Mgmt[Management P&L Only]
    CR --> Alert[User Action Required Modal]
```

### Table: Provenance Taxonomies & Rules

| Provenance Tag | Definition & Permitted Use | Examples | Accounting Treatment |
|---|---|---|---|
| `SOURCE_VERIFIED` | Immutable data directly ingested and cryptographically/API verified from primary source systems. | Shopify order line GMV, Shiprocket billed deductions, Meta API spend. | Eligible for Booked Accounting Ledger |
| `RECONCILED` | Verified through cross-system matching between two independent source ledgers. | Shopify Order $\leftrightarrow$ Shiprocket AWB status; PG settlement batch $\leftrightarrow$ Bank credit. | Eligible for Booked Accounting Ledger |
| `MANUAL_VERIFIED` | Manually entered operational costs supported by documentary evidence (invoices, receipts, contracts). | Warehouse rent, payroll ledger, agency retainers, packaging bulk invoices. | Eligible for Booked Accounting Ledger |
| `ESTIMATED` | Mathematically computed forward-looking projections derived strictly from source-proven historical baselines ($N \ge 50$). | In-transit order delivery projection, active NDR recovery projection. | **Strictly excluded from Accounting P&L; Management P&L only** |
| `INCOMPLETE` | Operational events in active progress whose financial outcome is not yet terminal. | In-transit shipments, open NDR tickets, unsettled payment gateway batches. | Tracked as WIP / Contingent items |
| `CONFIGURATION_REQUIRED` | Financial computation blocked due to missing business configuration. | Unset product GST slab, missing historical landed COGS version, unknown gateway. | **Fails closed: Amount is `null` (never 0)** |

---

## 3. Universal Extensible Connector Normalization Layer

All connectors normalize into universal financial concepts rather than implementing independent P&L formulas.

```mermaid
graph LR
    subgraph Connectors ["Extensible Connector Ecosystem"]
        C1["Commerce: Shopify, WooCommerce, Magento"]
        C2["Logistics: Shiprocket, Delhivery, Bluedart, Clickpost"]
        C3["Advertising: Meta Ads, Google Ads, TikTok Ads, Amazon Ads"]
        C4["Payment Gateways: Razorpay, Cashfree, PhonePe, Stripe, PayU"]
        C5["Marketplaces: Amazon, Flipkart, Myntra, Nykaa, Quick Commerce"]
        C6["Settlements: Bank Feeds, Nodal Accounts, Escrow"]
        C7["Accounting: Tally, Zoho Books, QuickBooks, Xero"]
    end

    subgraph Normalization ["Universal Normalization Engine"]
        N1["Normalized Commercial Order Line Event"]
        N2["Normalized Logistics Shipment Event"]
        N3["Normalized Ad Spend Event"]
        N4["Normalized PG Settlement Event"]
        N5["Normalized Marketplace Statement Event"]
    end

    subgraph Engine ["Canonical Financial Engine"]
        CFE["Unified Mathematical Truth Layer"]
    end

    Connectors --> Normalization
    Normalization --> Engine
```

### Connector Specifications:

1. **Commerce Connectors**:
   - Normalized Output: `orderId`, `lineId`, `sku`, `quantity`, `lineGrossGmv`, `lineDiscounts`, `lineNetMerch`, `orderCreatedAt`, `paymentGatewayRaw`.
2. **Logistics Connectors**:
   - Normalized Output: `awbCode`, `orderId`, `pickupLocationId`, `courierName`, `statusNormalized`, `totalDeductions`, `gstDeducted`, `baseFreight`, `deliveredDate`, `rtoDate`.
3. **Advertising Connectors**:
   - Normalized Output: `adAccountId`, `campaignId`, `campaignName`, `adsetId`, `date`, `baseSpend`, `gstAmount`, `totalSpend`.
4. **Payment Gateway Connectors**:
   - Normalized Output: `transactionId`, `orderId`, `gatewayName`, `capturedAmount`, `baseFee`, `taxFee`, `netSettledAmount`, `settlementBatchId`, `settlementDate`.
5. **Marketplace Connectors**:
   - Normalized Output: `marketplaceName`, `orderId`, `grossSale`, `commissionBase`, `commissionGst`, `fbaBaseFee`, `fbaGst`, `netDisbursed`, `settlementDate`.
6. **Bank & Settlement Connectors**:
   - Normalized Output: `bankTransactionId`, `creditAmount`, `debitAmount`, `valueDate`, `counterparty`, `reconciliationStatus`.
7. **Accounting Connectors**:
   - Normalized Output: `journalEntryId`, `debitAccount`, `creditAccount`, `amount`, `postingDate`, `fiscalPeriod`.

---

## 4. Manual Costs & Operating Overheads Architecture

LOOMA supports auditable manual entries for non-connector operational overheads, fixed expenses, and accounting adjustments.

### Supported Attributes & Schema:
- **`name`**: Descriptive label (e.g. *"Primary Warehouse Lease - August 2026"*).
- **`category`**: `RENT`, `SALARIES`, `WAREHOUSE`, `SOFTWARE`, `AGENCY_RETAINERS`, `PACKAGING_OVERHEAD`, `PROFESSIONAL_FEES`, `UTILITIES`, `OTHER_RECURRING`, `ONE_TIME_ADJUSTMENT`.
- **`amount`**: Total gross cost incurred.
- **`base_amount`**: Amount net of tax ($\text{amount} - \text{tax_amount}$).
- **`tax_amount`**: GST / Tax paid on invoice.
- **`itc_eligible`**: Boolean flag. **Rule: Requires `tax_amount > 0` AND verified `evidence_url` (tax invoice).**
- **`is_recurring`**: Boolean flag.
- **`recurrence_frequency`**: `ONE_TIME`, `MONTHLY`, `QUARTERLY`, `ANNUAL`, `CUSTOM`.
- **`effective_from` & `effective_to`**: Date bounds for automatic window proration.
- **`allocation_type`**: `PORTFOLIO_OVERHEAD`, `PRODUCT_ALLOCATION`, `CHANNEL_ALLOCATION`, `STORE_ALLOCATION`.
- **`allocated_sku` / `allocated_channel`**: Specific entity scope when not portfolio overhead.
- **`notes` & `evidence_url`**: Audit documentation and cloud invoice links.
- **`created_by` & `audit_history`**: Immutable timestamped change log.

---

## 5. Tiered Financial Metric Hierarchy: Contribution Profit vs Fully Loaded PAT

LOOMA structures financial reporting into distinct, standard managerial and accounting tiers:

```
Gross Placed GMV (Customer Placed Commitments)
  │
  ▼
Gross Realized Delivered Revenue (Courier-Confirmed Delivered)
  │   Less: Output GST Liability
  ▼
Base Net Revenue
  │   Less: Realized Landed COGS (Effective-Dated Cost)
  ▼
CONTRIBUTION MARGIN 1 (CM1 / Gross Merchandise Margin)
  │   Less: Base Freight Deductions
  │   Less: Base Payment Gateway Fees
  │   Less: Base Fast / Magic Checkout Fees
  ▼
CONTRIBUTION MARGIN 2 (CM2 / Direct Order Margin)
  │   Less: Attributed Customer Acquisition Ad Spend (CAC)
  ▼
CONTRIBUTION MARGIN 3 / CONTRIBUTION PROFIT (CM3)
  │   Less: Manual Operating Overheads (Rent, Salaries, SaaS, Agency, Packaging, Utilities)
  ▼
OPERATING PROFIT / EBITDA
  │   Less: Net GST Payable (Output GST - Total Eligible ITC)
  │   Less: Corporate Income Tax / Other Provisions
  ▼
FULLY LOADED NET PAT (Bottom-Line Accounting Profit)
```

### Table: Mathematical Formulation of Financial Tiers

| Financial Tier | Formal Definition & Formula | Managerial Purpose |
|---|---|---|
| **Level 0: Placed GMV** | $\sum \text{distinct order total\_gmv}$ | Demand volume & checkout velocity |
| **Level 1: Delivered Gross Revenue** | $\sum \text{delivered line total\_gmv}$ | Proven cash-generative commerce |
| **Level 2: Base Net Revenue** | $\text{Delivered GMV} / (1 + \text{Product GST Slab})$ | Actual top-line retained revenue |
| **Level 3: Contribution Margin 1 (CM1)** | $\text{Base Net Revenue} - \text{Realized Landed COGS}$ | Merchandise profitability per SKU |
| **Level 4: Contribution Margin 2 (CM2)** | $\text{CM1} - (\text{Base Freight} + \text{Base PG Fees} + \text{Base Checkout Fees})$ | Operational fulfillment viability |
| **Level 5: Contribution Profit (CM3)** | $\text{CM2} - \text{Attributed Meta Base Spend}$ | True unit economics after marketing (CAC) |
| **Level 6: Operating Profit / EBITDA** | $\text{CM3} - \text{Manual Operating Overheads}$ | Operating profitability of the enterprise |
| **Level 7: Fully Loaded PAT** | $\text{EBITDA} - \text{Net GST Payable} - \text{Tax Provisions}$ | Statutory & bottom-line cash earnings |

---

## 6. Dual-Ledger Separation: Management P&L vs Closed Accounting P&L

To serve both real-time business operations and audit-ready accounting, LOOMA maintains strict ledger boundaries:

| Dimension | Management P&L | Closed Accounting P&L |
|---|---|---|
| **Primary Audience** | Founders, Growth Marketers, Operations | Accountants, Auditors, Tax Authorities, Investors |
| **Data Scope** | Realized Actuals + Explicit Projections ($N \ge 50$) | Booked & Reconciled Transactions Only |
| **In-Transit / Unresolved Orders** | Projected using historical delivery rate | Excluded from Revenue; held in Inventory/Transit Asset |
| **Advertising Spend** | Attributed daily spend from API | Invoiced advertising expenses with Tax Invoices |
| **Shipping Costs** | Billed freight + Expected in-transit deductions | Reconciled courier invoice charges |
| **Period State** | Dynamic, rolling, real-time | Locked, immutable once closed |
| **Audit Requirement** | Provenance tags for confidence tracking | Full journal entry with double-entry trail |

---

## 7. Double-Entry Financial Event Ledger Blueprint (Future Phase)

### Standard Chart of Accounts (COA) Structure:
- **`1000–1999: ASSETS`**:
  - `1010`: Cash & Bank Accounts
  - `1020`: Payment Gateway Receivables (In-flight settlements)
  - `1030`: Marketplace Receivables (Amazon / Flipkart pending disbursement)
  - `1040`: Inventory on Hand
  - `1050`: Inventory in Transit (Shipped to customer, unconfirmed)
  - `1060`: Input Tax Credit (ITC) Pool (Courier GST + Ad GST + PG GST + Overheads GST)
- **`2000–2999: LIABILITIES`**:
  - `2010`: Accounts Payable (Suppliers / Vendors)
  - `2020`: Output GST Liability (Delivered order tax collections)
  - `2030`: Courier Payables (Shiprocket billed unpaid balance)
- **`3000–3999: EQUITY`**:
  - `3010`: Retained Earnings
  - `3020`: Current Year Earnings
- **`4000–4999: REVENUE`**:
  - `4010`: Gross Delivered Commerce Revenue
  - `4020`: Customer Shipping Revenue Collected
- **`5000–5999: DIRECT VARIABLE COSTS (COGS & FULFILLMENT)`**:
  - `5010`: Landed Cost of Goods Sold (COGS)
  - `5020`: Base Courier Freight Expense
  - `5030`: Payment Gateway Transaction Fees
  - `5040`: Fast Checkout Technology Fees
  - `5050`: Digital Advertising Expense (Meta / Google CAC)
- **`6000–6999: OPERATING OVERHEADS (FIXED & INDIRECT)`**:
  - `6010`: Warehouse & Facility Rent
  - `6020`: Salaries & Wages
  - `6030`: Software & SaaS Subscriptions
  - `6040`: Agency Retainers & Marketing Services
  - `6050`: Packaging Materials Overhead
  - `6060`: Professional & Legal Fees
  - `6070`: Utilities & Office Expenses
- **`7000–7999: TAXES & STATUTORY`**:
  - `7010`: Net GST Expense
  - `7020`: Income Tax Provision

---

## 8. Period Closing & Immutability Protocol

1. **Reconciliation Checkpoint**:
   - Verify that all orders in cohort have terminal delivery statuses or explicit `INCOMPLETE` tags.
   - Reconcile Payment Gateway settlement batches against bank statement deposits.
   - Match courier monthly billing credit notes against `shiprocket_ledger` deductions.
2. **Locking Mechanism**:
   - Period close sets `fiscal_period.is_locked = true` with locking timestamp and user signature.
   - Locked periods reject retroactive updates; corrections require explicit **Reversal / Adjustment Journal Entries**.
3. **Audit Trail**:
   - Every ledger transaction preserves: `source_system`, `source_id`, `created_at`, `created_by`, `verification_status`, `hash_signature`.

---

*This specification establishes the non-negotiable architectural foundation for LOOMA's evolution into an accounting-ready financial powerhouse.*
