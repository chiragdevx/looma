# LOOMA — SaaS Multi-Tenant Architecture & Data Isolation Specification

> **Platform**: LOOMA by Green Pixxel  
> **Classification**: Standalone D2C Financial Intelligence & Multi-Channel Ledger Micro-SaaS  
> **Status**: Architecture Specification & SaaS-Readiness Contract  
> **Revision**: 1.0 (Locked)

---

## 1. Foundational Architecture Principle

**LOOMA is a standalone web application / Micro-SaaS intended for D2C business owners.**

Buddhaji is strictly:
- The first connected tenant
- Our real-world reference dataset
- Our QA / testing environment
- Our source of realistic multi-channel edge cases

**Buddhaji is test data, not the domain model.**

Every architectural and product decision answers the universal test:
> *"Would this still work correctly if tomorrow a completely different D2C brand connected its Shopify, Shiprocket, Meta account, products, costs, warehouses, tax rules, and payment gateways?"*

---

## 2. Separation of Universal Engine vs. Tenant Configuration

```mermaid
graph TD
    subgraph Universal ["Universal LOOMA Engine (Brand-Agnostic)"]
        F1["Net PAT Formula"]
        F2["Delivered Revenue & Base Net Calculation"]
        F3["GST Output & Input Tax Credit (ITC) Mechanics"]
        F4["Proportional Spend & Freight Allocation Identities"]
        F5["Order vs Line vs Shipment Set Arithmetic"]
        F6["Historical Delivery Rate Projection (N >= 50 Rule)"]
        F7["Dual-Ledger Reconciliation (Settled vs Projected)"]
    end

    subgraph TenantConfig ["Tenant-Specific Configuration (Dynamic)"]
        T1["Shopify Store Domain & Admin Tokens"]
        T2["Shiprocket Credentials & Store Scope (Channels/Pickups)"]
        T3["Meta Ad Account ID & Campaign Attribution Rules"]
        T4["Product Catalog (SKUs, Sourcing Costs, Landed COGS)"]
        T5["Product GST Slabs (0%, 3%, 5%, 12%, 18%, 28%)"]
        T6["Payment Gateway Fee Rates & Eligibility Whitelists"]
        T7["Fast / Magic Checkout Fee Rates"]
        T8["Historical Landed COGS Effective-Dated Versions"]
    end

    TenantConfig --> Universal
    Universal --> Outputs["Unified Product Surfaces: Overview, P&L, Logistics, Marketing"]
```

### Table: Universal Logic vs Tenant Configuration

| Domain | Universal LOOMA Logic (Brand-Agnostic) | Tenant Configuration (Stored in DB / Settings) |
|---|---|---|
| **Commercials** | Placed GMV, line allocation, distinct order grain | SKU names, catalog prices, custom discounts |
| **Logistics** | Status resolution (`DELIVERED`, `RTO`, `NDR`, `TRANSIT`), terminal outcome filtering | Channel rules (`CHANNEL_ONLY`, `CHANNEL_AND_PICKUP`), warehouse IDs, courier accounts |
| **Marketing** | Spend-without-orders classification, proportional COD/Prepaid spend split identity | Ad Account ID, Campaign attribution regex/rules (`products.meta_rules`) |
| **Taxes & ITC** | Base Net $= \text{Rev} / (1 + \text{slab})$; $\text{Net GST} = \max(0, \text{Output} - \text{ITC})$; zero COGS ITC | Product GST slabs per SKU |
| **Operating Costs** | PG Base fee $= \text{Eligible GMV} \times \text{rate}$; Magic Checkout $= \text{Placed GMV} \times \text{rate}$ | PG fee rate (e.g. 2%), Checkout fee rate (e.g. 0.65%), eligible gateways |
| **Projections** | Unresolved line GMV $\times$ Baseline rate ($N \ge 50$); fail-closed `INSUFFICIENT_HISTORY` | NDR recovery rate (e.g. 20%), projection policy |

---

## 3. Tenant Data Hierarchy & Execution Flow

```mermaid
sequenceDiagram
    participant Tenant as Connected Tenant / Store
    participant DB as Postgres Configuration & Data Store
    participant Connectors as Tenant Connectors (Shopify, SR, Meta)
    participant Cohort as Cohort Builder & Ledger Aggregator
    participant Engine as Canonical Financial Engine
    participant UI as Generic SaaS UI Surfaces

    Tenant->>DB: Read Tenant Settings (Scope, Fees, GST, Cost History)
    Connectors->>DB: Ingest Raw Orders, Shipments, Ad Spend
    DB->>Cohort: Load Scoped Order Lines & Matched Shipments
    Cohort->>Engine: Pass Normalized Commercial Cohort & Historical Baselines
    Note over Engine: Pure brand-agnostic financial math (No hardcoded brand values)
    Engine->>UI: Return Settled & Projected Financial Truth
```

