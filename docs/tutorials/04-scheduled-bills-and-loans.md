# 04. Scheduled Bills & Amortized Loans

If you manage your finances primarily through recurring bills, paychecks, and loan payments rather than bank file downloads, TwinEntry's scheduler keeps upcoming cash flow front-and-center.

<!-- screenshot
scene: t04-schedules-and-loans
theme: light
-->

![Scheduled Transactions & Amortized Loans](./images/t04-schedules-and-loans.png)

---

## 1. Entering, Editing, and Skipping Schedules

- **Home** (next 30 days) and **Scheduled** (next 60 days) highlight overdue items in red (`Overdue Nd`) and weekend-adjusted due dates (`Move Before` / `Move After`).
- **Fixed vs. Variable Schedules:**
  - For **fixed** schedules, clicking **`Post Now`** (or **`Post`**) posts the occurrence immediately into the ledger and advances `nextDueDate` (click **`Adjust & Post…`** if you want to tweak a single occurrence's date, accounts, or splits before posting).
  - For **variable** (`fixed = false`) schedules, clicking **`Review & Post…`** opens the confirmation dialog so you can adjust exact bill amounts, change the funding or category accounts, add/remove splits, or (on loan schedules) add a one-time **Extra Principal** payment with a live principal/interest split preview. Whenever you modify the template or post date, contextual checkboxes let you optionally update the recurring schedule template and/or shift future schedule dates in the same undoable step.
- **Safe Overdue `autoEnter` Banner:** TwinEntry never silently modifies your `.kmy` file on open. Instead, if overdue `autoEnter` schedules exist as of today, a top banner offers one-click **`Enter N Overdue`** batch entry (fully undoable with `Cmd/Ctrl + Z`).
- **Full In-Place Schedule Editor:** Click **`+ New Schedule`** or **`Edit`** on any row in **Scheduled** to configure frequency + multiplier, start/next/end dates, weekend rules, `lastDayInMonth`, `fixed`, `autoEnter`, payee, memo, and multi-split templates.
- **Calendar View & Inline Ledger Rows:** Toggle **`List | Calendar`** in **Scheduled** for a monthly grid with daily net cash impact and click-to-enter/skip actions. In any account's **Ledger**, overdue and due-today scheduled transactions appear automatically as muted italic rows at the bottom of the register with projected balances and inline **`Post`**, **`Adjust…`** / **`Review & Post…`**, and **`Skip`** buttons (or check **`Upcoming`** in the Ledger toolbar to also preview future occurrences for the next 30 days).

<!-- screenshot
scene: t04-schedule-editor
theme: light
-->

![Full In-Place Schedule Editor Modal](./images/t04-schedule-editor.png)

<!-- screenshot
scene: t04-enter-schedule
theme: light
-->

![Enter Variable Schedule Confirmation Dialog](./images/t04-enter-schedule.png)

<!-- screenshot
scene: t04-ledger-inline-schedule
theme: light
-->

![Overdue Scheduled Transaction Inline in Account Ledger](./images/t04-ledger-inline-schedule.png)

<!-- screenshot
scene: t04-schedule-calendar
theme: light
-->

![Monthly Scheduled Transactions Calendar View](./images/t04-schedule-calendar.png)

---

## 2. Creating, Editing, and Analyzing Amortized Loans

1. Open the unified **Loan Dialog** from **Accounts** (`+ New Loan` / `Loan Details`), any **Loan Ledger** header (`Loan Details…`), or **Scheduled** (`+ New Loan` / `Edit Loan` / `Amortization`).
2. Choose **Borrowing (Liability Loan)** (`loan`) or **Lending (Asset Loan)** (`asset-loan`), then enter the **Loan Name**, **Principal Amount**, **Annual Interest Rate (%)**, **Term (Months)**, optional **Balloon / Final Payment**, and **Payment Frequency**.
3. Optionally add recurring **Escrow & Additional Fees** splits (such as property tax, homeowner's insurance, or PMI)—TwinEntry preserves these splits on every scheduled payment and balances the payment-account split automatically.
4. **Recording Variable Rate Changes (`ir-YYYY-MM-DD`):** In Edit mode, use **+ Record Rate Change** to add a new effective date and interest rate. TwinEntry automatically recalculates the new periodic P&I payment from your current unpaid balance and remaining term (with a manual override field) without ever altering already-posted transactions.
5. **Amortization & Extra-Principal Payoff Calculator:** Switch to the **Amortization & Payoff** tab to inspect the full exact-`Rational` payment schedule and simulate adding extra monthly principal to see total interest and payments saved.

<!-- screenshot
scene: t04-loan-details
theme: light
-->

![Unified Loan Dialog — Loan Details Tab](./images/t04-loan-details.png)

<!-- screenshot
scene: t04-loan-amortization
theme: light
-->

![Unified Loan Dialog — Amortization & Extra-Principal Payoff Tab](./images/t04-loan-amortization.png)
