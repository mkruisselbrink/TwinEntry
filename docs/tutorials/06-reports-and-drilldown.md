# 06. Interactive Reports, Custom Filters & Global Find

Every chart and table in the **Reports Hub** connects directly back to your underlying double-entry transactions, and every custom report you save persists losslessly inside your `.kmy` file's `<REPORTS>` section.

<!-- screenshot
id: t06-reports-drilldown
view: reports
theme: dark
pwaCopy: 02-investments-and-reports.png
annotations:
  - badge: 1
    testid: reports-catalog
    subbox: [0.02, 0.01, 0.96, 0.34]
    label: Categorized Reports Catalog
    placement: right
  - badge: 2
    testid: report-fy-month-select
    label: Calendar or Fiscal Year start
    placement: bottom
    offset: [-250, 4]
  - badge: 3
    target: '.report-actions'
    label: Configure, Save As & Export
    placement: left
-->

![Categorized Reports Hub — Income vs. Expenses](./images/t06-reports-drilldown.png)

---

## 1. Navigating the Categorized Reports Hub

1. Open **Reports** from the left navigation rail.
2. Use the collapsible **Reports Catalog** sidebar (or its instant **Search reports…** input) to switch between groups:
   - **★ Favorites** — Reports you have explicitly starred (`★`). Saved custom reports also appear automatically inside their matching category below (persisted in `<REPORTS>` XML).
   - **Income & Expenses** — **Income & Expenses** (with overview chart + hierarchical **2D Pivot Grid** and adaptive **Timeline Summary**), **Category Breakdown**, and **Cash Flow (Liquidity)** (external inflows/outflows across liquid accounts excluding internal transfers).
   - **Net Worth & Balances** — **Net Worth Over Time** (2D account-by-period Pivot Grid + multi-series or overview chart) and **Account Balances** (point-in-time balance sheet grouped by **Account Type** or **Institution**).
   - **Transactions & Audits** — **Itemized Transactions**, **Tax Transactions** (splits touching `Tax=Yes` categories/accounts), **Transactions by Payee**, **Transactions by Tag**, and printable **Reconciliations** proofs.
   - **Budgets** — **Budget vs. Actual** with Period/YTD/Full-Year variance and over-budget highlights.
   - **Investments** — **Investment Performance**, **Investment Holdings & IRR** (Annualized XIRR % and money-weighted return metrics), and **Capital Gains** (`FIFO` / `Average Cost`, Short-Term vs. Long-Term).
   - **Forecast** — **Cash Flow Forecast** (5-tab cash-flow & Net Worth projection workspace; see **[Tutorial 07](07-budgets-and-forecasting.md)**).
3. Use the top report header chrome on any report to show or hide the **`Chart`** (`chartbydefault` on saved `.kmy` reports), toggle **★ Favorite**, open **Configure…**, **Save As…**, export **CSV**, or **Print / PDF** (which automatically hides the catalog sidebar and controls).
4. **Adaptive 2D Pivot Grid vs. Timeline Summary:** On **Income & Expenses** and **Net Worth Over Time**, ranges of `<= 24` periods display a full **2D Pivot Grid** with sticky category/account labels and optional row/column totals; wider ranges (`> 24` periods, such as 5 years of monthly buckets) automatically switch to a compact vertical **Timeline Summary**, and you can switch manually anytime via the **`Pivot Grid` | `Timeline`** toggle above the table.
5. **Click-to-Drilldown:** Click any chart bar, line point, pie/ring slice, 2D pivot cell, or table row to jump straight into **Ledgers** focused on those exact transactions or accounts.

<!-- screenshot
id: t06-category-pie-chart
view: reports
theme: light
steps:
  - click: report-tab-category-breakdown
  - click: report-configure-btn
  - click: report-cfg-tab-layout
  - select: report-cfg-chart
    value: pie
  - click: report-cfg-apply-btn
annotations:
  - badge: 1
    target: te-financial-chart
    subbox: [0.02, 0.15, 0.58, 0.80]
    label: Click any slice to drill down
    placement: right
  - badge: 2
    testid: report-cat-row-A000028
    label: Click row to open register
    placement: bottom
