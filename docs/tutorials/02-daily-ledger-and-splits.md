# 02. Daily Ledger Entry, Payee Autofill & Split Transactions

TwinEntry's register gives your transaction history 100% of the screen while providing a labeled, keyboard-driven transaction modal on demand.

<!-- screenshot
id: t02-inline-split-editor
view: ledgers
theme: light
region: ledger-entry-bar
padding: 10
steps:
  - click: new-transaction-btn
  - fill: entry-payee-input
    value: Northwest Co-op Wholesale
  - fill: entry-amount-input
    value: "248.60"
  - click: toggle-splits-btn
  - pickAccount: split-account-0
    account: A000025
    filter: grocer
  - fill: split-amount-0
    value: "184.20"
  - pickAccount: split-account-1
    account: A000028
    filter: home
annotations:
  - badge: 1
    testid: toggle-splits-btn
    label: Splits
    placement: left
  - badge: 2
    testid: split-unassigned-badge
    label: Live unassigned balance
    placement: left
    tone: warn
  - badge: 3
    testid: split-remainder-1
    label: Auto-fill $64.40 remainder
    placement: bottom
    offset: [-420, 12]
    tone: ok
-->

![Transaction Modal with Multi-Category Split Editor](./images/t02-inline-split-editor.png)

---

## 1. Fast Keyboard Entry & Editing

1. Open **Ledgers** from the left navigation rail (or click any account on **Home**).
2. Click **`+ New`** or press **`N`** to open the transaction dialog (or double-click / press **`Enter`** on an existing row to edit it).
3. Confirm or adjust **Date** (focused first when creating a transaction; `+` / `-` steps days and `T` jumps to today). TwinEntry remembers the last date you entered in the current account for 30 minutes—falling back to an active reconciliation's statement date, or today—so entering a stack of receipts stays on your working date without surprising you the next day.
4. Tab to **Payee** and type a partial match—the top matching payee highlights automatically, so pressing **`Tab`** or **`Enter`** selects it and fills the category, **Direction** (`Payment` / `Deposit` on bank and cash accounts, `Decrease` / `Increase` on pure asset accounts, or `Charge` / `Payment` on credit cards and loans), and previous amount from your most recent transaction with that payee. To create a brand-new payee whose name is a prefix of an existing payee, press **`Esc`** to dismiss the suggestions (or **`ArrowDown`** to **`+ Use new payee`**) before tabbing onward.
   - **Clickable Memo Links (`https://`):** If you configure a **Memo Link Matching** rule for a payee in **Payees** (a regex pattern such as `INV-(\d+)` plus an `https://` URL template such as `https://billing.example.com/invoices/{1}`), matching substrings inside transaction memos become clickable `https://` links right in the register and payee history.
5. Pick or partial-match a **Category or Transfer Account** (`Tab` / `Enter` commits the highlighted match and sets **Direction** automatically unless you toggle it manually) and type the **Amount** (arithmetic expressions such as `48.20 + 12.50` or `150 / 3` are evaluated on the fly).
6. Optionally enter a **Memo**—TwinEntry suggests recent memos from previous transactions for the same payee and category as you type (press **`ArrowDown`** then **`Enter`**/`Tab` or click to accept a suggestion; pressing **`Enter`** or **`Tab`** directly never overwrites your literal text).
7. Click **`Enter Transaction`** (or **`Save & New`** to keep the dialog open on the same date for rapid batch entry). Newly entered transactions start as **Unreconciled (`·`)**. Press **`Esc`** or click **`Cancel`** at any time to discard unsaved changes.

---

## 2. Recording Multi-Category Split Transactions

When a single receipt or paycheck spans multiple categories (for example, groceries plus household supplies):

1. Enter the total transaction **Amount** (for example `248.60`).
2. Click **`Split Lines…`** above the Category selector to open the labeled **Split Lines** table.
3. Choose the first category (each split line automatically defaults **Flow** to **`Out`** for expenses or **`In`** for income) and enter its **Amount** (`184.20`). The **Unassigned** badge updates live (`$64.40`).
4. On the second split line, select the second category and click **`Remainder`** to fill the exact remaining direction and balance automatically, then click **`Enter Transaction`**.

