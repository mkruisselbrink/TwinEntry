# TwinEntry — End-User Reference Guide

**TwinEntry** is a local-first, double-entry personal finance application for the browser with lossless **KMyMoney (`.kmy` / `.xml`)** compatibility. Your financial data stays on your device (`IndexedDB` and your local `.kmy` file)—or syncs directly with your own Google Drive only if you choose—with zero TwinEntry backend servers or required cloud accounts.

> **Looking for hands-on workflows?** See the **[Step-by-Step Tutorial Series](../../docs/tutorials/README.md)** for KMyMoney coexistence, daily split entry, statement reconciliation, recurring bills & loans, investments, and drilldown reporting.

<!-- screenshot
id: home-dashboard-light
view: home
theme: light
pwaCopy: 01-home-dashboard.png
-->

![TwinEntry Home Dashboard (Light Theme)](./images/01-home-dashboard-light.png)

<!-- screenshot
id: home-dashboard-dark
view: home
theme: dark
-->

![TwinEntry Home Dashboard (Dark Theme)](./images/02-home-dashboard-dark.png)

---

## 1. Start / Recent Ledgers Picker, Multi-Tab Sessions, Top Workspace Bar & Navigation Rail

When you launch TwinEntry at bare `/` with no open ledgers—or with two or more recent ledgers stored locally—the **Start / Recent Ledgers Picker** lets you **Reopen Last Ledger**, resume any recent ledger (with account/transaction summary metadata, **`Google Drive`** / **`Disk file`** / **`Browser draft`** source badges, and live **`Open in another tab`** badges), open a ledger in a **New Tab** (`?doc=<uuid>`), **Open `.kmy` / `.xml` File…**, **Open from Google Drive…**, **Create Blank Book**, or **Explore Demo Book** (you can also append `?demo=1` to launch an isolated in-memory demo). When exactly one local ledger exists, bare `/` reopens it directly and binds `?doc=<uuid>` in the URL so reloads return straight to that ledger.

Opening the same ledger in a second browser tab surfaces a session conflict dialog where you can **View Read-Only**, **Take Over Editing** (automatically switching the previous tab into a non-blocking read-only banner), or **Open as Copy**. When an external edit is detected on your local `.kmy` file on disk (for example, after saving in desktop KMyMoney) or on a **Google Drive**-backed ledger, TwinEntry opens the conflict dialog so you can **Merge Local Edits onto Disk File** (replaying queued local commands onto the updated file), **Reload from Disk**, or **Overwrite Disk File**.

