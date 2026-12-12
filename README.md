# D2C E-Commerce Profit & Loss (P&L) Tracker with Shiprocket MCP Integration

A production-ready, full-stack D2C E-commerce Profit & Loss (P&L) Tracker web application replicating Google Sheets unit-economics models with live data syncing via the Model Context Protocol (MCP) Shiprocket server.

---

## 🚀 Key Features

### 1. Live Shiprocket Sync via ViaSocket MCP Server
- **MCP Endpoint**: `https://mcp.viasocket.com/mcp/6a732d3b71c941d8f236417a-161998`
- Uses JSON-RPC 2.0 & Server-Sent Events (SSE) stream parsing on the Node/Express backend.
- Automatically maps Product SKU names, COD vs Prepaid volume, and live Delivery Status (`Delivered`, `In-Transit`, `RTO`).
- Computes dynamic Delivery Rates (%) per product and payment mode.
- Interactive "🔄 Sync via MCP Server" modal with connection tests, channel selectors (`CUSTOM`, `Shopify`, `All`), date range filters, and sync audit logs.

### 2. Exact Unit Economics Formula Engine
For every row (Date + Product SKU + Payment Mode):
1. **Delivered Orders**: `Math.round(Orders * (Delivery Rate % / 100))`
2. **Total Spent (Ads)**: `Base Spent * 1.18` (18% GST applied)
3. **CPP (Cost Per Purchase)**: `Orders > 0 ? (Base Spent / Orders) : 0`
4. **Total Product Cost (COGS)**: `Delivered Orders * Sourcing Cost` (RTO units returned to inventory)
5. **Total Shipping Cost**: `Orders * Flat Shipping` (Default: ₹63 flat incl. 18% GST per order dispatched)
6. **Remitted Revenue**: `Delivered Orders * Selling Price`
7. **Razorpay / PG Fees**:
   - **Prepaid**: `(Orders * Selling Price) * 0.02 * 1.18` (2% + 18% GST)
   - **COD**: `₹0.00`
8. **Net P&L**: `Remitted Revenue - (Total Spent Ads + Total Product Cost + Total Shipping + Razorpay Fees)`
9. **ROI %**: `(Net P&L / Total Expenses) * 100` (Displays -100% if 0 orders with ad spend)
10. **Cumulative Profit**: Running sum of Net P&L ordered chronologically.

### 3. Google-Sheets-Style Interactive Data Grid
- 17 columns: `Date`, `Product`, `Mode`, `Del %`, `COGS`, `Price`, `Sourcing`, `Shipping`, `Spent (+18%)`, `Spent (Base)`, `Orders`, `CPP`, `Remitted`, `PG Fees`, `Net P&L`, `ROI %`, `Cumulative`.
- Inline keystroke editable fields for `Spent (Base)` and `Orders` with instant zero-delay recalculation and debounced persistence.
- Emerald green (`#10B981`) for profit / positive ROI, Rose red (`#F43F5E`) for loss / negative ROI.
- Summary footer row calculating blended delivery rate, total spend, total revenue, and overall P&L.

### 4. Seed Products Preloaded
1. **Pedal Puller**: Sourcing: ₹113.40 | COD Price: ₹749.00 | Prepaid Price: ₹650.00 | COD Del Rate: 73% | Prepaid Del Rate: 100%
2. **Gyro Ball**: Sourcing: ₹271.00 | COD Price: ₹1,049.00 | Prepaid Price: ₹920.00 | COD Del Rate: 53% | Prepaid Del Rate: 100%

### 5. Analytics & Export
- Recharts visualizations: Cumulative Trajectory, Daily Net P&L, Revenue vs Ad Spend with GST, COD vs Prepaid breakdown.
- Export to standard CSV and formatted Excel (`.xlsx`) with automated column widths.

---

## 🛠️ Tech Stack
- **Frontend**: React 18, Vite, Tailwind CSS, Lucide Icons, Recharts, Canvas-Confetti, SheetJS (`xlsx`)
- **Backend**: Node.js, Express, SQLite (`sql.js` WASM persistence in `server/data/pl_tracker.sqlite`), JSON-RPC 2.0 SSE Client

---

## 🏃 Running the Application

### Backend Server
```bash
cd server
node index.js
# Backend runs on http://localhost:5000
```

### Frontend Client
```bash
cd client
node ./node_modules/vite/bin/vite.js
# Client runs on http://localhost:3000
```

### Running Unit Economics Tests
```bash
cd server
node test/calculations.test.js
```