-->

![Category Breakdown with Interactive Chart and Click-to-Drilldown](./images/t06-category-pie-chart.png)

---

## 2. Itemized Transactions & Automatic Running Balance

1. Under **Transactions & Audits**, select **Itemized Transactions**.
2. Choose a **Group by** dimension (`Account`, `Category`, `Payee`, `Tag`, `Month`, `Reconcile State`, or `None (Flat)`).
3. Whenever rows are grouped by **Account** (or filtered to a single account), TwinEntry automatically displays a **Running Balance** column computed from your opening balance prior to the report's start date, alongside exact `Rational` per-group subtotals and the grand total.
4. Click any row to jump directly to that transaction in its account ledger, or click **CSV** to export the grouped report.

<!-- screenshot
id: t06-itemized-transactions
view: reports
theme: light
steps:
  - click: report-tab-transactions
annotations:
  - badge: 1
    target: "te-transaction-report .toolbar-group"
    nth: 0
    label: Group by Account + Running Balance
    placement: right
    tone: ok
  - badge: 2
    testid: tx-report-row
    nth: 4
    label: Click any row to open ledger
    placement: bottom
  - badge: 3
    testid: tx-report-group
    nth: 2
    subbox: [0.83, 0.03, 0.16, 0.22]
    label: Exact Rational group subtotal
    placement: left
    tone: ok
-->

![Itemized Transactions Report Grouped by Account with Running Balance](./images/t06-itemized-transactions.png)

---

## 3. Configuring & Saving Custom Reports

1. Click **`Configure…`** (or **`Save As…`**) in the report header to open the **Configure Report** modal.
2. On the **Filters (8 Dimensions)** tab, combine criteria across **Text, Date & Amount** (supports case-sensitive, regex, and _Does not contain_), **Accounts**, **Categories**, **Payees & Tags** (including _No payee_), and **State & Type** (`Not reconciled` / `Cleared` / `Reconciled` / `Frozen`; `Payments` / `Deposits` / `Transfers`; balanced vs. unbalanced).
3. Switch to **Report Layout & Chart** to give the report a name, optional comment, grouping, detail level, chart type (Bar, Line, Stacked, **Pie**, or **Ring**), linked budget (for Budget vs. Actual reports), and **★ Pin to Favorites**.
4. Use the **Report Period Bar** above any time-series or categorical report to pick **Calendar Year** or custom **Fiscal Year** start months, YTD, or explicit date ranges.
5. Click **Apply (Preview)** to test without saving, or **Save Report** / **Save As Copy…** to store it in `<REPORTS>`.

<!-- screenshot
id: t06-report-configure
view: reports
theme: light
steps:
  - click: report-tab-transactions
  - click: report-configure-btn
  - fill: filter-text-input
    value: Ballard
annotations:
  - badge: 1
    testid: report-cfg-tab-layout
    label: Layout, chart & ★ favorite
    placement: left
  - badge: 2
    testid: filter-text-input
    label: 8-dimension filter criteria
    placement: right
  - badge: 3
    testid: report-cfg-save-btn
    label: Persist in .kmy <REPORTS>
    placement: bottom
    tone: ok
-->

![Configure Report Modal with 8-Dimension Filter Panel](./images/t06-report-configure.png)

---

## 4. Global Find Transactions (`Cmd/Ctrl + Shift + F`)

1. Press **`Cmd/Ctrl + Shift + F`** from anywhere in TwinEntry (or click **`Find`** in the topbar, or choose **Find Transactions…** in `Cmd/Ctrl + K`).
2. Use the same 8-dimension filter tabs to search across all accounts with live matching counts and net totals.
3. Click any matching row to jump straight to that transaction in its account register, or click **`Save as Report…`** to turn your ad-hoc search into a saved Itemized Transaction Report.

<!-- screenshot
id: t06-find-transactions
view: home
theme: light
steps:
  - click: find-transactions-btn
  - fill: filter-text-input
    value: Ballard
