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
3. In **Payee**, start typing an existing payee name — TwinEntry automatically fills the category, **Direction** (`Payment` / `Deposit`, or `Charge` / `Payment` on credit cards), and previous amount from your most recent transaction with that payee (`Shift + Tab` reaches **Date**, where `+` / `-` steps days and `T` jumps to today).
4. Pick a **Category or Transfer Account** (selecting an Income or Expense category automatically sets **Direction** unless you toggle it manually) and type the **Amount**. You can enter arithmetic expressions directly, such as `48.20 + 12.50` or `150 / 3`.
5. Click **`Enter Transaction`** (or **`Save & New`** to keep the dialog open on the same date for rapid batch entry). Press **`Esc`** or click **`Cancel`** at any time to discard unsaved changes.

---

## 2. Recording Multi-Category Split Transactions

When a single receipt or paycheck spans multiple categories (for example, groceries plus household supplies):

1. Enter the total transaction **Amount** (for example `248.60`).
2. Click **`Split Lines…`** above the Category selector to open the labeled **Split Lines** table.
3. Choose the first category (each split line automatically defaults **Flow** to **`Out`** for expenses or **`In`** for income) and enter its **Amount** (`184.20`). The **Unassigned** badge updates live (`$64.40`).
4. On the second split line, select the second category and click **`Remainder`** to fill the exact remaining direction and balance automatically, then click **`Enter Transaction`**.
