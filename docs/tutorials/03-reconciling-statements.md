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
   - For **CSV** files, TwinEntry auto-detects the delimiter, header row (ignoring preamble metadata and trailing empty columns), date format (`YYYY-MM-DD`, `MM/DD/YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`), and signed vs. separate Outflow/Inflow columns (treating standalone `-` / `--` / `N/A` cells as empty)—and saves any column adjustments per account in local browser storage for future imports (automatically falling back to fresh detection if a new CSV layout produces zero rows under the saved profile).
3. Review the preview table before committing:
   - **`Duplicate (Skip)`** — Automatically skips rows whose `Split.bankId` (`FITID` or deterministic CSV hash) was already imported into this account.
   - **`Match Existing (· → C)`** — Matches hand-entered uncleared (`·`) transactions within the **Match Window (± days)** or by exact check number, attaching `bankId` and promoting the split to **Cleared (`C`)** without altering your multi-category splits.
   - **`Link Transfer`** — Links opposite-sign transfers already imported on the counterpart bank or credit card account instead of creating duplicate transfer entries.
   - **`Import New`** — Auto-fills matched payees and categories; use the per-row searchable category/transfer combobox to adjust any row or set **Action** to **`Skip Row`**.
4. Click **`Import N Transactions`**. Every imported and matched row is applied in a single undoable command (`Cmd/Ctrl + Z`). You can also click **`Export CSV`** in the ledger toolbar at any time to download the currently filtered register rows as CSV.

### Post-Import Review, Manual Match & Persistent Unmatch

- **`Imported` Pill & `Needs review (N)` Filter Chip:** Newly imported or auto-matched transactions carry an **`Imported`** pill in the Payee column and increment the **`Needs review (N)`** chip in the register toolbar. Click **`Needs review (N)`** to filter down to pending imports, then click a row's **`Imported`** pill to accept it individually—or check multiple rows and click **`Accept`** in the floating bulk action bar.
- **2-Row Manual Match (`Match`):** If a downloaded bank entry did not auto-match a hand-entered transaction (for example, a multi-split receipt entered on a different date), select **both** the imported transaction and the manual transaction (2 rows total) and click **`Match`** in the bulk action bar. TwinEntry attaches the bank `FITID`/`bankId`, promotes the split to **Cleared (`C`)**, preserves your hand-entered splits, and adds **`Matched`** and **`Unmatch`** pills.
- **Persistent Unmatch (`Unmatch`):** Click the **`Unmatch`** pill on any matched row (or select matched rows and click **`Unmatch`** in the bulk bar) to split the imported bank entry back out into its own cleared **`Imported`** transaction while keeping your original hand-entered transaction intact (`·`). Matched and unmatched states persist across reloads and `.kmy` exports; reconciled (`R`) and frozen (`F`) rows cannot be unmatched.

<!-- screenshot
id: t03-import-review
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
  - click: confirm-statement-import-btn
  - click: ledger-needs-review-chip
  - click: ledger-select-all-checkbox
annotations:
  - badge: 1
    testid: ledger-needs-review-chip
    label: Isolate rows awaiting review
    placement: top
    tone: warn
  - badge: 2
    testid: ledger-accept-import-T000000000000000027
    label: 1-click row Accept (or Unmatch)
    placement: bottom
    tone: ok
  - badge: 3
    testid: bulk-unmatch-btn
    label: Bulk Accept, Match, or Unmatch
    placement: right
    tone: ok
-->

![Post-Import Review Filter Chip, Matched Pills and Bulk Actions](./images/t03-import-review.png)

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
  bottom: 205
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
    label: Finish & lock Reconciled (R)
    placement: bottom
    offset: [235, -14]
    tone: ok
  - badge: 4
    testid: reconcile-divider-in-progress
    subbox: [0.005, 0.08, 0.275, 0.84]
    label: Live statement cutoff bar
    placement: right
    tone: ok
-->

![Statement Reconciliation Banner and Live Cutoff Bar](./images/t03-reconcile-banner.png)

