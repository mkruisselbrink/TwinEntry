# 07. Budgets & Cash Flow Forecasting

TwinEntry's **Budgets** workspace gives you full KMyMoney `<BUDGETS>` compatibility for household calendar-year budgets and nonprofit/PTA fiscal-year budgets (starting on any month, such as July or October), and pairs directly with the 5-tab **Cash Flow Forecast** workspace to project account balances, limit alerts, and future budget variance.

---

## 1. Creating or Seeding a New Budget

1. Open **Budgets** from the left navigation rail and click **`+ New Budget`**.
2. Enter a budget name (for example, `2026 Household` or `FY 2026–2027`) and choose the **Start Month** and **Start Year**.
3. Pick how to initialize allocations:
   - **Start blank (assign categories manually)** — Start with `$0.00` across all categories.
   - **Copy from an existing budget** — Copy allocations from a prior budget and adjust individual lines.
   - **Seed monthly averages from prior 12 months' actuals** — Fill each category with its prior-year monthly average.
   - **Seed month-by-month seasonality from prior 12 months' actuals** — Preserve seasonal spikes (such as winter heating or annual insurance premiums) month by month.
4. Click **Create Budget**.

<!-- screenshot
id: t07-new-budget-dialog
view: budgets
theme: light
steps:
  - click: new-budget-btn
annotations:
  - badge: 1
    testid: new-budget-month-select
    label: Calendar or fiscal start month
    placement: left
  - badge: 2
    testid: new-budget-mode-select
    label: Blank, copy, or seed from actuals
    placement: left
  - badge: 3
    testid: new-budget-submit
    label: Create 12-month budget
    placement: bottom
    tone: ok
-->

![New Budget Dialog with Fiscal-Year Start and Actuals Seeding](./images/t07-new-budget-dialog.png)

---

## 2. Assigning Category Allocations

1. Select any Income or Expense category in the left tree to edit its allocation in the right panel.
2. Choose an allocation mode:
   - **Monthly Fixed** — One fixed amount applied to all 12 months.
   - **Yearly Total** — An annual total evenly distributed across the 12-month budget period.
   - **Month-by-Month** — Custom exact `Rational` amounts for each individual month.
3. Enable **Include Subaccounts** on a parent category when you want child categories to roll up into a single parent target (TwinEntry prevents double-counting if child categories carry their own explicit allocations).

---

## 3. Tracking Variance with Budget vs. Actual

1. Click **`Budget vs. Actual Report →`** in the Budgets toolbar (or open **Reports → Budgets → Budget vs. Actual**).
2. Switch between **Selected Month**, **YTD**, and **Full Year** to spot over-budget categories early, and click any category row to drill straight into its register transactions.
3. When you save your `.kmy` file (`Cmd/Ctrl + S`), every budget and period allocation writes back losslessly to `<BUDGETS>` XML for seamless coexistence with desktop KMyMoney.

---

## 4. Cash Flow Forecast (5-Tab Workspace & Forecast Pivots)

Open **Reports → Forecast → Cash Flow Forecast** (or click **`Forecast Report →`** from the Home Dashboard's **Account / Net Worth Forecast Summary** widget) to project balances 90, 180, or 365 days ahead:

1. **Choose Projection Method & Horizon:** Toggle between **`Scheduled & Future`** (projecting future-dated transactions plus recurring schedules with holiday weekend-shifting) and **`History Moving Average`** (projecting average daily cash flows from your past `30`, `60`, `90`, or `180` days), and adjust **Cycle** (`7` / `14` / `30` / `90` days), **Horizon**, and the linked **Budget**.
2. **Explore the 5 Forecast Tabs:**
   - **`Summary`** — Shows Starting balance, each Cycle's closing balance, Ending balance, Net Change, **Net Worth** totals, and automatic **Balance Limit Alerts** banners/badges (`Low Warning`, `Below Minimum`, `Credit Warning`, `Over Credit Limit`) whenever any account is projected to cross its configured thresholds.
   - **`Details`** — Displays per-date projected balances and daily net-change deltas (`+` / `-`) across the horizon.
   - **`Advanced`** — Summarizes per-cycle **Min**, **Max**, and **Avg** balances for each account to help spot mid-cycle cash dips before payday.
   - **`Budget Forecast`** — Compares monthly projected actuals against your selected budget with `On Track` / `Over Budget` badges and click-to-drilldown.
   - **`Chart`** — Plots multi-series projected account and Net Worth trajectories across the horizon.
3. **Forecast Pivot Reports (`Configure…` / `Save As…`):** On saved **Cash Flow Forecast**, **Income vs. Expenses**, or **Net Worth Over Time** reports, open **`Configure…` → `Report Layout & Chart`** to enable **Include Forecast**, **Include Schedules**, **Include Actuals**, or **Use Moving Average** (`Moving Average History (Days)`), persisting losslessly in KMyMoney `<REPORTS>` XML.

<!-- screenshot
id: t07-forecast-summary
view: reports
theme: light
steps:
  - click: report-tab-forecast
annotations:
  - badge: 1
    testid: forecast-method-moving-average
    label: Scheduled vs. Moving Average
    placement: bottom
    offset: [175, 4]
  - badge: 2
    testid: forecast-tab-chart
    label: 5 Forecast views
    placement: right
  - badge: 3
    testid: forecast-summary-total
    label: Projected Net Worth per cycle
    placement: bottom
    tone: ok
-->

![5-Tab Cash Flow Forecast — Summary View](./images/t07-forecast-summary.png)

<!-- screenshot
id: t07-forecast-chart
view: reports
theme: light
steps:
  - click: report-tab-forecast
  - click: forecast-tab-chart
annotations:
  - badge: 1
    testid: forecast-horizon-select
    label: Adjust 90 / 180 / 365d horizon
    placement: bottom
  - badge: 2
    testid: forecast-panel-chart
    subbox: [0.02, 0.30, 0.96, 0.68]
    label: Multi-series Net Worth & account curves
    placement: bottom
    tone: ok
-->

![Cash Flow Forecast — Multi-Series Net Worth & Account Trajectory Chart](./images/t07-forecast-chart.png)