---

## 3. Single-Row Shortcuts, Memorized Templates & Per-Account Sorting

Once transactions are in the register, select any row to access single-row actions in the ledger toolbar (or press **`Enter`** / double-click to edit):

- **Duplicate (`Cmd/Ctrl + D` or `Duplicate`):** Creates an immediate, undoable unreconciled (`·`) copy of the selected transaction with transient import/void metadata cleared.
- **Move to Another Account (`Move…`):** Moves the active split of an unreconciled, non-investment transaction to another open asset or liability account (reconciled `R`, frozen `F`, and investment transactions are protected from moving).
- **Create Schedule (`Schedule…`):** Opens the **Schedule Editor** pre-populated with the selected transaction's payee, memo, amount, and split lines so you can turn any one-off bill or paycheck into a recurring schedule.
- **Memorized Transaction Templates (`Save Template…` / `+ New`):** Click **`Save Template…`** in the toolbar (or **`Save as Template…`** inside the Edit Transaction dialog) to store any single- or multi-split transaction under a reusable name. When you next open **`+ New`**, the **Memorized Template** bar appears at the top of the dialog so you can click **`Apply`** to pre-fill the form (or **`Delete Template`** to remove templates you no longer need).
- **Per-Account Multi-Key Register Sort (`Sort`):** Click **`Sort`** in the toolbar to sort the active account register by one or more stacked keys (**Post Date**, **Entry Date**, **Number / Ref**, **Payee**, **Amount**, or **Reconcile Status** in **Ascending** or **Descending** order). Sort criteria are remembered independently per account and per ledger; click **`Reset`** to return to chronological default order.

<!-- screenshot
id: t02-register-sort-popover
view: ledgers
theme: light
steps:
  - click: ledger-sort-btn
  - select: sort-key-select-0
    value: amount
  - select: sort-dir-select-0
    value: desc
  - click: sort-add-btn
  - select: sort-key-select-1
    value: payee
annotations:
  - badge: 1
    testid: sort-key-select-0
    label: Primary sort field & direction
    placement: left
  - badge: 2
    testid: sort-add-btn
    label: Stack additional sort keys
    placement: bottom
    tone: ok
  - badge: 3
    testid: ledger-sort-active-badge
    label: Active custom sort count
    placement: top
-->

![Multi-Key Register Sort Popover](./images/t02-register-sort-popover.png)

---

## 4. Multi-Select Bulk Editing

Use the leftmost checkbox column in the register to edit or clean up multiple transactions at once:

1. Click row checkboxes individually, click the header checkbox to **Select All** currently filtered rows, **`Shift+Click`** to select a contiguous range, or **`Cmd/Ctrl+Click`** to toggle rows in and out of the selection.
2. When one or more rows are checked, the floating **Bulk Action Bar** appears above the register:
   - **`Set Category…`** — Reassigns the counter-category on selected 2-split non-investment transactions (automatically skipping multi-split and investment transactions with a summary count).
   - **`Set Payee…`** — Reassigns (or clears) the payee across selected splits.
   - **`Add Tag…` / `Remove Tag…`** — Adds or removes a color-coded tag across all selected splits.
   - **`Status: C` / `Status: ·`** — Promotes unreconciled splits to **Cleared (`C`)** or resets cleared splits back to **Not Reconciled (`·`)** while skipping locked `R`/`F` splits.
   - **`Accept` / `Match` / `Unmatch`** — Bulk-reviews imported rows (see **[Tutorial 03: Importing & Reconciling Bank Statements](03-reconciling-statements.md)**).
   - **`Delete Selected`** — Removes all selected transactions in a single undoable batch (`Cmd/Ctrl + Z`).
3. If your selection includes any **Reconciled (`R`)** split, TwinEntry prompts for confirmation before modifying reconciled history; **Frozen (`F`)** splits are strictly protected from bulk edits, status changes, and deletion.

