# 07. Creating Annual & Fiscal-Year Budgets

TwinEntry's **Budgets** workspace gives you full KMyMoney `<BUDGETS>` compatibility for household calendar-year budgets and nonprofit/PTA fiscal-year budgets (starting on any month, such as July or October).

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
