# 04. Scheduled Bills & Amortized Loans

If you manage your finances primarily through recurring bills, paychecks, and loan payments rather than bank file downloads, TwinEntry's scheduler keeps upcoming cash flow front-and-center.

<!-- screenshot
id: t04-schedules-and-loans
view: scheduled
theme: light
annotations:
  - badge: 1
    testid: sched-enter-SCH000003
    nth: 1
    label: Post fixed payment in 1 click
    placement: bottom
  - badge: 2
    target: "[data-doc-region='schedules-directory'] tbody tr"
    nth: 1
    subbox: [0.005, 0.12, 0.175, 0.76]
    label: Variable amount prompts on entry
    placement: top
    offset: [255, -68]
    tone: warn
  - badge: 3
    testid: amortization-loan-btn-A000009
    label: Loan payoff & amortization
    placement: bottom
    tone: ok
-->

![Scheduled Transactions & Amortized Loans](./images/t04-schedules-and-loans.png)

---

## 1. Entering, Editing, and Skipping Schedules

- **Home** (next 30 days by default, customizable from `1–365` days in **Settings → General**) and **Scheduled** (next 60 days) highlight overdue items in red (`Overdue Nd`) and weekend/holiday-adjusted due dates (`Move Before` / `Move After`).
- **Regional Bank Holiday Calendars:** Open **`Settings`** → **`General`** and choose a **Holiday Weekend-Shift Region** (**`None (weekends only)`**, **`United States (Federal)`**, **`United Kingdom (England & Wales)`**, **`Canada (Federal)`**, or **`Eurozone (ECB TARGET2)`**). Schedules using **`Move After Weekend`** or **`Move Before Weekend`** automatically skip both weekends and recognized bank holidays consistently across **Home**, **Scheduled**, **Ledgers**, and **Cash Flow Forecast**.
- **Fixed vs. Variable Schedules:**
  - For **fixed** schedules, clicking **`Post Now`** (or **`Post`**) posts the occurrence immediately into the ledger and advances `nextDueDate` (click **`Adjust & Post…`** if you want to tweak a single occurrence's date, accounts, or splits before posting).
  - For **variable** (`fixed = false`) schedules, clicking **`Review & Post…`** opens the confirmation dialog so you can adjust exact bill amounts, change the funding or category accounts, add/remove splits, or (on loan schedules) add a one-time **Extra Principal** payment with a live principal/interest split preview. Whenever you modify the template or post date, contextual checkboxes let you optionally update the recurring schedule template and/or shift future schedule dates in the same undoable step.
- **Safe Overdue `autoEnter` Banner:** TwinEntry never silently modifies your `.kmy` file on open. Instead, if overdue `autoEnter` schedules exist as of today, a top banner offers one-click **`Enter N Overdue`** batch entry (fully undoable with `Cmd/Ctrl + Z`).
- **Full In-Place Schedule Editor & Multi-Split Sum Verification:** Click **`+ New Schedule`** or **`Edit`** on any row in **Scheduled** to configure frequency + multiplier, start/next/end dates, weekend rules, `lastDayInMonth`, `fixed`, `autoEnter`, payee, memo, and multi-split templates. Both the **Schedule Editor** and the **Enter Scheduled Transaction** dialog show a live **`Net on <Account>`** sum badge above the split rows; whenever a schedule has two or more splits (such as a paycheck with gross pay, tax withholdings, and retirement contributions, or a split utility bill), an **Expected Net** bar appears above the splits with **`= Splits Sum`**, a live **`Unassigned`** / **`✓ Matched`** check, and per-row **`Remainder`** buttons, requiring the expected net total to match the sum of all splits before saving or posting.
- **Calendar View & Inline Ledger Rows:** Toggle **`List | Calendar`** in **Scheduled** for a monthly grid with daily net cash impact and click-to-enter/skip actions. In any account's **Ledger**, overdue and due-today scheduled transactions appear automatically as muted italic rows at the bottom of the register with projected balances and inline **`Post`**, **`Adjust…`** / **`Review & Post…`**, and **`Skip`** buttons (or check **`Upcoming`** in the Ledger toolbar to also preview future occurrences for the next 30 days).

<!-- screenshot
id: t04-schedule-editor
view: scheduled
theme: light
steps:
  - click: edit-schedule-btn-SCH000001
annotations:
  - badge: 1
    testid: se-fixed-checkbox
    label: Fixed vs. variable prompt
    placement: left
  - badge: 2
    testid: se-autoenter-checkbox
    label: Safe overdue banner opt-in
    placement: left
  - badge: 3
    testid: se-save-btn
    label: Save recurring template
    placement: left
    tone: ok
-->

![Full In-Place Schedule Editor Modal](./images/t04-schedule-editor.png)

<!-- screenshot
id: t04-enter-schedule
view: scheduled
theme: light
steps:
  - click: sched-enter-SCH000002
    nth: 0
  - fill: es-post-date-input
    value: "2026-04-20"
  - fill: es-split-amount-0
    value: "168.50"
  - click: es-add-split-btn
  - pickAccount: es-split-account-1
    account: A000024
    filter: util
  - fill: es-split-amount-0
    value: "120.00"
  - click: split-remainder-1
annotations:
  - badge: 1
    testid: es-post-date-input
    label: Adjusted payment date
    placement: left
  - badge: 2
    testid: es-total-bar
    label: Expected net & splits sum check
    placement: left
    tone: ok
  - badge: 3
    testid: es-update-schedule-box
    label: Optional template & date sync
    placement: bottom
    tone: warn
-->

![Enter Variable Schedule Confirmation Dialog](./images/t04-enter-schedule.png)

<!-- screenshot
id: t04-ledger-inline-schedule
view: ledgers
theme: light
annotations:
  - badge: 1
    testid: toggle-upcoming-schedules-checkbox
    label: Preview next 30d schedules
    placement: bottom
  - badge: 2
    testid: ledger-sched-row-SCH000001
    label: Overdue row with projected balance
    placement: bottom
    tone: warn
  - badge: 3
    testid: ledger-inline-post-SCH000001
    label: Post, Adjust, or Skip inline
    placement: top
    tone: ok
-->

![Overdue Scheduled Transaction Inline in Account Ledger](./images/t04-ledger-inline-schedule.png)

<!-- screenshot
id: t04-schedule-calendar
view: scheduled
theme: light
steps:
  - click: sched-view-calendar-btn
  - click: cal-occ-SCH000001-2026-04-13
annotations:
  - badge: 1
    testid: sched-view-calendar-btn
    label: Switch List / Calendar
    placement: bottom
  - badge: 2
    testid: cal-occ-SCH000001-2026-04-13
    label: Click occurrence chip
    placement: right
    tone: warn
  - badge: 3
    testid: cal-selected-detail
    label: Post, Adjust, or Skip occurrence
    placement: top
    tone: ok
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
id: t04-loan-details
view: scheduled
theme: light
steps:
  - click: open-loan-wizard-btn
annotations:
  - badge: 1
    testid: loan-rate-input
    label: Annual rate & term
    placement: bottom
  - badge: 2
    testid: loan-payment-input
    label: Solved exact Rational P&I
    placement: left
    tone: ok
  - badge: 3
    testid: create-loan-submit-btn
    label: Create loan & schedule
    placement: left
    tone: ok
-->

![Unified Loan Dialog — Loan Details Tab](./images/t04-loan-details.png)

<!-- screenshot
id: t04-loan-amortization
view: scheduled
theme: light
steps:
  - click: open-loan-wizard-btn
  - click: loan-tab-amortization
  - fill: loan-whatif-extra-input
    value: "250"
annotations:
  - badge: 1
    testid: loan-tab-amortization
    label: Amortization & Payoff tab
    placement: right
  - badge: 2
    testid: loan-whatif-extra-input
    label: Extra monthly principal
    placement: top
  - badge: 3
    testid: loan-payoff-savings
    subbox: [0.01, 0.08, 0.44, 0.84]
    label: Interest & payments saved
    placement: right
    tone: ok
-->

![Unified Loan Dialog — Amortization & Extra-Principal Payoff Tab](./images/t04-loan-amortization.png)