| Control                         | Shortcut                                | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :------------------------------ | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`☰` Sidebar Toggle**         | —                                       | Collapses or expands the left navigation rail between full labels and compact 2-letter badges.                                                                                                                                                                                                                                                                                                                                                                             |
| **Active Book Pill**            | —                                       | Displays the open `.kmy` / `.xml` file name alongside an explicit durability badge (**`Saved to disk`**, **`Exported`**, **`Synced`** for Google Drive, **`Local only`**, **`Demo`**, **`Unsaved`**, **`Unexported`**, or **`Read-only`**). Click to open the **Start / Recent Ledgers Picker** and switch ledgers.                                                                                                                                                        |
| **`Open .kmy`**                 | —                                       | Opens a local `.kmy` or `.xml` file directly on disk (`FileSystemFileHandle` in Chromium) or imports it into browser storage (Safari/Firefox).                                                                                                                                                                                                                                                                                                                             |
| **`Drive…` / `Drive ▾`**        | —                                       | Opens a `.kmy` or `.xml` book from Google Drive (**My Drive** or **Shared drives**) or uploads and binds the currently open book directly to Google Drive (**`Save Book to My Drive`** / **`Save Book to Drive Folder…`**) using least-privilege `drive.file` OAuth—or opens **`Settings → Cloud / Google Drive`** directly if not configured yet. See **[08. Syncing Ledgers with Google Drive](../../docs/tutorials/08-google-drive-sync.md)** for one-time OAuth setup. |
| **`Save` / `Export .kmy`**      | `Cmd/Ctrl + S`                          | Writes directly back to the open `.kmy` file on disk or Google Drive (checking remote revision / disk mtime first to prevent silent overwrites), or downloads an updated `.kmy` archive.                                                                                                                                                                                                                                                                                   |
| **`Download Milestone Backup`** | —                                       | Appears in the topbar after finishing reconciliation on a local/manual ledger so you can save a 1-click `<bookSlug>-YYYY-MM-DD-reconciled.kmy` snapshot (Google Drive ledgers save `backups/YYYY-MM-DD-reconciled.kmy` automatically).                                                                                                                                                                                                                                     |
| **Account Tab Strip**           | —                                       | Keeps frequently used account registers one click away at the top of the window.                                                                                                                                                                                                                                                                                                                                                                                           |
| **`2-Pane` / `1-Pane`**         | —                                       | Splits the Ledgers workspace into two side-by-side registers so you can inspect both sides of transfers or brokerage settlements simultaneously.                                                                                                                                                                                                                                                                                                                           |
| **`Find`**                      | `Cmd/Ctrl + Shift + F`                  | Opens **Global Find Transactions** to search across the entire book by text/regex, date, amount, accounts, categories, payees, tags, reconcile state, or transaction type, with 1-click ledger jump and **Save as Report…**.                                                                                                                                                                                                                                               |
| **`Check`**                     | —                                       | Opens **Check Book Consistency** to audit double-entry split balance, dangling entity references, missing FX/security prices, orphaned schedules, and statement reconciliation dates, with 1-click jump and auto-repair.                                                                                                                                                                                                                                                   |
| **`Jump ⌘K`**                   | `Cmd/Ctrl + K`                          | Opens the Quick Switcher modal to jump to any account or category by name, or launch **Switch Ledger / Recent Ledgers…**, **Find Transactions…**, **Check Book Consistency…**, **Import Bank Statement (OFX / QFX / CSV)…**, and **Open Settings…**.                                                                                                                                                                                                                       |
| **`Undo` / `Redo`**             | `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Steps backward or forward through up to 60 editing operations across accounts, transactions, schedules, and prices.                                                                                                                                                                                                                                                                                                                                                        |
| **`Settings`**                  | —                                       | Opens the unified **Settings & Preferences** modal (**`General`**, **`Quotes`**, **`Cloud / Google Drive`**) stored locally in `localStorage`.                                                                                                                                                                                                                                                                                                                             |
| **`Theme`**                     | —                                       | Cycles between **`system`** (follows OS preference), **`light`**, and **`dark`**.                                                                                                                                                                                                                                                                                                                                                                                          |

<!-- screenshot
id: settings-preferences-dialog
view: home
theme: light
steps:
  - click: open-settings-btn
-->

![Unified Settings & Preferences Dialog](./images/09-settings-dialog.png)

<!-- screenshot
id: ledger-split-pane
view: ledgers
theme: dark
steps:
  - click: split-pane-btn
-->

![Side-by-Side 2-Pane Split Ledger](./images/03-ledger-split-pane.png)

---

## 2. Primary Workspaces

### Home (Dashboard)

Displays Net Worth, Total Assets, **Total Liabilities Owed** (shown as positive amounts owed without negative minus signs), Scheduled Payments count, and seven customizable, reorderable dashboard widgets. Click **`Customize Widgets`** in the top-right header to toggle individual cards on or off, reorder them with **`↑`** / **`↓`**, or **`Reset Defaults`** (preferences persist locally in `localStorage`):

1. **Assets & Liabilities Summary** — Groups active asset and liability accounts side-by-side in native and base currencies. When an account has child sub-accounts, the parent row displays its own direct balance (`—` when `$0.00` with no direct transactions), indented child rows appear underneath, and an explicit **`Total <Parent>`** subtotal row summarizes the rolled-up group total. Regularly reconciled accounts that are past their expected statement closing date (plus a 5-day grace window, with unreconciled activity) show a subtle amber indicator dot with an explanatory tooltip (or a blue dot while a reconciliation is in progress).
2. **Preferred Accounts** — Shows your starred (`★`) preferred accounts with institution, last reconciled date (plus an amber **`Due`** badge when overdue or a blue **`In progress`** badge while reconciling), cleared balance, and current balance (with an `owed` badge on credit cards and loans).
3. **Upcoming & Overdue Scheduled Payments** — Lists overdue items and bills/deposits/loan payments due within your configured **Schedule Preview Horizon** (default 30 days, adjustable from `1–365` days and shifted for regional bank holidays via **Settings → General**) with 1-click **`Enter`**, **`Adjust…`**, and **`Skip`** buttons.
4. **★ Favorite Reports** — Provides 1-click launch buttons for every saved report pinned as a favorite (`★`).
5. **Current-Month Budget & Overruns** — Tracks your active budget's month-to-date budgeted expenses, actual spending, remaining variance, and top over-budget categories.
6. **Current-Month Cash Flow Summary** — Summarizes month-to-date liquidity inflows, outflows, and net cash flow across checking, savings, cash, money-market, and credit card accounts while excluding internal transfers.
7. **Account / Net Worth Forecast Summary** — Projects your 90-day Net Worth trajectory across 30-day cycles, surfaces any triggered balance limit alerts, and provides a 1-click **`Forecast Report →`** button into **Reports → Forecast**.

<!-- screenshot
id: home-customizer-widgets
view: home
theme: light
steps:
  - click: home-customize-widgets-btn
-->

![Customizable Home Dashboard Widgets Drawer](./images/08-home-customizer.png)

### Ledgers

- **Virtualized Register, Liability Balance Owed & Inline Due Schedules:** Smoothly scrolls tens of thousands of rows (defaulting to your most recent transactions) while keeping sticky column headers visible, with clickable **Payee** links (jumping to the **Payees** workspace), clickable **Category / Transfer** links (jumping to the counter-account register), and clickable `https://` **Memo Links** when a payee has a configured **Memo Link Matching** rule. Register columns and transaction direction toggles adapt to the account type: banking/cash accounts use **`Payment`** / **`Deposit`**, pure asset/equity accounts use **`Decrease`** / **`Increase`**, categories use **`Credit`** / **`Debit`**, and credit card, loan, and liability registers display **`Charge`**, **`Payment`**, and positive **`Balance Owed`** columns (shown negative in green if overpaid). Overdue and due-today scheduled transactions touching the active account appear automatically in muted italic rows at the bottom of the register with projected running balances and inline **`Post`**, **`Adjust…`** / **`Review & Post…`**, and **`Skip`** actions.
- **Multi-Select & Floating Bulk Action Bar:** Check individual rows in the leftmost checkbox column, use the header **Select All** checkbox to select all currently filtered rows, **`Shift+Click`** to select a contiguous range, or **`Cmd/Ctrl+Click`** to toggle individual rows. Whenever one or more rows are checked, the floating **Bulk Action Bar** opens with **Set Category…** (updates 2-split non-investment transactions), **Set Payee…**, **Add Tag…** / **Remove Tag…**, **Status: C / ·**, **Accept**, **Match** (2-row manual match), **Unmatch**, and **Delete Selected**—automatically requesting confirmation before modifying reconciled (`R`) splits and blocking edits or deletions on frozen (`F`) splits.
- **Search, Status, Per-Account Multi-Key Sort, Statements, Upcoming & Limit Badges:** Filter by payee, category, memo, check number, reconciliation state, toggle **`All accounts`** for global search, toggle **`Statements`** to show inline reconciliation divider rows, or toggle **`Upcoming`** to preview upcoming scheduled occurrences touching the active account (with inline **`Post`**, **`Adjust…`**, and **`Skip`** actions). Click **`Sort`** to configure multi-key ascending/descending sort rules (**Post Date**, **Entry Date**, **Number / Ref**, **Payee**, **Amount**, and **Reconcile Status**), saved per ledger and per account (falling back to the global default configured in **Settings → General**). While reconciling, **Hide reconciled** is enabled by default, a live **`⧗` / `✓ Reconciling through YYYY-MM-DD`** cutoff bar marks the statement boundary (`⧗` while unbalanced, `✓` once balanced), included **`Cleared (C)`** rows are subtly tinted, and your viewport scroll position stays anchored when toggling **Hide reconciled** or clicking **`Finish Reconciliation`**. After finishing reconciliation, Google Drive-backed ledgers automatically archive an immutable **`backups/YYYY-MM-DD-reconciled.kmy`** snapshot, while local/manual ledgers surface a 1-click **`Download Milestone Backup`** button in the topbar. Accounts approaching or crossing configured balance thresholds display **`Near Limit`** / **`Limit Exceeded`** badges in the toolbar; on `loan` / `asset-loan` registers, click **`Loan Details…`** to edit terms, record rate changes, or inspect the amortization schedule.
- **Single-Row Actions (`Duplicate`, `Move…`, `Schedule…`, `Save Template…`), Voiding & Batch Deposit Slips:** Select any row in the register to **`Edit`** (`Enter`), **`Duplicate`** (`Cmd/Ctrl + D`, creating an unreconciled copy), **`Move…`** (re-home an unreconciled, non-investment split to another open account), **`Schedule…`** (pre-fill a new recurring schedule), or **`Save Template…`** (save as a reusable **Memorized Template**). Click **`Void…`** to void an unreconciled/cleared transaction in place (`$0.00` splits and **`VOID`** pill, locking edits until **`Unvoid`** restores the exact original amounts) or create a linked **`Void Reversal`** transaction on a chosen **Void Date** for reconciled (`R`) / frozen (`F`) transactions without altering past statement balances (`Unvoid` removes an unreconciled reversal cleanly). On deposit-eligible asset accounts (`checking`, `savings`, `cash`, `asset`), click **`+ Deposit Slip`** to record multiple checks or cash items in one balanced batch deposit transaction undoable in a single step.
- **Labeled Transaction Modal (`+ New` / `N` / Double-Click to Edit) & Memorized Templates:** Click **`+ New`** (or press `N`) to open a labeled transaction dialog—or double-click / press `Enter` on any existing row to edit it with **`Save Changes`**, **`Save as Template…`**, **`Void…`** / **`Unvoid`**, **`Cancel`** (`Esc`), and **`Delete Transaction`**. When memorized templates exist, **`+ New`** displays the **Memorized Template** bar to recall or delete saved single- or multi-split templates. **`+ New`** focuses **Date** first (`+`/`-`/`T` date stepping) and remembers the last date you entered in that account for 30 minutes (falling back to an active reconciliation's statement date, then today), while newly entered transactions always start **Unreconciled (`·`)**. Searchable comboboxes for accounts, categories, payees, institutions, currencies, and tags highlight the best partial match automatically so pressing **`Enter`** or **`Tab`** selects it (press **`Esc`** to dismiss suggestions and keep a shorter literal payee name, or **`ArrowDown`** to **`+ Use new payee`**). **Memo** fields (in transaction entry, split lines, schedules, and deposit slips) offer opt-in type-ahead suggestions ranked from previous transactions for the same payee and category—press **`ArrowDown`** then **`Enter`**/`Tab` (or click) to accept a suggestion, while plain **`Enter`** / **`Tab`** always keeps your literal freeform text. Use **`Save & New`** for rapid batch entry and arithmetic expressions such as `120.50 + 14.25` in amount fields.
- **Splits & Multi-Currency FX:** Click **`Split Lines…`** inside the transaction dialog to expand multi-category rows with live unassigned remainder calculation, or select a foreign-currency account to open the two-way **`Converted Amount ↔ Exchange Rate`** panel.
- **Bank Statement Import (`Import…`), Post-Import Review & Register CSV Export (`Export CSV`):** Click **`Import…`** on any checking, savings, credit card, cash, or loan register (or via **`Jump ⌘K`**) to import **`.ofx`**, **`.qfx`** (SGML v1 & XML v2), or **`.csv`** bank statements 100% locally in your browser. TwinEntry automatically skips previously imported rows via `Split.bankId` (`FITID` or deterministic CSV fingerprint), strips `-` / `--` / `N/A` empty placeholders in split Debit/Credit and Memo columns, trims trailing empty CSV header columns, falls back to fresh column inference if a saved per-account CSV profile produces zero rows on a new export format, matches hand-entered uncleared splits within a configurable day window or by check number (**`· → C`**), categorizes new merchants using KMyMoney **`<PAYEE>` matching rules** and default categories, detects opposite-sign cross-account transfers, and commits the entire import as a single undoable batch. Newly imported rows receive an **`Imported`** pill and appear under the **`Needs review (N)`** toolbar filter chip—click **`Imported`** (or bulk **`Accept`**) to mark reviewed, check 1 imported + 1 manual row and click **`Match`** in the bulk bar to merge them while keeping hand-entered multi-splits, or click **`Unmatch`** (persisted across reloads) to split an imported entry back out as its own cleared transaction. Click **`Export CSV`** to download the currently visible filtered register rows as a RFC-4180 `.csv` file.

### Accounts, Institutions, Categories, Payees & Tags

- **Accounts:** Star preferred accounts (`★`) for the Home Dashboard, create or edit accounts (entering positive **Opening Balance Owed** on credit cards and loans) and amortized loans (`+ New Loan` / `Loan Details`), configure **Min Balance Early Warning / Absolute** and **Max Credit Limit Early Warning / Absolute** thresholds (**`Near Limit`** / **`Limit Exceeded`** badges surface in both **Accounts Hierarchy** and the **Ledgers** toolbar), check each account's **Reconciled** date along with **`Due`** / **`In progress`** reconciliation status badges, inspect security symbols and positive liability rollup balances, and manage statement reconciliation history.
- **Institutions:** Store bank/brokerage routing codes, manager contacts, and street addresses, and view every linked account.
- **Categories:** Organize hierarchical Income and Expense category trees with rollup balances, inline drilldown into category registers, and the **`Tax-related (Tax=Yes)`** flag (feeding **Reports → Tax Transactions** and round-tripping in KMyMoney XML).
- **Payees:** Configure default autofill categories, edit KMyMoney **`<PAYEE>` Bank Import Matching Rules** (**`No auto-matching`**, **`Payee name (substring)`**, **`Payee name (exact)`**, or **`Match patterns`** with newline-separated substring/regex keys, **`Ignore case`**, and live sample bank-text testing), configure **Memo Link Matching** (regex pattern + strictly validated `https://` URL template with `{0}`–`{9}` capture groups and live **Preview memo** rendering, turning invoice or ticket IDs in transaction memos into clickable links), rename payees, inspect payee transaction history, or merge duplicate payees in one click.
- **Tags:** Assign color-coded tags across splits, inspect all tagged transactions in one place, mark retired tags **`Closed`** (hiding them from active tag pickers and the default list unless **`Show closed`** is checked), and optionally **Reassign tagged transactions to** another tag when deleting a tag.

<!-- screenshot
id: accounts-hierarchy
view: accounts
theme: light
-->

![Accounts Hierarchy with Rollup Balances and Loan Details](./images/04-accounts-hierarchy.png)

<!-- screenshot
id: payees-workspace
view: payees
theme: light
steps:
  - fill: payee-match-test-input
    value: "POS BALLARD MKT #04"
-->

![Payees Workspace with Matching Rules, Default Category Picker and Transaction History](./images/07-payees-workspace.png)

### Scheduled Transactions & Loans

- **Full Schedule Editor & Entry Confirmation:** Click **`+ New Schedule`** or **`Edit`** on any recurring schedule to configure frequency + multiplier, start/next/end dates, weekend rules (`Move After Weekend`, `Move Before Weekend`, or `Keep Exact Date`, optionally shifting past regional bank holidays via **Settings → General → Holiday Weekend-Shift Region** for US Federal, UK, Canada, or Eurozone ECB TARGET2 calendars), `lastDayInMonth`, `fixed` vs. variable amounts, `autoEnter`, payee, memo, and multi-split templates. Fixed schedules post immediately on **`Post Now`** (with an **`Adjust & Post…`** override); variable schedules open a confirmation dialog to adjust amounts (or add one-time **Extra Principal** on loan payments) before posting. Both dialogs display a live **`Net on <Account>`** splits total—and whenever a schedule has two or more splits, show an **Expected Net** verification bar with **`= Splits Sum`**, live **`Unassigned`** / **`✓ Matched`** status, and per-row **`Remainder`** buttons so multi-split bills and paychecks must balance before saving or posting.
- **Safe Overdue `autoEnter` Banner:** TwinEntry never silently mutates a book on open; instead, if overdue `autoEnter` schedules exist, a top banner offers one-click batch entry (with full Undo).
- **List & Calendar Views:** Switch between **`List`** and **`Calendar`** views to inspect monthly bill/deposit/loan schedules and daily net cash impact.
- **Unified Loan Dialog & Amortization Calculator:** Accessible from **Accounts**, **Loan Ledgers**, and **Scheduled** (`+ New Loan` / `Edit Loan` / `Amortization`). Supports both Borrowing (`loan`) and Lending (`asset-loan`), fixed & variable interest rate history (`ir-YYYY-MM-DD`) with automatic P&I recalculation + manual override, recurring **Escrow / Additional Fees** splits, balloon (`final-payment`) solving, and an exact-`Rational` **Amortization & Payoff** tab with what-if extra principal savings.

### Investments & Prices / FX

- View portfolio market value, brokerage settlement cash, unrealized gain/loss, dividends, and per-lot **Open Tax Lots** (`FIFO` or `Average Cost` with `ST`/`LT` holding period and `Zero Basis` badges) alongside a single-screen **`Buy` / `Sell` / `Cash Dividend` / `Reinvest` / `Interest Income` / `Return of Capital` / `Yield` / `Add-Remove Shares` / `Stock Split`** form. When creating a new investment account, TwinEntry can automatically create and link a matching `<Name> (Brokerage)` settlement account.
- Manage historical currency and security quotes via manual rational/decimal entry, CSV import, implied-ledger extraction, opt-in public ECB FX rate lookup, or personal **Finnhub API** / **`https://` Custom Quote Endpoint** fetching (configured in **Settings → Quotes** or via **`Finnhub Key…`** + **`Fetch Security Quotes`**; your API key and endpoint stay strictly in local browser storage).

<!-- screenshot
id: prices-fx
view: prices
theme: light
-->

![Historical Prices & Foreign Exchange Rate Manager](./images/05-prices-fx.png)

### Budgets

- Create 12-month personal calendar-year or PTA/nonprofit fiscal-year budgets (starting on any month, e.g., January or July) from scratch, by cloning an existing budget, or by seeding monthly averages or seasonal month-by-month figures from prior-year actuals.
- Assign **Monthly Fixed**, **Yearly Total**, or **Month-by-Month** allocations per Income/Expense category with optional **Include Subaccounts** rollup (preventing double-counting when child categories carry their own allocations). All budgets round-trip losslessly with KMyMoney `<BUDGETS>` XML.

<!-- screenshot
id: budgets-workspace
view: budgets
theme: light
steps:
  - click: budget-cat-A000027
-->

![Budgets Workspace with Category Tree and Allocation Editor](./images/06-budgets-workspace.png)

### Reports & Charts

- **Categorized Reports Hub:** Browse reports from the collapsible left catalog sidebar with instant search, grouped into **★ Favorites**, **Income & Expenses**, **Net Worth & Balances**, **Transactions & Audits**, **Budgets**, **Investments**, and **Forecast**. Custom saved reports appear automatically inside their respective category alongside built-in reports, and starring any report pins it to **★ Favorites** (and surfaces it in the Home Dashboard's **★ Favorite Reports** widget).
- **2D Pivot Grids, Adaptive Timeline & Multi-Series Charts:** **Income & Expenses** and **Net Worth Over Time** render KMyMoney-faithful **2D Pivot Grids** (periods across columns with optional sticky right-hand **Total** column, hierarchical categories/accounts with parent subtotals, and sticky row labels) at `<= 24` periods, automatically switching to a compact vertical **Timeline Summary** when a range exceeds `24` periods (with a 1-click **`Pivot Grid` | `Timeline`** toggle anytime). Toggle the overview chart on or off via the header **`Chart`** button (`chartbydefault` on saved `.kmy` reports), view multi-series per-account or per-category trend lines/stacked bars, and inspect single-sided (expense-only or income-only) views cleanly without zero stub bars or negative net mirror lines.
- **Built-in & Custom Saved Reports:** Analyze **Income & Expenses**, **Category Breakdown**, **Cash Flow (Liquidity)** (external inflows, outflows, and net cash flow across liquid accounts excluding internal liquid transfers), **Net Worth Over Time**, **Account Balances** (point-in-time balance sheet grouped by **Account Type** or **Institution** with rolled-up investment sub-accounts and Net Worth grand total), **Itemized Transactions** (grouped by Account, Category, Payee, Tag, Month, Reconcile State, or flat, with exact `Rational` subtotals, optional **Hide individual transactions** group summaries, and an automatic **Running Balance** column when grouped by Account or filtered to a single account), **Tax Transactions** (splits touching `Tax=Yes` categories grouped by **Category** or **Payee** with Taxable Income, Tax Expenses, and Net Tax Total KPIs), **Transactions by Payee**, **Transactions by Tag**, print-ready **Reconciliations** statement proofs, **Budget vs. Actual**, **Investment Performance**, **Investment Holdings & IRR** (Starting Value, Net Invested, Dividends/Income, Ending Value, Total Return, Return %, and Annualized IRR/XIRR % grouped by **Investment Account** or **Security Type**), **Capital Gains** (`FIFO` / `Average Cost`), and **Cash Flow Forecast**.
- **5-Tab Cash Flow Forecast & Forecast Pivot Reports:** Under **Forecast → Cash Flow Forecast**, switch between **Scheduled & Future** and **History Moving Average** (`30`/`60`/`90`/`180` days), adjust **Cycle** (`7`/`14`/`30`/`90` days), **Horizon** (`90`/`180`/`365` days), and **Budget**, and inspect five tabs: **Summary** (with **Balance Limit Alerts** banners & row badges for low-balance and credit-limit thresholds), **Details** (per-date balances and daily net deltas), **Advanced** (per-cycle `Min` / `Max` / `Avg`), **Budget Forecast** (monthly projected vs. budgeted variance), and **Chart** (multi-series projected account & Net Worth curves). In **Configure…** / **Save As…**, pivot reports (**Income & Expenses**, **Net Worth Over Time**, and saved **Cash Flow Forecast** pivots) also support **Include Forecast**, **Include Schedules**, **Include Actuals**, and **Use Moving Average** (`History Days`).
- **8-Dimension Filtering, Period Bar & KMyMoney `<REPORTS>` Persistence:** Use the **Report Period Bar** to switch between calendar or custom **Fiscal Year** start months, YTD, rolling windows, custom date ranges, and **Monthly / Bi-Monthly / Quarterly / Yearly / Weekly / Daily / Single-Column** intervals, or switch categorical views between bar and **SVG Pie / Ring** charts. Click **`Configure…`** or **`Save As…`** on any report to filter by text/regex, date range, amount range, accounts, categories, payees, tags, reconcile state, and transaction type—and configure row/column totals, unused rows, zero-skipping, currency conversion, and **★ Favorites** (round-tripped losslessly in KMyMoney `<REPORTS>` XML). Export any table to **CSV**, print clean **PDF** reports, or click any chart slice/bar, pivot cell, or table row to jump straight to the underlying transactions in **Ledgers**.
