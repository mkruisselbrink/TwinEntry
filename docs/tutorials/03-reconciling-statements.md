# 03. Importing & Reconciling Bank Statements

Monthly statement import and reconciliation bring in downloaded bank or credit card transactions locally (`OFX`, `QFX`, or `CSV`), match existing hand-entered checks, and verify that your cleared ledger entries tie out to your institution's official statement ending balance to the cent.

<!-- screenshot
id: t03-statement-import
view: ledgers
theme: light
steps:
  - click: ledger-import-statement-btn
  - click: paste-statement-summary
  - fill: statement-raw-textarea
    value: |
      Date,Check,Payee,Amount,Memo
      2026-04-13,1042,CHECK 1042,-248.60,Cleared check
      2026-04-14,,POS BALLARD MKT #04,-64.15,Seattle WA
      2026-04-14,,SQ *FREMONT ROASTERS,-8.75,Morning espresso
  - click: parse-pasted-statement-btn
annotations:
  - badge: 1
    testid: import-matched-count
    label: "Uncleared check #1042 matched (· → C)"
    placement: right
    tone: ok
  - badge: 2
    testid: import-row-2
    subbox: [0.18, 0.08, 0.36, 0.84]
    label: "Payee <MATCH> rule + auto-category"
    placement: bottom
    tone: ok
  - badge: 3
    testid: confirm-statement-import-btn
    label: "Commit entire import as 1 undoable batch"
    placement: bottom
    tone: accent
-->

![Bank Statement Import Modal with Check Matching and Payee Rules](./images/t03-statement-import.png)

---

## 1. Importing Bank & Credit Card Statements (`OFX` / `QFX` / `CSV`)

1. Open **Payees** (optional setup) to configure **Bank Import Matching Rules (`<PAYEE>`)** on recurring merchants:
   - Choose **`No auto-matching`**, **`Payee name (substring)`**, **`Payee name (exact)`**, or **`Match patterns`** (one substring or regular expression per line, such as `BALLARD MKT` or `SQ \*FREMONT ROASTERS`, stored losslessly in KMyMoney's `<PAYEE>` XML attributes).
   - Use **Test sample bank text** to verify live pattern matches before importing, and set **Default Category** so matched merchants categorize themselves automatically.
2. Open the target account in **Ledgers** and click **`Import…`** (or press `Cmd/Ctrl + K` → **`Import Bank Statement (OFX / QFX / CSV)…`**):
   - Choose a local **`.ofx`**, **`.qfx`** (SGML v1 or XML v2), or **`.csv`** file (or expand **Or paste OFX / QFX / CSV statement text**).
   - For **CSV** files, TwinEntry auto-detects the delimiter, date format (`YYYY-MM-DD`, `MM/DD/YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`), and signed vs. separate Outflow/Inflow columns—and saves any column adjustments per account in local browser storage for future imports.
3. Review the preview table before committing:
   - **`Duplicate (Skip)`** — Automatically skips rows whose `Split.bankId` (`FITID` or deterministic CSV hash) was already imported into this account.
   - **`Match Existing (· → C)`** — Matches hand-entered uncleared (`·`) transactions within the **Match Window (± days)** or by exact check number, attaching `bankId` and promoting the split to **Cleared (`C`)** without altering your multi-category splits.
   - **`Link Transfer`** — Links opposite-sign transfers already imported on the counterpart bank or credit card account instead of creating duplicate transfer entries.
   - **`Import New`** — Auto-fills matched payees and categories; use the per-row searchable category/transfer combobox to adjust any row or set **Action** to **`Skip Row`**.
4. Click **`Import N Transactions`**. Every imported and matched row is applied in a single undoable command (`Cmd/Ctrl + Z`). You can also click **`Export CSV`** in the ledger toolbar at any time to download the currently filtered register rows as CSV.

---

## 2. Step-by-Step Reconciliation Workflow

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

1. Open the target checking, savings, or credit card account in **Ledgers** and click **`Reconcile…`** in the top-right toolbar.
2. In the **Reconcile Account** modal dialog:
   - Verify **Last Reconciled** and **Starting Balance** match your prior statement's closing balance (or click **`History…`** to inspect past reconciliations).
   - Confirm **Statement Date** (automatically predicted from your prior statements—preserving month-end closing dates, fixed mid-month cycle days, and multi-month cadences, or defaulting to today on a first reconciliation) and enter **Ending Statement Balance**.
   - Optionally enter **Bank Interest Earned** and/or **Bank Charges / Service Fee** from the statement — TwinEntry automatically posts them as **Cleared (`C`)** entries on the statement date when you click **`Continue to Reconcile`**.
3. Back in the register, mark each transaction that appears on your statement as **Cleared (`C`)**:
   - Click the **`·` / `C`** pill in the **C/R** column, or navigate rows with `ArrowUp` / `ArrowDown` and press `Space` or `C` (optionally tick **Hide reconciled** to focus on uncleared items, or click **`Statement Info…`** to adjust the statement date/balance). Overdue and due-today scheduled transactions stay visible at the bottom of the register so you can post any missing recurring bill or deposit inline.
   - You can freely switch to other account tabs or workspaces (such as **Scheduled** or **Payees**) to check counterpart entries—your in-progress reconciliation banner and **Hide reconciled** setting remain active when you return to the account's ledger.
   - Direct clicks in the register toggle strictly between **`·`** (Not Reconciled) and **`C`** (Cleared); **`R`** (Reconciled) is locked to completed statements.
4. Watch the **Difference** badge count down to **`$0.00`**. Once balanced, **`Finish Reconciliation`** turns active — click it to promote all cleared items on or before the statement date to **Reconciled (`R`)** and record the statement in the account's reconciliation history (or click **`Postpone`** to keep your cleared `C` checkmarks and resume later).

---

## 3. Statement Dividers, Reconciliation History & Reverting a Statement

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
