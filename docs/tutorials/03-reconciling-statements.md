# 03. Reconciling Bank & Credit Card Statements

Monthly statement reconciliation verifies that your cleared ledger entries match your institution's official statement ending balance to the cent.

![Statement Reconciliation Banner](./images/t03-reconcile-banner.png)

---

## Step-by-Step Reconciliation Workflow

1. Open the target checking, savings, or credit card account in **Ledgers** and click **`Reconcile…`** in the top-right toolbar.
2. In the **Reconcile Account** modal dialog:
   - Verify **Last Reconciled** and **Starting Balance** match your prior statement's closing balance.
   - Set **Statement Date** to the closing date printed on your bank statement and enter **Ending Statement Balance**.
   - Optionally enter **Bank Interest Earned** and/or **Bank Charges / Service Fee** from the statement — TwinEntry automatically posts them as **Cleared (`C`)** entries on the statement date when you click **`Continue to Reconcile`**.
3. Back in the register, mark each transaction that appears on your statement as **Cleared (`C`)**:
   - Click the **`·` / `C`** pill in the **C/R** column, or navigate rows with `ArrowUp` / `ArrowDown` and press `Space` or `C` (optionally tick **Hide reconciled** to focus on uncleared items, or click **`Statement Info…`** to adjust the statement date/balance).
4. Watch the **Difference** badge count down to **`$0.00`**. Once balanced, **`Finish Reconciliation`** turns active — click it to promote all cleared items on or before the statement date to **Reconciled (`R`)** and record the statement date on the account (or click **`Postpone`** to keep your cleared `C` checkmarks and resume later).