annotations:
  - badge: 1
    testid: filter-text-input
    label: Search text, regex, dates & tags
    placement: right
  - badge: 2
    testid: find-save-as-report-btn
    label: Save search as custom report
    placement: left
  - badge: 3
    testid: find-result-row
    nth: 2
    label: Click row to jump to ledger
    placement: bottom
    tone: ok
-->

![Global Find Transactions Modal with Live Results](./images/t06-find-transactions.png)

---

## 5. Specialized Reports: Account Balances, Cash Flow, Tax, Investments & Budgets

### Point-in-Time Account Balances (`Account Type` / `Institution`)

1. Under **Net Worth & Balances** in the Reports Catalog, open **Account Balances** (also maps KMyMoney `querytable` reports with `rowtype="accounttype"` or `rowtype="institution"`).
2. Switch **Group by** between **`Account Type`** (`Checking`, `Savings`, `Investment`, `Credit Card`, `Loan`, etc., with child stock holdings rolled into their parent investment accounts) and **`Institution`**.
3. Inspect each group's exact `Rational` subtotal alongside the **Net Worth** grand total as of the Period Bar's **To** date, click **`CSV`** to export, or click any account row to open its register directly.

<!-- screenshot
id: t06-account-balances
view: reports
theme: light
viewport:
  width: 1440
  height: 1030
steps:
  - click: report-tab-account-balances
annotations:
  - badge: 1
    testid: acct-balances-group-by
    label: Group by Account Type or Institution
    placement: right
  - badge: 2
    testid: acct-balances-grand-total
    label: Exact Rational Net Worth total
    placement: bottom
    tone: ok
-->

![Account Balances Grouped by Account Type with Net Worth Total](./images/t06-account-balances.png)

### Realized Capital Gains (`FIFO` / `Average Cost`)

1. Under **Investments** in the Reports Catalog, open **Capital Gains**.
2. Toggle between **`FIFO`** (First-In, First-Out) and **`Average Cost`** lot-matching methods, and optionally narrow the table to a single investment account using the searchable account picker.
3. Review each realized disposal's **Acquired** and **Sold** dates, **Term** (`Short-Term` vs. `Long-Term` holding period), **Proceeds**, **Cost Basis**, and **Realized Gain / (Loss)**, plus separate Short-Term and Long-Term summary totals at the top.
4. Click **`Export CSV`** to download the lot-level capital gains schedule for tax preparation.

<!-- screenshot
id: t06-capital-gains-report
view: reports
theme: light
steps:
  - click: report-tab-capital-gains
annotations:
  - badge: 1
    testid: cg-method-fifo
    label: FIFO vs. Average Cost basis
    placement: top
  - badge: 2
    testid: cg-export-csv-btn
    label: Export tax lot CSV schedule
    placement: left
-->

![Capital Gains & Lot Cost Basis Report](./images/t06-capital-gains-report.png)

### Budget vs. Actual Variance

1. Under **Budgets** in the Reports Catalog, open **Budget vs. Actual**.
2. Select which saved **Budget** to compare and choose the comparison window (**Selected Month**, **Year-to-Date**, or **Full Year**).
3. Inspect each Income and Expense category's **Budgeted**, **Actual**, **Variance**, and **% Used** column—categories exceeding their budget are highlighted immediately.
4. Click any category row to drill down into the underlying transactions in **Ledgers**, or click **`Export CSV`** / **`Print / PDF`** to share the variance report.

<!-- screenshot
id: t06-budget-vs-actual
view: reports
theme: light
steps:
  - click: report-tab-budget-vs-actual
annotations:
  - badge: 1
    testid: bva-period-select
    label: Compare Month, YTD, or Full Year
    placement: top
  - badge: 2
    testid: bva-export-csv
    label: Export CSV
    placement: bottom
    offset: [14, 12]
  - badge: 3
    target: "te-budget-vs-actual-report tr.total-row"
    nth: 1
    label: Category rollups & click-to-drilldown
    placement: bottom
    tone: ok
-->

![Budget vs. Actual Report](./images/t06-budget-vs-actual.png)

### Cash Flow (Liquidity)