1. Open the target checking, savings, or credit card account in **Ledgers** and click **`Reconcile…`** in the top-right toolbar.
2. In the **Reconcile Account** modal dialog:
   - Verify **Last Reconciled** and **Starting Balance** (shown as positive **Starting Balance Owed** on credit cards and loans) match your prior statement's closing balance (or click **`History…`** to inspect past reconciliations).
   - Confirm **Statement Date** (automatically predicted from your prior statements—preserving month-end closing dates, fixed mid-month cycle days, and multi-month cadences, or defaulting to today on a first reconciliation) and enter **Ending Statement Balance** (enter credit-card and loan statement balances as positive **Ending Statement Balance Owed**, with no minus sign needed).
   - Optionally enter a **Payee** (pre-filled from the account's linked Institution, or select/type a new payee name) along with **Bank Interest Earned** / **Bank Charges / Service Fee** (labeled **Interest / Finance Charge** and **Statement Credit / Rewards** on liability accounts) — TwinEntry automatically posts them as **Cleared (`C`)** entries on the statement date when you click **`Continue to Reconcile`**.
3. Back in the register, mark each transaction that appears on your statement as **Cleared (`C`)**:
   - **Hide reconciled** starts checked by default so prior statements stay out of your way, a live **`⧗` / `✓ Reconciling through YYYY-MM-DD · Statement cutoff`** bar (`⧗` while unbalanced, `✓` once balanced) marks the chronological statement boundary inside the register, and **`Cleared (C)`** rows on or before the statement date receive a subtle green highlight.
   - Click the **`·` / `C`** pill in the **C/R** column, or navigate rows with `ArrowUp` / `ArrowDown` and press `Space` or `C` (or click **`Statement Info…`** to adjust the statement date/balance). Overdue and due-today scheduled transactions stay visible at the bottom of the register so you can post any missing recurring bill or deposit inline.
   - You can freely switch to other account tabs or workspaces (such as **Scheduled** or **Payees**) to check counterpart entries—your in-progress reconciliation banner and **Hide reconciled** setting remain active when you return to the account's ledger.
   - Direct clicks in the register toggle strictly between **`·`** (Not Reconciled) and **`C`** (Cleared); **`R`** (Reconciled) is locked to completed statements.
4. Watch the **Difference** badge count down to **`$0.00`**. Once balanced, **`Finish Reconciliation`** turns active — click it to promote all cleared items on or before the statement date to **Reconciled (`R`)** and record the statement in the account's reconciliation history while preserving your register scroll position as historical rows reappear (or click **`Postpone`** to keep your cleared `C` checkmarks and resume later).
   - **Post-Reconciliation Milestone Backup:** On **Google Drive**-backed ledgers, finishing reconciliation automatically saves an immutable point-in-time snapshot to `backups/YYYY-MM-DD-reconciled.kmy` in Google Drive. On **local or browser-draft** ledgers, a non-blocking **`Download Milestone Backup`** button appears in the top bar so you can download `<bookSlug>-YYYY-MM-DD-reconciled.kmy` in one click.

---

## 3. Statement Dividers, Reconciliation History & Reverting a Statement

- **Inline Statement Dividers:** Unfiltered account registers display a **`✓ Reconciled YYYY-MM-DD · Statement Balance`** divider bar after each completed statement (toggleable via the **`Statements`** checkbox in the ledger toolbar), with a 1-click **`Report →`** link to that statement's reconciliation report.
- **Inspecting Past Statements & Reconciliation Reports:** Click **`History`** in the ledger toolbar (or **`Reconciliations`** on any account in **Accounts**) to view every past statement date, ending balance, and reconciled split count. Click any statement date (or **`Report`**) to open its full **Account Reconciliation Report** in **Reports → Reconciliations** (showing Statement Beginning/Ending Balances, itemized Cleared vs. Uncleared Payments and Deposits as of the statement date, and **`Print / Save PDF`**), or click **`View Splits`** to filter the register.
- **Reverting `R` → `C` & Audit-Safe Reconciled Voiding:** If you need to redo a reconciliation, open **`History`** and click **`Delete Latest`** on the most recent statement — its **`R`** splits revert cleanly back to **Cleared (`C`)** so you can adjust and re-reconcile. Editing the date, account, or amount of an already-reconciled split (or deleting it) prompts for confirmation first so you never alter a past statement balance by accident; to void a reconciled check without disturbing statement history, click **`Void…`** to create a linked **Void Reversal** on a new date (see **[Tutorial 02](02-daily-ledger-and-splits.md#5-audit-safe-check-voiding--batch-deposit-slips)**).
- **Overdue Reconciliation Indicators:** Once an active checking, savings, credit card, or loan account has at least two historical statements establishing a regular cadence (monthly, bi-monthly, quarterly, semi-annual, annual, or custom), TwinEntry automatically flags it when today's date passes the predicted next statement date plus a 5-day statement-delivery grace window and there are unreconciled transactions waiting:
  - **Home → Preferred Accounts** and **Accounts Hierarchy (`Reconciled` column):** Show an amber **`Due`** badge (or a blue **`In progress`** badge when a reconciliation draft is open) with a hover tooltip showing the last reconciled date, typical cadence, and days overdue.
  - **Home → Assets & Liabilities Summary:** Shows a subtle amber (or blue) indicator dot with the same explanatory tooltip next to the account name.
  - Closed accounts, investment/stock accounts, and dormant accounts with zero unreconciled activity are excluded so they never nag.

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
