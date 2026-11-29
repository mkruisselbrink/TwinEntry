# TwinEntry — End-User Reference Guide

**TwinEntry** is a local-first, double-entry personal finance application for the browser with lossless **KMyMoney (`.kmy` / `.xml`)** compatibility. Your financial data stays on your device (`IndexedDB` and your local `.kmy` file) with zero required cloud accounts or servers.

> **Looking for hands-on workflows?** See the **[Step-by-Step Tutorial Series](../../docs/tutorials/README.md)** for KMyMoney coexistence, daily split entry, statement reconciliation, recurring bills & loans, investments, and drilldown reporting.

<!-- screenshot
scene: home-dashboard-light
theme: light
pwaCopy: 01-home-dashboard.png
-->

![TwinEntry Home Dashboard (Light Theme)](./images/01-home-dashboard-light.png)

<!-- screenshot
scene: home-dashboard-dark
theme: dark
-->

![TwinEntry Home Dashboard (Dark Theme)](./images/02-home-dashboard-dark.png)

---

## 1. Top Workspace Bar & Navigation Rail

| Control                    | Shortcut                                | Behavior                                                                                                                                                                                                                     |
| :------------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`☰` Sidebar Toggle**    | —                                       | Collapses or expands the left navigation rail between full labels and compact 2-letter badges.                                                                                                                               |
| **Active Book Pill**       | —                                       | Displays the open `.kmy` / `.xml` file name alongside a live **`Synced`**, **`Unsaved`**, or **`Unexported`** status badge.                                                                                                  |
| **`Open .kmy`**            | —                                       | Opens a local `.kmy` or `.xml` file directly on disk (`FileSystemFileHandle` in Chromium) or imports it into browser storage (Safari/Firefox).                                                                               |
| **`Save` / `Export .kmy`** | `Cmd/Ctrl + S`                          | Writes directly back to the open `.kmy` file on disk (checking first whether desktop KMyMoney modified it) or downloads an updated `.kmy` archive.                                                                           |
| **Account Tab Strip**      | —                                       | Keeps frequently used account registers one click away at the top of the window.                                                                                                                                             |
| **`2-Pane` / `1-Pane`**    | —                                       | Splits the Ledgers workspace into two side-by-side registers so you can inspect both sides of transfers or brokerage settlements simultaneously.                                                                             |
| **`Find`**                 | `Cmd/Ctrl + Shift + F`                  | Opens **Global Find Transactions** to search across the entire book by text/regex, date, amount, accounts, categories, payees, tags, reconcile state, or transaction type, with 1-click ledger jump and **Save as Report…**. |
| **`Jump ⌘K`**              | `Cmd/Ctrl + K`                          | Opens the Quick Switcher modal to jump to any account or category by name (or launch Find Transactions).                                                                                                                     |
| **`Undo` / `Redo`**        | `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Steps backward or forward through up to 60 editing operations across accounts, transactions, schedules, and prices.                                                                                                          |
| **`Theme`**                | —                                       | Cycles between **`system`** (follows OS preference), **`light`**, and **`dark`**.                                                                                                                                            |

<!-- screenshot
scene: ledger-split-pane
theme: dark
-->

![Side-by-Side 2-Pane Split Ledger](./images/03-ledger-split-pane.png)

---

## 2. Primary Workspaces

### Home (Dashboard)

Displays Net Worth, Total Assets, Total Liabilities, and three core KMyMoney summary cards:

1. **Assets & Liabilities Summary** — Groups active asset and liability accounts side-by-side in native and base currencies.
2. **Preferred Accounts** — Shows your starred (`★`) preferred accounts with institution, last reconciled date, cleared balance, and current balance.
3. **Upcoming & Overdue Scheduled Payments** — Lists overdue items and bills/deposits/loan payments due within 30 days with 1-click **`Enter`** and **`Skip`** buttons.

### Ledgers

- **Virtualized Register & Inline Due Schedules:** Smoothly scrolls tens of thousands of rows (defaulting to your most recent transactions) while keeping sticky column headers visible, with clickable **Payee** and **Category / Transfer** links to jump across registers. Overdue and due-today scheduled transactions touching the active account appear automatically in muted italic rows at the bottom of the register with projected running balances and inline **`Post`**, **`Adjust…`** / **`Review & Post…`**, and **`Skip`** actions.
- **Search, Status, Statements & Upcoming Filters:** Filter by payee, category, memo, check number, reconciliation state, toggle **`All accounts`** for global search, toggle **`Statements`** to show inline reconciliation divider rows, or toggle **`Upcoming`** to preview upcoming scheduled occurrences touching the active account (with inline **`Enter`**, **`Edit…`**, and **`Skip`** actions). On `loan` / `asset-loan` registers, click **`Loan Details…`** to edit terms, record rate changes, or inspect the amortization schedule.
- **Labeled Transaction Modal (`+ New Transaction` / `N` / Double-Click to Edit):** Click **`+ New Transaction`** (or press `N`) to open a labeled transaction dialog—or double-click / press `Enter` on any existing row to edit it with **`Save Changes`**, **`Cancel`** (`Esc`), and **`Delete Transaction`**. Use **`Save & New`** when entering multiple receipts in a row, `+`/`-`/`T` in **Date**, and arithmetic expressions such as `120.50 + 14.25` in amount fields.
- **Splits & Multi-Currency FX:** Click **`Split Lines…`** inside the transaction dialog to expand multi-category rows with live unassigned remainder calculation, or select a foreign-currency account to open the two-way **`Converted Amount ↔ Exchange Rate`** panel.

### Accounts, Institutions, Categories, Payees & Tags

- Star preferred accounts (`★`) for the Home Dashboard, create or edit amortized loans (`+ New Loan` / `Loan Details`), organize hierarchical income/expense categories, set per-payee default autofill categories, and merge duplicate payees in one click.

<!-- screenshot
scene: accounts-hierarchy
theme: light
-->

![Accounts Hierarchy with Rollup Balances and Loan Details](./images/04-accounts-hierarchy.png)

### Scheduled Transactions & Loans

- **Full Schedule Editor & Entry Confirmation:** Click **`+ New Schedule`** or **`Edit`** on any recurring schedule to configure frequency + multiplier, start/next/end dates, weekend rules, `lastDayInMonth`, `fixed` vs. variable amounts, `autoEnter`, payee, memo, and multi-split templates. Fixed schedules post immediately on **`Enter`** (with an **`Edit…`** override); variable schedules open a confirmation dialog to adjust amounts (or add one-time **Extra Principal** on loan payments) before posting.
- **Safe Overdue `autoEnter` Banner:** TwinEntry never silently mutates a book on open; instead, if overdue `autoEnter` schedules exist, a top banner offers one-click batch entry (with full Undo).
- **List & Calendar Views:** Switch between **`List`** and **`Calendar`** views to inspect monthly bill/deposit/loan schedules and daily net cash impact.
- **Unified Loan Dialog & Amortization Calculator:** Accessible from **Accounts**, **Loan Ledgers**, and **Scheduled** (`+ New Loan` / `Edit Loan` / `Amortization`). Supports both Borrowing (`loan`) and Lending (`asset-loan`), fixed & variable interest rate history (`ir-YYYY-MM-DD`) with automatic P&I recalculation + manual override, recurring **Escrow / Additional Fees** splits, balloon (`final-payment`) solving, and an exact-`Rational` **Amortization & Payoff** tab with what-if extra principal savings.

### Investments & Prices / FX

- View portfolio market value, brokerage settlement cash, unrealized gain/loss, dividends, and per-lot **Open Tax Lots** (`FIFO` or `Average Cost` with `ST`/`LT` holding period and `Zero Basis` badges) alongside a single-screen **`Buy` / `Sell` / `Cash Dividend` / `Reinvest` / `Interest Income` / `Return of Capital` / `Yield` / `Add-Remove Shares` / `Stock Split`** form. When creating a new investment account, TwinEntry can automatically create and link a matching `<Name> (Brokerage)` settlement account.
- Manage historical currency and security quotes via manual rational/decimal entry, CSV import, implied-ledger extraction, or opt-in public ECB FX rate lookup.

<!-- screenshot
scene: prices-fx
theme: light
-->

![Historical Prices & Foreign Exchange Rate Manager](./images/05-prices-fx.png)

### Budgets

- Create 12-month personal calendar-year or PTA/nonprofit fiscal-year budgets (starting on any month, e.g., January or July) from scratch, by cloning an existing budget, or by seeding monthly averages or seasonal month-by-month figures from prior-year actuals.
- Assign **Monthly Fixed**, **Yearly Total**, or **Month-by-Month** allocations per Income/Expense category with optional **Include Subaccounts** rollup (preventing double-counting when child categories carry their own allocations). All budgets round-trip losslessly with KMyMoney `<BUDGETS>` XML.

<!-- screenshot
scene: budgets-workspace
theme: light
-->

![Budgets Workspace with Category Tree and Allocation Editor](./images/06-budgets-workspace.png)

### Reports & Charts

- **Categorized Reports Hub:** Browse reports from the collapsible left catalog sidebar with instant search, grouped into **★ Favorites**, **Income & Expenses**, **Net Worth & Balances**, **Transactions & Audits**, **Budgets**, and **Investments**. Custom saved reports appear automatically inside their respective category alongside built-in reports, and starring any report pins it to **★ Favorites**.
- **Built-in & Custom Saved Reports:** Analyze **Income & Expenses**, **Net Worth Over Time**, **Category Breakdown**, **Itemized Transactions** (grouped by Account, Category, Payee, Tag, Month, Reconcile State, or flat, with exact `Rational` subtotals and an automatic **Running Balance** column when grouped by Account or filtered to a single account), **Transactions by Payee**, **Transactions by Tag**, **Investment Performance**, **Capital Gains** (`FIFO` / `Average Cost`), **Budget vs. Actual**, and print-ready **Reconciliations** statement proofs.
- **8-Dimension Filtering & KMyMoney `<REPORTS>` Persistence:** Click **`Configure…`** or **`Save As…`** on any report to filter by text/regex, date range, amount range, accounts, categories, payees, tags, reconcile state, and transaction type—and pin custom reports to **★ Favorites & Saved** (round-tripped losslessly in KMyMoney `<REPORTS>` XML). Export any table to **CSV**, print clean **PDF** reports, or click any chart bar or table row to jump straight to the underlying transactions in **Ledgers**.
