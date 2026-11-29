# 03. Reconciling Bank & Credit Card Statements

Monthly statement reconciliation verifies that your cleared ledger entries match your institution's official statement ending balance to the cent.

<!-- screenshot
id: t03-reconcile-setup
view: ledgers
theme: light
steps:
  - click: start-reconcile-btn
annotations:
  - badge: 1
    testid: reconcile-ending-input
    label: Official statement ending balance
    placement: right
  - badge: 2
    testid: reconcile-interest-amount-input
    label: Optional statement interest or fee
    placement: left
  - badge: 3
    testid: reconcile-setup-continue-btn
    label: Enter register reconciliation mode
    placement: bottom
    tone: ok
-->

![Statement Reconciliation Setup Modal](./images/t03-reconcile-setup.png)

<!-- screenshot
id: t03-reconcile-banner
view: ledgers
theme: light
region: reconcile-banner
padding:
  top: 10
  right: 12
  bottom: 42
  left: 12
steps:
  - click: start-reconcile-btn
  - click: reconcile-setup-continue-btn
annotations:
  - badge: 1
    testid: reconcile-difference-badge
    label: Difference reaches $0.00
    placement: bottom
    tone: ok
  - badge: 2
    testid: edit-reconcile-setup-btn
    label: Edit statement date or balance
    placement: bottom
  - badge: 3
    testid: finish-reconcile-btn
    label: Promote cleared splits to Reconciled (R)
    placement: bottom
    tone: ok
-->

![Statement Reconciliation Banner](./images/t03-reconcile-banner.png)

---

## 1. Step-by-Step Reconciliation Workflow

1. Open the target checking, savings, or credit card account in **Ledgers** and click **`Reconcile…`** in the top-right toolbar.
2. In the **Reconcile Account** modal dialog:
   - Verify **Last Reconciled** and **Starting Balance** match your prior statement's closing balance (or click **`History…`** to inspect past reconciliations).
   - Set **Statement Date** (after your last reconciled statement date) and enter **Ending Statement Balance**.
   - Optionally enter **Bank Interest Earned** and/or **Bank Charges / Service Fee** from the statement — TwinEntry automatically posts them as **Cleared (`C`)** entries on the statement date when you click **`Continue to Reconcile`**.
3. Back in the register, mark each transaction that appears on your statement as **Cleared (`C`)**:
   - Click the **`·` / `C`** pill in the **C/R** column, or navigate rows with `ArrowUp` / `ArrowDown` and press `Space` or `C` (optionally tick **Hide reconciled** to focus on uncleared items, or click **`Statement Info…`** to adjust the statement date/balance).
   - Direct clicks in the register toggle strictly between **`·`** (Not Reconciled) and **`C`** (Cleared); **`R`** (Reconciled) is locked to completed statements.
4. Watch the **Difference** badge count down to **`$0.00`**. Once balanced, **`Finish Reconciliation`** turns active — click it to promote all cleared items on or before the statement date to **Reconciled (`R`)** and record the statement in the account's reconciliation history (or click **`Postpone`** to keep your cleared `C` checkmarks and resume later).

---

## 2. Statement Dividers, Reconciliation History & Reverting a Statement

- **Inline Statement Dividers:** Unfiltered account registers display a **`✓ Reconciled YYYY-MM-DD · Statement Balance`** divider bar after each completed statement (toggleable via the **`Statements`** checkbox in the ledger toolbar), with a 1-click **`Report →`** link to that statement's reconciliation report.
- **Inspecting Past Statements & Reconciliation Reports:** Click **`History`** in the ledger toolbar (or **`Reconciliations`** on any account in **Accounts**) to view every past statement date, ending balance, and reconciled split count. Click any statement date (or **`Report`**) to open its full **Account Reconciliation Report** in **Reports → Reconciliations** (showing Statement Beginning/Ending Balances, itemized Cleared vs. Uncleared Payments and Deposits as of the statement date, and **`Print / Save PDF`**), or click **`View Splits`** to filter the register.
- **Reverting `R` → `C`:** If you need to redo a reconciliation, open **`History`** and click **`Delete Latest`** on the most recent statement — its **`R`** splits revert cleanly back to **Cleared (`C`)** so you can adjust and re-reconcile. Editing the date, account, or amount of an already-reconciled split (or deleting it) prompts for confirmation first so you never alter a past statement balance by accident.

<!-- screenshot
id: t03-reconciliation-report
view: reports
theme: light
steps:
  - click: report-tab-reconciliation
  - pickAccount: rec-report-account-select
    account: A000001
    filter: pacific
annotations:
  - badge: 1
    testid: rec-report-statement-select
    label: Choose reconciled statement
    placement: bottom
  - badge: 2
    testid: rec-report-ending-bal
    label: Statement match
    placement: left
    tone: ok
  - badge: 3
    testid: report-print-btn
    label: Print or save statement PDF
    placement: bottom
-->

![Printable Account Reconciliation Statement Report](./images/t03-reconciliation-report.png)