### Data Contract Hierarchy:
1. **Tenant Context**: `tenantId` / `storeId` defines the boundary for all configuration and data scope.
2. **Integration Credentials**: Isolated per tenant (Shopify access token, Shiprocket bearer token, Meta system token).
3. **Product Catalog & Cost History**: Effective-dated landed cost versions anchored per SKU and tenant.
4. **Logistics Scope**: Dynamic channel rules and pickup address mappings isolate multi-store fulfillment accounts.
5. **Canonical Financial Engine**: Stateless mathematical calculator receiving normalized commerce objects.

## 4. Architecture Milestone — Brand-Agnostic Single-Tenant Core

> [!NOTE]
> **Current Milestone**: `Brand-Agnostic Single-Tenant Core`
> LOOMA has eliminated all hardcoded brand domain logic, hardcoded SKUs, ad accounts, and channel IDs. The calculation engine is fully generic and data-driven. However, database tables currently store data for one active connected store at a time. True multi-tenancy (row-level isolation, organization management, multiple store workspaces per user account) is scheduled for the next architecture phase.

| Verification Item | Requirement | Current Status |
|---|---|---|
| **Zero Brand Hardcodings** | No hardcoded brand names, SKUs, channel IDs, warehouse strings, or fixed order counts in formulas. | **SATISFIED ✓** |
| **Brand-Agnostic Financial Engine** | `canonicalFinancialEngine.js` accepts normalized inputs and produces deterministic outputs for any D2C catalog. | **SATISFIED ✓** |
| **Dynamic Store Scope** | Shiprocket scope dynamically evaluates configured channel rules and pickup locations. | **SATISFIED ✓** |
| **Dynamic Meta Attribution** | Attribution resolves dynamically against `products.meta_rules` from database catalog. | **SATISFIED ✓** |
| **Dynamic Tax & Cost Resolution** | GST slabs and effective-dated COGS are fetched per order date without assumed defaults. | **SATISFIED ✓** |
| **Generic UI Language** | User-facing labels use standard D2C SaaS terms (Store, Product, SKU, Warehouse, Courier, Ad Account). | **SATISFIED ✓** |
| **Session Isolation** | Primary cookie namespace is `looma_session` with backward-compatible legacy fallback. | **SATISFIED ✓** |

---

## 5. Future True Multi-Tenant Isolation Roadmap

When expanding from Single-Tenant Core to full Multi-Tenant SaaS, the following isolation architecture will be introduced:

```mermaid
graph TD
    TenantContext["Tenant Context (JWT / Session / Header)"] --> Middleware["Tenant Scoping Middleware"]
    Middleware --> RLS["Postgres Row-Level Security (RLS)"]
    RLS --> T_Orders["shopify_orders (tenant_id, ...)"]
    RLS --> T_Shiprocket["shiprocket_ledger (tenant_id, ...)"]
    RLS --> T_Meta["meta_insights (tenant_id, ...)"]
    RLS --> T_Products["products & cost_history (tenant_id, ...)"]
    RLS --> T_Settings["settings (tenant_id, ...)"]
```

### Roadmap Steps:
1. **Tenant ID Columns & Foreign Keys**: Add `tenant_id UUID NOT NULL` to all data tables (`shopify_orders`, `shiprocket_ledger`, `meta_insights`, `products`, `cost_history`, `settings`).
2. **Postgres Row-Level Security (RLS)**: Enforce `SET LOCAL app.current_tenant_id = ?` on every connection pool checkout.
3. **Multi-Store Org & User Management**: Support users belonging to multiple organizations/tenants with active store workspace switching.
4. **Subscription & Billing Layer**: Stripe / Razorpay Subscriptions integration with usage tiers.

---

## 6. Reference Testing Guidelines

- **Use Real Data for QA**: Buddhaji’s multi-channel data provides genuine edge cases (multi-line orders, mixed pickup locations, split shipments, NDR recoveries).
- **Test Invariants, Not Snapshots**: Automated tests must verify mathematical rules (e.g. "Line GMVs sum to Order GMV") rather than fixed static counts.
- **Fail-Closed Behavior**: When configuration is missing (e.g. missing GST slab or landed cost), the engine returns `CONFIGURATION_REQUIRED` rather than fabricating assumptions.

---

*LOOMA is built as a robust, tenant-safe SaaS platform ready to power any modern D2C ecommerce brand.*
