# 06. Interactive Reports, Custom Filters & Global Find

Every chart and table in the **Reports Hub** connects directly back to your underlying double-entry transactions, and every custom report you save persists losslessly inside your `.kmy` file's `<REPORTS>` section.

<!-- screenshot
scene: t06-reports-drilldown
theme: dark
pwaCopy: 02-investments-and-reports.png
-->

![Categorized Reports Hub — Income vs. Expenses](./images/t06-reports-drilldown.png)

---

## 1. Navigating the Categorized Reports Hub

1. Open **Reports** from the left navigation rail.
2. Use the collapsible **Reports Catalog** sidebar (or its instant **Search reports…** input) to switch between groups:
   - **★ Favorites** — Reports you have explicitly starred (`★`). Saved custom reports also appear automatically inside their matching category below (persisted in `<REPORTS>` XML).
   - **Income & Expenses** — **Income & Expenses** period bars + Net Savings trend and **Category Breakdown**.
   - **Net Worth & Balances** — **Net Worth Over Time** converted to base currency using historical FX/security prices.
   - **Transactions & Audits** — **Itemized Transactions**, **Transactions by Payee**, **Transactions by Tag**, and printable **Reconciliations** proofs.
   - **Budgets** — **Budget vs. Actual** with Period/YTD/Full-Year variance and over-budget highlights.
   - **Investments** — **Investment Performance** and **Capital Gains** (`FIFO` / `Average Cost`, Short-Term vs. Long-Term).
3. Use the top report header chrome on any report to toggle **★ Favorite**, open **Configure…**, **Save As…**, export **CSV**, or **Print / PDF** (which automatically hides the catalog sidebar and controls).
4. **Click-to-Drilldown:** Click any chart bar, line point, pie/ring slice, or table row to jump straight into **Ledgers** focused on those exact transactions.

<!-- screenshot
scene: t06-category-pie-chart
theme: light
-->

![Category Breakdown with Interactive Chart and Click-to-Drilldown](./images/t06-category-pie-chart.png)

---

## 2. Itemized Transactions & Automatic Running Balance

1. Under **Transactions & Audits**, select **Itemized Transactions**.
2. Choose a **Group by** dimension (`Account`, `Category`, `Payee`, `Tag`, `Month`, `Reconcile State`, or `None (Flat)`).
3. Whenever rows are grouped by **Account** (or filtered to a single account), TwinEntry automatically displays a **Running Balance** column computed from your opening balance prior to the report's start date, alongside exact `Rational` per-group subtotals and the grand total.
4. Click any row to jump directly to that transaction in its account ledger, or click **CSV** to export the grouped report.

<!-- screenshot
scene: t06-itemized-transactions
theme: light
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
scene: t06-report-configure
theme: light
-->

![Configure Report Modal with 8-Dimension Filter Panel](./images/t06-report-configure.png)

---

## 4. Global Find Transactions (`Cmd/Ctrl + Shift + F`)

1. Press **`Cmd/Ctrl + Shift + F`** from anywhere in TwinEntry (or click **`Find`** in the topbar, or choose **Find Transactions…** in `Cmd/Ctrl + K`).
2. Use the same 8-dimension filter tabs to search across all accounts with live matching counts and net totals.
3. Click any matching row to jump straight to that transaction in its account register, or click **`Save as Report…`** to turn your ad-hoc search into a saved Itemized Transaction Report.

<!-- screenshot
scene: t06-find-transactions
theme: light
-->

![Global Find Transactions Modal with Live Results](./images/t06-find-transactions.png)

---

## 5. Specialized Reports: Capital Gains & Budget vs. Actual

### Realized Capital Gains (`FIFO` / `Average Cost`)

1. Under **Investments** in the Reports Catalog, open **Capital Gains**.
2. Toggle between **`FIFO`** (First-In, First-Out) and **`Average Cost`** lot-matching methods, and optionally narrow the table to a single investment account using the searchable account picker.
3. Review each realized disposal's **Acquired** and **Sold** dates, **Term** (`ST` short-term vs. `LT` long-term holding period), **Proceeds**, **Cost Basis**, and **Realized Gain / (Loss)**, plus separate Short-Term and Long-Term summary totals at the top.
4. Click **`Export CSV`** to download the lot-level capital gains schedule for tax preparation.

<!-- screenshot
scene: t06-capital-gains-report
theme: light
-->

![Capital Gains & Lot Cost Basis Report](./images/t06-capital-gains-report.png)

### Budget vs. Actual Variance

1. Under **Budgets** in the Reports Catalog, open **Budget vs. Actual**.
2. Select which saved **Budget** to compare and choose the comparison window (**Selected Month**, **Year-to-Date**, or **Full Year**).
3. Inspect each Income and Expense category's **Budgeted**, **Actual**, **Variance**, and **% Used** progress bar—categories exceeding their budget are highlighted immediately.
4. Click any category row to drill down into the underlying transactions in **Ledgers**, or click **`Export CSV`** / **`Print / PDF`** to share the variance report.

<!-- screenshot
scene: t06-budget-vs-actual
theme: light
-->

![Budget vs. Actual Report](./images/t06-budget-vs-actual.png)
