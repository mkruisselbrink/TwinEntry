# Design Doc: KMyMoney Feature Parity for TwinEntry

> [!NOTE]
> This design document maps **TwinEntry's** current parity with desktop **KMyMoney 5.x** and outlines concrete designs for the remaining gaps—excluding Budgets (covered in detail in [`myptez-feature-parity.md`](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting))—while preserving TwinEntry's core invariants: **100% client-side privacy**, **exact `BigInt` `Rational` math**, **lossless `.kmy` / `.xml` round-tripping**, and **`lit` as the sole runtime dependency**.

---

## 1. Current Parity Snapshot

| Capability                                                          | TwinEntry Today                                                                                                                                                                                                                                                    | Desktop KMyMoney 5.x                                                                                                                                                                                                                                | Parity Status                                                      |
| :------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| **Double-entry ledger, splits, tags, institutions, multi-currency** | Full `@twinentry/core` ledger, virtualized register, split editor, 60-step undo/redo, lossless `.kmy` 5.1/5.2 codec                                                                                                                                                | Full double-entry register, multi-currency, tags, institutions                                                                                                                                                                                      | **At parity**                                                      |
| **Bank reconciliation & historical statements**                     | Setup modal (+ bank interest/fees), locked `R` splits, LIFO reconciliation undo, inline ledger dividers, printable multi-page Reconciliation Statement Reports                                                                                                     | Reconciliation wizard, locked `R` splits, reconciliation history KVPs                                                                                                                                                                               | **At parity / Ahead** (built-in historical reconciliation reports) |
| **Loans & mortgages**                                               | Unified Loan Dialog (Accounts, Ledgers, Scheduled), `loan` & `asset-loan`, variable-rate `ir-YYYY-MM-DD` history + auto-recalc, escrow/fee splits, balloon `final-payment` solver, exact Amortization & Extra-Principal Payoff tab                                 | Create & edit liability/asset loans, variable-rate history (`ir-YYYY-MM-DD`), escrow/fee splits, balloon solver, full amortization preview                                                                                                          | **At parity**                                                      |
| **Scheduled transactions**                                          | Full in-place Schedule Editor (multi-split, frequency multiplier, end date, `lastDayInMonth`, `fixed`, `autoEnter`), variable-amount & loan extra-principal Enter dialog, safe overdue `autoEnter` banner, List & Calendar views, optional Ledger upcoming preview | In-place full schedule editor, `autoEnter` on startup, variable/estimated amount entry prompt, calendar view, inline ledger preview                                                                                                                 | **At parity**                                                      |
| **Bank statement imports & exports**                                | `.kmy`/`.xml` books + price CSV import; `<ONLINEJOBS>` preserved via passthrough                                                                                                                                                                                   | OFX / QFX / QIF / CSV / GnuCash import with duplicate, transfer & manual Match/Accept; CSV & QIF export; Account Templates; AqBanking / KBanking online download                                                                                    | **Missing**                                                        |
| **Reports hub, saved `<REPORTS>`, Forecast & Search**               | 9 built-in reports in a flat tab strip (Income/Expense, Net Worth, Category, Payee, Tag, Investment Performance, Capital Gains, Budget vs. Actual, Reconciliation); `<REPORTS>` preserved via passthrough                                                          | Categorized Report Hub (10 groups + ★ Favorites), configurable `<REPORTS>` (layout, chart type, 8-tab filters), Global Find Transactions (`Ctrl+Shift+F`), 5-tab Cash Flow Forecast, Tax Report, `File → Check Consistency`                         | **Partial**                                                        |
| **Home view, ledger ergonomics & Payees**                           | Home KPIs, Preferred Accounts & Upcoming Schedules; Payee CRUD, default category, merge; inline amount math (`40+9.75`); click-to-jump Payee/Category links                                                                                                        | Customizable Home widgets (Favorite Reports, Budget & Cash Flow summaries, Forecast), Duplicate/Move/Schedule-from-Tx, configurable sort, Account Balance Limits, `<MATCH>` regex rules, Link Matching, multi-select bulk edit, memorized templates | **Partial**                                                        |
| **Investments & securities**                                        | Buy/sell/dividend/reinvest/interest-income/return-of-capital/yield/split/add/remove shares, FIFO & Average Cost lot basis & Capital Gains report (ST/LT, CSV export), Open Tax Lots view, Brokerage auto-creation, Finnhub + CSV quotes                            | Lot-level cost basis / capital gains reports, Return of Capital & Interest Income flows, multi-provider price scrapers, brokerage auto-creation                                                                                                     | **At parity** (Finnhub + CSV quotes)                               |
| **Budgets**                                                         | First-class `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals, any 12-month start date), and **Reports → Budget vs. Actual** with CSV & print/PDF                 | Native `<BUDGETS>` editor & Budget-vs-Actual reports                                                                                                                                                                                                | **At parity**                                                      |
| **Encryption, SQL backends & niche entities**                       | Plain `.xml` and gzip `.kmy` via `StorageBackend`; `<COSTCENTERS>` preserved via passthrough                                                                                                                                                                       | GPG-encrypted `.kmy`, SQLite/MySQL backends, `<COSTCENTERS>` UI, Check Printing                                                                                                                                                                     | **Missing / Out of scope**                                         |

---

## 2. Architectural Guardrails & Format Transition Strategy

> [!IMPORTANT]
> **Two-Stage Format Strategy:** TwinEntry will preserve **strict lossless `.kmy` round-tripping** as its primary file format until personal desktop KMyMoney workflows (especially Loans, Schedules, and Investments) are fully replaced and battle-tested on real books. Once personal KMyMoney parity is reached, TwinEntry can transition to a **native dual-purpose storage format** (for personal + PTA/nonprofit use, unlocking receipt attachments, per-user audit logs, and multi-user sync) while retaining `@twinentry/kmy` as an **Import / Export interchange format**.

Every feature below must adhere to [`AGENTS.md`](../../AGENTS.md):

1. **Lossless `.kmy` Round-Tripping First:** Populate native KMyMoney XML elements and `<KEYVALUEPAIRS>` (`ir-YYYY-MM-DD`, `final-payment`, `interest-calculation`, `<MATCH>`, `<REPORTS>`, `<BUDGETS>`, `Split.bankId`) so books edited in TwinEntry open cleanly in desktop KMyMoney and vice versa.
2. **Exact `Rational` Arithmetic Everywhere:** Loan amortization, balloon solvers, escrow allocations, cash-flow forecasts, and investment lot cost basis must use `Rational` (`BigInt` numerator/denominator) from `@twinentry/core` with zero IEEE-754 rounding drift.
3. **Command-Sourced Mutations:** Every edit (loan reconfiguration, schedule update, bulk ledger reassignment, imported transaction batch) must flow through `LedgerSessionStore.dispatch(command)` so undo/redo and future cloud `StorageBackend` sync stay consistent.
4. **Zero New Runtime Dependencies:** Keep `lit` as the sole runtime dependency; implement OFX/QFX/QIF/CSV parsers and amortization/forecast engines in pure TypeScript under `packages/`.

---

## 3. Feature Designs

### 3.1 Complete Loan & Mortgage Support

TwinEntry has exact `Rational` amortization math in [`packages/core/src/loans.ts`](../../packages/core/src/loans.ts), loan KVP round-tripping in [`packages/kmy/src/kvp.ts`](../../packages/kmy/src/kvp.ts), and a unified Loan Dialog in [`app/src/views/schedules/te-loan-dialog.ts`](../../app/src/views/schedules/te-loan-dialog.ts). Phase 1 implemented all six KMyMoney parity additions:

1. **Edit Existing Loan & Variable Interest Rate History:**
   - Add an `update-loan` command (or compose `upsert-account` + `upsert-schedule` inside an atomic `batch`) that lets users modify `termMonths`, `periodicPayment`, `compoundingFrequency`, `interestAccountId`, `fixedInterest`, and `interestRateHistory` (`Record<IsoDate, Rational>`, serialized as KMyMoney `ir-YYYY-MM-DD` KVPs).
   - When computing a payment breakdown in `buildLoanPaymentSplits(state, schedule, postDate)`, select the latest `ir-YYYY-MM-DD` rate with `effectiveDate <= postDate` rather than only the initial rate.
   - Support a dedicated **"Record Rate Change"** action in the Loan Edit dialog that appends a new `ir-YYYY-MM-DD` entry and recalculates the new periodic payment for the remaining term.

2. **Escrow / Additional Recurring Fees Splits (Mortgages):**
   - Mortgages routinely bundle property tax, homeowner's insurance, and PMI into the monthly payment alongside Principal and Interest.
   - Extend `buildLoanPaymentSplits` to preserve all **additional non-principal, non-interest counter-splits** on `schedule.templateTransaction.splits` (e.g., `Expense:Property Tax`, `Asset:Mortgage Escrow`).
   - Recalculate the payment-account split as `-(principalPortion + interestPortion + sum(escrowSplits))` so the transaction stays balanced to the cent while amortization applies strictly to the principal + interest portion.
   - Add an **Additional Fees / Escrow** repeatable list to `<te-loan-wizard>` and the Loan Edit dialog.

3. **Lending (`asset-loan`) Support:**
   - Add a **Loan Direction** toggle (`Borrowing — Liability Loan` vs. `Lending — Asset Loan`) to `<te-loan-wizard>`.
   - Invert split signs cleanly for `asset-loan` (`type="14"`): disbursement transfers out of bank into the asset-loan account; scheduled repayments deposit into bank and credit principal + `Income:Interest` category.

4. **Full Amortization Schedule & Extra-Principal Payoff Calculator:**
   - Add a pure `generateAmortizationSchedule(loan, startBalance, startDate, extraPrincipalPerPeriod?)` helper in [`packages/core/src/loans.ts`](../../packages/core/src/loans.ts) returning exact `Rational` rows (`paymentNumber`, `date`, `payment`, `principal`, `interest`, `escrow`, `endingBalance`, `cumulativeInterest`).
   - Display the schedule in a preview tab inside the Loan Wizard and inside a **Loan Details** drawer on any `loan`/`asset-loan` ledger, including a "what-if extra monthly principal" input showing interest saved and months shaved off.

5. **Balloon / Final Payment (`final-payment`) & Interest Timing:**
   - Extend `computeLoanPeriodicPayment` to support a non-zero `finalPayment` balloon:
     - Solve $P_{\text{amort}} = P - \frac{F}{(1 + r)^n}$ using exact `powRational` so periodic payments amortize down to the exact balloon `F`, with the final occurrence adding `finalPayment`.
   - Honor KMyMoney's `interest-calculation` KVP (`0` = when payment is received, `1` = when payment is due) when computing accrued interest on overdue or early payments.

6. **Accounts View Integration:**
   - Expose **New Loan...** and **Edit Loan Details...** directly from the Accounts view and from any `loan`/`asset-loan` account header in Ledgers, instead of hiding loan creation exclusively under **Scheduled**.

---

### 3.2 Scheduled Transactions Parity

1. **In-Place Schedule Editor:**
   - Add a full `<te-schedule-editor-dialog>` (reusing the split editor from Ledgers) so users can edit an existing schedule's name, type, frequency, multiplier, next due date, end date, weekend option, `autoEnter` / `fixed` flags, payment method, payee, memo, and template splits without deleting and recreating it.
2. **Automatic Entry (`autoEnter`) on Startup:**
   - When opening a book (or switching books), scan `state.schedules` for overdue schedules with `autoEnter === true` and `nextDueDate <= todayIsoDate()`.
   - Dispatch a single undoable `batch` of `enter-schedule` commands (up to `todayIsoDate`) and display a non-intrusive toast (`Auto-entered 3 scheduled transactions — Undo`).
3. **Variable / Estimated Amount Prompt (`fixed === false`):**
   - When entering a non-fixed schedule (e.g., an electric bill), open a compact confirmation dialog pre-filled with the template date, payee, and split amounts so the user can adjust the exact bill amount before posting.
4. **Calendar View:**
   - Add a **List | Calendar** view toggle at the top of the **Scheduled** view rendering a monthly CSS Grid calendar with projected occurrences (`computeUpcomingOccurrences`), daily cash-impact totals, and click-to-enter/skip actions.

---

### 3.3 Bank Statement Imports & Online Banking

Shared with [`myptez-feature-parity.md`](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import), with additional KMyMoney-specific matching behavior:

- **Client-Side Importers (`@twinentry/import` or `@twinentry/core/import`):**
  - **OFX / QFX (v1 SGML & v2 XML):** Parse `<STMTTRN>` / `<INVTRAN>` blocks into candidate transactions, capturing `<FITID>` into `Split.bankId`, `<CHECKNUM>` into `Split.number`, `<DTPOSTED>` into `postDate`, and `<TRNAMT>` into exact `Rational`.
  - **QIF:** Parse `!Type:Bank`, `!Type:CCard`, `!Type:Cash`, and `!Type:Invst` sections, including split lines (`S`/`E`/`$`).
  - **CSV:** Configurable column mapper (Date, Payee, Memo, Outflow/Inflow or Signed Amount, Check #, Balance) with saved per-account import profiles stored in local preferences or account KVP.
- **KMyMoney-Style Transaction Matching Engine:**
  1. **Exact `bankId` Deduplication:** Skip rows whose `bankId` already exists on any split in the target account.
  2. **Uncleared Transaction Match:** Match imported rows against existing uncleared (`·`) splits by amount + date window (default ±4 days) or exact check number; on accept, merge memo/payee, attach `bankId`, and promote reconcile state to **Cleared (`C`)**.
  3. **Payee Auto-Categorization:** Apply Payee matching rules (Section 3.5) and default categories for net-new transactions.
  4. **Transfer Detection:** Detect matching opposite-sign imports across two accounts (e.g., Checking → Credit Card payment) and propose linking them as a single transfer transaction instead of two duplicate entries.
- **Manual Import Matching & Export Parity:**
  - **Manual Match / Unmatch / Accept:** Allow selecting two transactions in a ledger to manually merge an imported row with a manually entered transaction when auto-matching misses, plus a subtle "Imported" highlight until accepted.
  - **CSV & QIF Export + GnuCash / Account Templates:** Add client-side **CSV Export** (account register over a date range, or category list), **QIF Export**, **GnuCash XML Import** (for desktop migration), and **Account Hierarchy Templates** import/export for bootstrapping new books.
- **Online Banking (`AqBanking` / `KBanking`) Scope Note:**
  - Direct OFX / HBCI / FinTS bank connections require native TLS sockets or paid aggregator APIs (Plaid/SimpleFIN) due to browser CORS and credential security rules. TwinEntry should preserve `<ONLINEJOBS>` losslessly and focus first on frictionless **OFX/QFX/CSV file import**, with an optional opt-in **SimpleFIN Bridge** adapter later if users want automated bank feeds without a TwinEntry-hosted server.

---

### 3.4 Scalable Reports Hub, Saved `<REPORTS>`, Shared Filter Engine, Forecast & Consistency Check

As TwinEntry adds KMyMoney's remaining reports alongside myPTEZ's nonprofit board/tax reports (`Treasurer's Report`, `Financial Secretary's Report`, `Fundraiser & Program Net Profit`, `Form 990-EZ`), the current flat horizontal tab strip in [`app/src/views/reports-view.ts`](../../app/src/views/reports-view.ts) will not scale. Instead, TwinEntry should adopt KMyMoney's **master-detail Reports Hub + shared filter engine**:

```mermaid
flowchart LR
  Filter["Shared TransactionFilterSpec (8 dimensions)"] --> Search["Global Find Transactions (Ctrl+Shift+F)"]
  Filter --> Engines["Composable Report Engines (@twinentry/core)"]
  Engines --> Pivot["Summary / Pivot Engine (Income/Exp, Net Worth, Budget, ProgramGroup)"]
  Engines --> TxReg["Itemized Transaction Engine (Account, Category, Payee, Tag, Tax)"]
  S["Active Schedules & History"] --> Forecast["5-Tab Forecast Engine"]
  Pivot --> Hub["Categorized Reports Hub + Configure Drawer + Saved REPORTS"]
  TxReg --> Hub
  Forecast --> Hub