<!-- screenshot
id: t02-ledger-bulk-bar
view: ledgers
theme: light
steps:
  - click: ledger-row-checkbox-T000000000000000024-S0001
  - click: ledger-row-checkbox-T000000000000000025-S0001
  - click: bulk-add-tag-btn
annotations:
  - badge: 1
    testid: ledger-select-all-checkbox
    label: Select all filtered rows
    placement: bottom
  - badge: 2
    testid: bulk-apply-btn
    label: Batch category, payee, tags & status
    placement: right
    tone: ok
  - badge: 3
    testid: bulk-delete-btn
    label: Undoable bulk delete
    placement: left
    tone: warn
-->

![Multi-Select Register with Floating Bulk Action Bar](./images/t02-ledger-bulk-bar.png)

---

## 5. Audit-Safe Check Voiding & Batch Deposit Slips

### Voiding & Unvoiding Transactions (`Void…` / `Unvoid`)

Select a transaction (or open it for editing) and click **`Void…`**. TwinEntry chooses the audit-safe path automatically:

- **Unreconciled (`·`) or Cleared (`C`) Transactions (In-Place `$0.00 VOID`):** After confirmation, TwinEntry snapshots the original exact `Rational` amounts and memo internally, zeroes all splits to `$0.00`, marks the row **`VOID`**, and prefixes the memo with `VOID —`. Form edits stay locked while voided; click **`Unvoid`** (or press `Cmd/Ctrl + Z`) to restore the original amounts and memo cleanly.
- **Reconciled (`R`) or Frozen (`F`) Transactions (Linked `Void Reversal`):** TwinEntry opens **Void Reconciled Transaction** so you can pick a **Void Date** and optional reversal memo. The original reconciled row remains untouched with a **`VOID`** pill so past statement balances stay intact, while a linked **`Void Reversal`** transaction is posted on the Void Date (click **`Unvoid`** while the reversal is still unreconciled to remove it cleanly).

### Recording Batch Deposit Slips (`+ Deposit Slip`)

On deposit-eligible asset accounts (`checking`, `savings`, `cash`, `asset`), click **`+ Deposit Slip`** in the ledger toolbar to bundle multiple checks or cash items into a single balanced deposit transaction:

1. Confirm the **Deposit Date** (`+` / `-` / `T`) and optional **Slip #** and **Slip Memo**.
2. For each deposited item, enter or pick the **Payer**, optional **Check #**, **Category / Transfer**, **Item Memo**, and **Amount** (arithmetic expressions supported), clicking **`+ Add Line`** for each additional item.
3. Verify the live **Total Deposit** at the bottom and click **`Commit Deposit Slip`** to post one multi-split `deposit` transaction (undoable in a single `Cmd/Ctrl + Z` step).

<!-- screenshot
id: t02-deposit-slip-dialog
view: ledgers
theme: light
steps:
  - click: deposit-slip-btn
  - fill: deposit-slip-number-input
    value: DEP-204
  - fill: deposit-slip-memo-input
    value: April check & refund batch
  - fill: deposit-line-check-0
    value: "8811"
  - pickAccount: deposit-line-category-0
    account: A000020
    filter: salary
  - fill: deposit-line-memo-0
    value: Expense reimbursement
  - fill: deposit-line-amount-0
    value: "325.40"
  - click: deposit-add-line-btn
  - fill: deposit-line-check-1
    value: "4490"
  - pickAccount: deposit-line-category-1
    account: A000028
    filter: home
  - fill: deposit-line-memo-1
    value: Claim refund check
  - fill: deposit-line-amount-1
    value: "174.60"
annotations:
  - badge: 1
    testid: deposit-add-line-btn
    label: Add check or cash items
    placement: left
  - badge: 2
    testid: deposit-slip-total
    label: Live exact Rational deposit total
    placement: right
    offset: [18, 0]
    tone: ok
  - badge: 3
    testid: deposit-slip-commit-btn
    label: Post balanced batch deposit
    placement: left
    tone: ok
-->

![Batch Deposit Slip Modal with Multiple Check Items](./images/t02-deposit-slip-dialog.png)