1. Under **Income & Expenses** in the Reports Catalog, open **Cash Flow (Liquidity)**.
2. Inspect the **Total Inflows**, **Total Outflows**, and **Net Cash Flow** KPI cards summarizing external cash movement across liquid accounts (`checking`, `savings`, `cash`, `money-market`, and `credit-card`).
3. TwinEntry automatically excludes internal transfers between your own liquid accounts (reporting the excluded transfer count in the toolbar) so moving money between checking and savings never inflates cash flow.
4. Click any row to jump directly to that transaction in **Ledgers**, or export to **CSV** / **Print / PDF**.

<!-- screenshot
id: t06-cash-flow-report
view: reports
theme: light
steps:
  - click: report-tab-cash-flow
annotations:
  - badge: 1
    testid: cash-flow-kpi-net
    label: Net external liquidity flow
    placement: top
    offset: [0, -8]
    tone: ok
  - badge: 2
    testid: cash-flow-excluded-count
    label: Internal liquid transfers excluded
    placement: left
  - badge: 3
    testid: cash-flow-row
    nth: 0
    label: Click row to drill into ledger
    placement: bottom
    tone: ok
-->

![Cash Flow (Liquidity) Report Excluding Internal Transfers](./images/t06-cash-flow-report.png)

### Tax Transactions (`Tax=Yes`)

1. Open **Categories** from the left navigation rail, click **`Edit`** on any tax-relevant income or expense category (for example, `Mortgage Interest` or `Charitable Donations`), check **`Tax-related (Tax=Yes)`**, and click **`Save Changes`** (persisted losslessly in KMyMoney XML).
2. Under **Transactions & Audits** in the Reports Catalog, open **Tax Transactions**.
3. Review the **Taxable Income**, **Tax Expenses**, and **Net Tax Total** KPI cards in your base currency, toggle **Group by** between **`Category`** and **`Payee`**, click any row to jump to the underlying split in **Ledgers**, or click **`CSV`** to export your tax-year schedule.

<!-- screenshot
id: t06-tax-transactions-report
view: categories
theme: light
viewport:
  width: 1620
  height: 920
steps:
  - click: edit-category-btn-A000023
  - click: category-tax-related-checkbox
  - click: category-modal-save-btn
  - click: nav-reports
  - click: report-tab-tax-transactions
annotations:
  - badge: 1
    testid: tax-report-group-payee
    label: Group by Category or Payee
    placement: right
    offset: [6, 0]
  - badge: 2
    testid: tax-report-kpi-expense
    label: Tax-flagged total in base currency
    placement: top
    offset: [0, -8]
    tone: warn
  - badge: 3
    testid: tax-report-row
    nth: 3
    label: Click row to open ledger
    placement: bottom
    offset: [0, 44]
    tone: ok
-->

![Tax Transactions Report Grouped by Tax-Flagged Category](./images/t06-tax-transactions-report.png)

### Investment Holdings & IRR (`XIRR`)

1. Under **Investments** in the Reports Catalog, open **Investment Holdings & IRR**.
2. Switch **Group by** between **`Investment Account`** and **`Security Type`**.
3. Inspect each holding's **Shares**, **Starting Value**, **Net Invested**, **Dividends / Income**, **Ending Value**, **Total Return**, **Return %**, and **Annualized IRR (XIRR) %** alongside group subtotals and **Total Portfolio** totals, or click any row to open that security's ledger.

<!-- screenshot
id: t06-investment-performance-irr
view: reports
theme: light
steps:
  - click: report-tab-investment-performance
  - click: reports-catalog-toggle
annotations:
  - badge: 1
    testid: inv-perf-group-security-type
    label: Group by Account or Security Type
    placement: right
  - badge: 2
    testid: inv-perf-portfolio-total
    subbox: [0.74, 0.05, 0.255, 0.90]
    label: Total Return, Return % & IRR (XIRR)
    placement: bottom
    offset: [-28, 0]
    tone: ok
  - badge: 3
    testid: inv-perf-portfolio-total
    subbox: [0.005, 0.05, 0.72, 0.90]
    label: Exact Rational portfolio totals
    placement: bottom
    tone: ok
-->

![Investment Holdings & Annualized IRR (XIRR) Report](./images/t06-investment-performance-irr.png)