```

1. **Categorized Report Catalog (Left Sidebar) + Full-Width Canvas (Right):**
   - Replace the flat tab bar with a **collapsible grouped catalog** with an instant search box at the top (collapsible for wide multi-column tables and printing):
     - **★ Favorites & Saved Reports:** User-configured `<REPORTS>` persisted inside `.kmy` and pinnable to the Home View.
     - **Income & Expenses:** Income & Expenses by Period (Monthly / Quarterly / Yearly + multi-year comparison), Category Breakdown, Cash Flow Transactions (itemized liquidity-only).
     - **Net Worth & Balances:** Net Worth Timeline, Account Balances by Type (point-in-time Balance Sheet), 7-Day & Multi-Month Cash Flow Forecast.
     - **Transactions & Audits:** Itemized Transaction Register grouped by Account, Category, Month/Week, Payee, Tag, or Reconciliation Status; Bank Reconciliation Statement; Tax Transactions (`Tax=Yes`).
     - **Budgets:** Monthly/Yearly Budget printout, Budget vs. Actual (with chart toggle).
     - **Investments:** Holdings by Account / Type, Investment Transactions (qty & share price), Annualized IRR Performance, Capital Gains & Tax Lots, Investment Price & Worth Graphs.
     - **Information:** Structural metadata reference reports (Account Information, Loan Information, Schedule Information).
     - **Nonprofit / PTA (Shared with [`myptez-feature-parity.md`](./myptez-feature-parity.md)):** Treasurer's Report, Financial Secretary's Report, Fundraiser & Program Net Profit, Form 990-EZ / CA 199 Worksheet (collapsible/optional so personal users aren't cluttered).
2. **Composable Core Engines & Uniform Report Chrome:**
   - Factor most built-in and custom reports onto two reusable engines in `@twinentry/core`:
     - **Summary / Pivot Engine** (rows = Account / Category / Payee / Tag / `ProgramGroup`; columns = Month / Quarter / Year / Budget / Variance; configurable detail level `All` / `Top-Level` / `Groups` / `Total`), and
     - **Itemized Transaction Query Engine** (filtered splits grouped with subtotals by Account, Category, Payee, Tag, or Tax line).
   - Every report shares a compact header (`Title`, `★ Favorite`, **`Configure…`** drawer, **`Save As…`**, uniform **CSV** & **HTML/Print** export) while declaring its own natural parameter strip (`date-range + interval`, `budget + period`, `account + statement-date`, `forecast horizon`, or `tax year`).
3. **Custom Saved Reports (`<REPORTS>`) & Shared 8-Dimension `TransactionFilterSpec`:**
   - Promote KMyMoney's `<REPORTS>` XML section from `kmyMeta` passthrough into full `SavedReportConfig` records in `LedgerState.reports` (preserving unknown attributes/elements in `kmyMeta`).
   - Support KMyMoney's **Report Configuration** tabs:
     - **Report tabs:** _General_ (Name, Comment, Convert to base currency, ★ Favorite), _Rows/Columns_ (Organize by, Detail level, Show Columns checkboxes, Include Transfers / Scheduled / Unused / Investments, Budget selector), _Range_ (Date presets + Y-axis/data range), and _Chart_ (`Line`, `Bar`, `Stacked Bar`, `Pie`, `Ring`, gridlines, values, Table ↔ Chart toggle).
     - **Filters tabs (shared 1:1 with Global Find Transactions):** _Date_, _Text_ (contains / not-contains, case-sensitive, regex), _Account tree_, _Category tree_, _Tag_, _Payee_, _Amount_ (exact or min–max), and _State / Type_ (Reconcile state, Payments/Deposits/Transfers, Valid/Unbalanced).
4. **Global Find Transactions (`Ctrl+Shift+F`):**
   - Reuse the exact same `TransactionFilterSpec` and 8-tab filter UI in a global cross-account **Find Transactions** modal showing matching splits/transactions with 1-click jump straight to the transaction in its account ledger.
5. **5-Tab Cash Flow Forecast (`Reports → Forecast`):**
   - Implement a pure `computeCashFlowForecast(state, options)` engine in `@twinentry/core` supporting KMyMoney's two methods (**Scheduled & Future Transactions** including dynamic loan splits, and **History-Based Moving Average**) across KMyMoney's **5 forecast views**: _Summary_ (account cycle balances + low-balance/overdraft alerts), _Details_ (per-date columns + net change), _Advanced_ (min/max/average per cycle), _Budget Forecast_ (category-level monthly projection), and _Chart_ (using `@twinentry/charts`).
6. **Tax Report & `Tools → Check Consistency`:**
   - **Tax Report:** Filter transactions across categories flagged `Tax=Yes` (KMyMoney's native `<ACCOUNT><KEYVALUEPAIRS><PAIR key="Tax" value="Yes"/>`) grouped by category or payee and tax year, with CSV/print export.
   - **Consistency Check (`Tools → Check Consistency`):** Port KMyMoney's read-only + auto-repair audit checks:
     - Unbalanced transactions (`sum(split.value) !== 0`),
     - Splits referencing missing accounts, payees, or tags,
     - Missing currency/security prices on foreign-currency or investment splits,
     - Orphaned schedules pointing to deleted accounts,
     - Reconciled (`R`) splits dated after an account's latest `reconciliationHistory` entry.

---

### 3.5 Home View Widgets, Ledger Ergonomics, Payee Matching & Settings

1. **Customizable Home View Widgets:**
   - Extend `<te-home-view>` with toggleable/reorderable KMyMoney-style summary widgets: **★ Favorite Reports**, **Current-Month Budget & Overruns**, **Current-Month Cash Flow Summary**, and **Account / Net Worth Forecast Summary** alongside Preferred Accounts and Upcoming Schedules.
2. **Ledger Power-User Actions & Account Guardrails:**
   - **Duplicate Transaction (`Ctrl+D`)**, **Create Schedule from Selected Transaction**, **Move Transaction to Another Account**, and **Configurable Register Sort Order** (multi-key sort by Post Date, Entry Date, Number, Payee, Amount, Reconcile State).
   - **Multi-Select Bulk Ledger Editing:** Checkbox / `Shift+Click` / `Cmd+Click` multi-row selection in `<te-virtual-ledger>` with a floating action bar (**Set Category**, **Set Payee**, **Add/Remove Tag**, **Set Reconcile State (`·` / `C`)**, **Delete Selected**) dispatching a single undoable `batch` command (respecting locked `R`/`F` split confirmations).
   - **Account Balance Limits:** Honor KMyMoney's Credit Limit / Minimum Balance KVPs with visual warnings in Accounts, Ledgers, and Forecast views.
3. **Payee Matching Rules (`<MATCH>`), Link Matching & Memorized Templates:**
   - Promote KMyMoney's `<PAYEE>` `matchingenabled`, `usingmatchkey`, `matchignorecase`, `matchkey` (regex/substring patterns), and `<ADDRESS>` child element into first-class fields on `Payee` (already preserved on round-trip via `kmyMeta`), plus optional **Account Numbers / IBAN** and **Link Matching** (URL pattern templates turning reference numbers in memos into clickable links).
   - Expose matching rules and default split templates in the **Payees** inspector, and run the matcher during OFX/CSV import and new transaction entry.
   - **Memorized Transaction Templates:** Allow saving any multi-split transaction as a reusable template (e.g., paycheck with 6 tax/401k splits).
4. **Medium / Nice-to-Have KMyMoney Polish:**
   - **Category VAT Auto-Splitting:** Optional VAT % rate + linked VAT tax category on categories to auto-generate two-way VAT splits on entry.
   - **Tag Lifecycle:** Closed tag state and reassign-transactions prompt on tag deletion.
   - **Settings / Preferences Panel:** Persistent preferences for default ledger sort, hide-reconciled toggle, schedule preview days, holiday calendar region for weekend shifting, and custom online quote source configs.

---

### 3.6 Investments & Securities Depth

1. **Per-Lot Cost Basis & Capital Gains Report:**
   - Build a pure `computeInvestmentLots(state, accountId, method: 'fifo' | 'average-cost')` engine in `@twinentry/core` using exact `Rational` share counts and basis.
   - Support **Capital Gains Report** (realized short-term vs. long-term gains/losses by tax year, adjusting for stock splits and reinvested dividends) and **Unrealized Gain/Loss** breakdown per lot.
2. **Return of Capital & Interest Income Actions:**
   - Expose dedicated **Return of Capital** (reduces cost basis without changing share count) and **Interest Income** (`IntIncome`) actions in the investment entry form, matching KMyMoney's native split action strings.
3. **Brokerage Auto-Creation & Price Sources:**
   - Offer a **"Create matching Brokerage account"** checkbox when creating an Investment account (mirroring KMyMoney's `<Name> (Brokerage)` convention).
   - Add pluggable client-side price quote adapters alongside Finnhub (e.g., user-configured CORS-friendly JSON/CSV endpoints and manual bulk price CSV import).

---

### 3.7 Budgets

Native `<BUDGETS>` XML codec, `Budget` state/commands, monthly/seasonal editor, and **Budget vs. Actual** reporting are designed in full in [`myptez-feature-parity.md` Section 3.1](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting). Implementing that design delivers 100% of KMyMoney's `<BUDGETS>` parity as well.

---

### 3.8 File Formats, Encryption & Niche KMyMoney Entities

| Feature                                          | KMyMoney Behavior                                                        | Recommended TwinEntry Approach                                                                                                                                                                                                                                                                      |
| :----------------------------------------------- | :----------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GPG-Encrypted `.kmy`**                         | Encrypts gzip XML with local `gpg` binary                                | **Optional / Phase 4:** Detect OpenPGP ASCII-armored / binary headers on open and show a clear message; evaluate either passphrase-based WebCrypto AES-GCM `.kmy.enc` or an optional desktop/CLI decrypt helper under `tools/` rather than pulling a large OpenPGP library into the browser bundle. |
| **SQLite / MySQL / PostgreSQL Backends**         | Desktop QtSql database storage                                           | **Out of scope for browser:** Replace with `@twinentry/state`'s `StorageBackend` abstraction (File System Access API, Shared Cloud Drive, or optional command-log sync server) while keeping `.kmy` as the universal interchange format.                                                            |
| **Cost Centers (`<COSTCENTERS>`)**               | Optional project/department dimension on splits                          | **Keep passthrough-only for now:** TwinEntry's existing **Tags** cover 95% of cost-center tracking; promote `<COSTCENTERS>` to UI only if users request strict KMyMoney cost-center parity.                                                                                                         |
| **Woob Python Bank Scraper & QtSql Debug Tools** | Local Python 3 bank-scraper plugin; QtSql/SQL-generation developer tools | **Out of scope for browser:** Incompatible with 100% client-side browser PWA without a local Python/SQL runtime.                                                                                                                                                                                    |
| **Check Printing**                               | KMyMoney Check Printing plugin                                           | Covered in [`myptez-feature-parity.md` Section 3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing) via calibrated `@media print` CSS.                                                                                                                                |

---

## 4. Recommended Phased Roadmap

Prioritized for personal daily-driver KMyMoney replacement first (**Loans**, **Schedules**, **Investments**, **Budgets**, then **Reports/Search** and **Bank Imports**):

1. **Phase 1 — Loans & Schedules Completion (Completed):**
   - ✅ Unified Loan Dialog (Accounts, Loan Ledgers, Scheduled) with edit, variable rate (`ir-YYYY-MM-DD`) history + auto-recalculation, **Escrow / Additional Fees** splits, `asset-loan` lending, balloon `final-payment` solver, and full Amortization & Extra-Principal Payoff tab.
   - ✅ Full in-place **Schedule Editor**, safe non-mutating overdue `autoEnter` banner, variable-amount / loan extra-principal Enter confirmation dialog (with schedule-template & date-shift propagation), Scheduled **Calendar view**, and inline overdue/due-today + optional **Upcoming** scheduled preview in Ledgers.
2. **Phase 2 — Investments, Budgets & Unified UI Primitives (Completed):**
   - ✅ Exact `Rational` FIFO & Average Cost **Capital Gains & Lot Basis Report** (Short-Term vs. Long-Term realized gains, CSV export, print/PDF) + **Open Tax Lots** panel in Investments.
   - ✅ Dedicated **Return of Capital** (`ReturnOfCapital`) & **Interest Income** (`IntIncome`) flows and **Brokerage auto-creation** (`<Name> (Brokerage)`).
   - ✅ Native `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals), and **Reports → Budget vs. Actual** (shared with myPTEZ Phase 1).
3. **Phase 3 — Scalable Reports Hub, Shared Filter Engine & Global Search:**
   - Replace the flat report tab bar with the **Categorized Reports Hub** (collapsible sidebar + ★ Favorites & Saved `<REPORTS>`).
   - Build the shared 8-dimension **`TransactionFilterSpec`** + filter drawer powering both **Report Configuration** and **Global Find Transactions (`Ctrl+Shift+F`)**.
   - Add the composable **Summary/Pivot** and **Itemized Transaction** report engines (delivering Transactions-by-Account/Category/Status, Cash Flow, Investment Transactions/Holdings/IRR, Tax Report, Information Reports, configurable chart types, and uniform CSV/Print export).
   - Add the **5-Tab Cash Flow Forecast**, **Check Consistency** audit tool, and customizable **Home View** widgets (Favorite Reports, Budget & Cash Flow summaries, Forecast).
4. **Phase 4 — Bank Imports/Exports, Payee Matching & Ledger Power Tools (Bridge to Dual-Purpose Format):**
   - Client-side **OFX / QFX / QIF / CSV / GnuCash** importer with `bankId` deduplication, uncleared-check matching, transfer detection, and manual **Match / Unmatch / Accept**, plus **CSV / QIF Export** and **Account Templates**.
   - Native `<MATCH>` payee regex/keyword rules + **Multi-select Bulk Ledger Edit**, **Duplicate / Move / Schedule-from-Transaction**, **Account Balance Limits**, and readiness to demote `.kmy` to Import/Export once personal cutover is complete.
