# Design Doc: KMyMoney Feature Parity for TwinEntry

> [!NOTE]
> This design document maps **TwinEntry's** current parity with desktop **KMyMoney 5.x**, records the architecture of completed parity subsystems, and specifies concrete designs for the remaining gaps—excluding Budgets (covered in [`myptez-feature-parity.md`](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting))—while preserving TwinEntry's core invariants: **100% client-side privacy**, **exact `BigInt` `Rational` math**, **lossless `.kmy` / `.xml` round-tripping**, and **`lit` as the sole runtime dependency**. For prioritized execution order across both KMyMoney and PTA/myPTEZ tracks, see [`roadmap.md`](./roadmap.md).

---

## 1. Current Parity Snapshot

| Capability                                                          | TwinEntry Today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Desktop KMyMoney 5.x                                                                                                                                                                                                         | Parity Status                                                                                                                                                     |
| :------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Double-entry ledger, splits, tags, institutions, multi-currency** | Full `@twinentry/core` ledger, virtualized register, unified `<te-splits-editor>`, searchable domain pickers, 60-step undo/redo, lossless `.kmy` 5.1/5.2 codec                                                                                                                                                                                                                                                                                                                                         | Full double-entry register, multi-currency, tags, institutions                                                                                                                                                               | **At parity**                                                                                                                                                     |
| **Bank reconciliation & historical statements**                     | Setup modal (with optional adjustment **Payee** + bank interest/fees, positive **Balance Owed** on liabilities), default `Hide reconciled` + scroll anchoring, live `⧗ Reconciling through` cutoff bar, locked `R` splits, LIFO reconciliation undo, inline ledger dividers, printable multi-page Reconciliation Statement Reports                                                                                                                                                                     | Reconciliation wizard, locked `R` splits, reconciliation history KVPs                                                                                                                                                        | **At parity / Ahead** (built-in historical reconciliation reports & live cutoff bar)                                                                              |
| **Loans & mortgages**                                               | Unified Loan Dialog (Accounts, Ledgers, Scheduled), `loan` & `asset-loan`, variable-rate `ir-YYYY-MM-DD` history + auto-recalc, escrow/fee splits, balloon `final-payment` solver, exact Amortization & Extra-Principal Payoff tab                                                                                                                                                                                                                                                                     | Create & edit liability/asset loans, variable-rate history (`ir-YYYY-MM-DD`), escrow/fee splits, balloon solver, full amortization preview                                                                                   | **At parity**                                                                                                                                                     |
| **Scheduled transactions**                                          | Full in-place Schedule Editor (multi-split, frequency multiplier, end date, `lastDayInMonth`, `fixed`, `autoEnter`), variable-amount & loan extra-principal Enter dialog, safe overdue `autoEnter` banner, List & Calendar views, optional Ledger upcoming preview                                                                                                                                                                                                                                     | In-place full schedule editor, `autoEnter` on startup, variable/estimated amount entry prompt, calendar view, inline ledger preview                                                                                          | **At parity**                                                                                                                                                     |
| **Budgets**                                                         | First-class `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals, any 12-month start date), and **Reports → Budget vs. Actual** with CSV & print/PDF                                                                                                                                                                                                                                                     | Native `<BUDGETS>` editor & Budget-vs-Actual reports                                                                                                                                                                         | **At parity**                                                                                                                                                     |
| **Investments & securities**                                        | Buy/sell/dividend/reinvest/interest-income/return-of-capital/yield/split/add/remove shares, FIFO & Average Cost lot basis & Capital Gains report (ST/LT, CSV export), Open Tax Lots view, Brokerage auto-creation, Finnhub + CSV quotes                                                                                                                                                                                                                                                                | Lot-level cost basis / capital gains reports, Return of Capital & Interest Income flows, multi-provider price scrapers, brokerage auto-creation                                                                              | **At parity** (Finnhub + CSV quotes; IRR report tracked below)                                                                                                    |
| **Reports hub, saved `<REPORTS>`, Forecast & Search**               | Master-detail **Reports Hub** (`★ Favorites` + 5 groups, 11 built-in kinds incl. **2D Pivot Grids**, **Account Balances by Type / Institution**, and Itemized Transactions), lossless `<REPORTS>` codec + **Report Configure** modal (layout, multi-series Line/Bar/Stacked-Bar/Pie/Ring charts, `chartbydefault`, dynamic `dateLock`, `columnsaredays`, row/column totals), shared 8-dimension `TransactionFilterSpec`, **Global Find Transactions (`Ctrl+Shift+F`)**, and **Check Book Consistency** | Categorized Report Hub, configurable `<REPORTS>`, Global Find (`Ctrl+Shift+F`), 5-tab Cash Flow Forecast, Tax Report, Investment Holdings/IRR, Information Reports, `Tools → Check Consistency`                              | **Substantially complete** (Forecast & Tax/IRR/Info reports remaining)                                                                                            |
| **Home view, ledger ergonomics & Payees**                           | Home KPIs, Preferred Accounts & Upcoming Schedules; Payee CRUD, default category, merge, and full `<PAYEE>` matching rules (`usingmatchkey` / `matchignorecase` / `matchkey` engine + `<te-payee-matching-editor>` live test UI); Tag CRUD & colors (`closed` parsed in `.kmy`); inline amount math (`40+9.75`); click-to-jump Payee/Category links                                                                                                                                                    | Customizable Home widgets (Favorite Reports, Budget & Cash Flow summaries, Forecast), Duplicate/Move/Schedule-from-Tx, configurable sort, Account Balance Limits, Link Matching, multi-select bulk edit, memorized templates | **Partial**                                                                                                                                                       |
| **Bank statement imports & exports**                                | `.kmy`/`.xml` books + price CSV import, client-side **OFX / QFX** (SGML v1 & XML v2) + configurable **CSV** bank statement import (`Split.bankId` dedupe, ±4-day / check-# `· → C` match, Payee `<MATCH>` categorization, opposite-sign transfer linking, per-account CSV profiles), **Account Register CSV Export**, report CSV export; `<ONLINEJOBS>` preserved via passthrough                                                                                                                      | OFX / QFX / QIF / CSV / GnuCash import with duplicate, transfer & manual Match/Accept; register CSV & QIF export; Account Templates; AqBanking / KBanking online download                                                    | **Substantially complete** (QIF, GnuCash XML, Account Templates & manual two-row Match/Unmatch remaining)                                                         |
| **Encryption, SQL backends & niche entities**                       | Plain `.xml` and gzip `.kmy` via `StorageBackend`; `<COSTCENTERS>` preserved via passthrough                                                                                                                                                                                                                                                                                                                                                                                                           | GPG-encrypted `.kmy`, SQLite/MySQL backends, `<COSTCENTERS>` UI, Check Printing                                                                                                                                              | **Missing / Out of scope** (Check Printing covered in [`myptez-feature-parity.md`](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing)) |

---

## 2. Architectural Guardrails & Format Transition Strategy

> [!IMPORTANT]
> **Two-Stage Format Strategy:** TwinEntry preserves **strict lossless `.kmy` round-tripping** as its primary file format until personal desktop KMyMoney workflows are completely replaced and battle-tested on real books. Once personal KMyMoney parity is reached, TwinEntry can transition in Stage 2 to a **native dual-purpose storage format** (for personal + PTA/nonprofit collaboration, unlocking receipt attachments, per-user audit logs, and multi-user RBAC sync) while retaining `@twinentry/kmy` as a first-class **Import / Export interchange format**.

Every feature below adheres to [`AGENTS.md`](../../AGENTS.md):

1. **Lossless `.kmy` Round-Tripping First:** Populate native KMyMoney XML elements and `<KEYVALUEPAIRS>` (`ir-YYYY-MM-DD`, `final-payment`, `interest-calculation`, `<PAYEE>` matching attributes, `<REPORTS>`, `<BUDGETS>`, `Split.bankId`) so books edited in TwinEntry open cleanly in desktop KMyMoney and vice versa.
2. **Exact `Rational` Arithmetic Everywhere:** Loan amortization, balloon solvers, escrow allocations, cash-flow forecasts, and investment lot cost basis use `Rational` (`BigInt` numerator/denominator) from `@twinentry/core` with zero IEEE-754 rounding drift.
3. **Command-Sourced Mutations:** Every edit (loan reconfiguration, schedule update, bulk ledger reassignment, imported transaction batch) flows through `LedgerSessionStore.dispatch(command)` so undo/redo and cloud `StorageBackend` sync stay consistent.
4. **Zero New Runtime Dependencies:** Keep `lit` as the sole runtime dependency; implement OFX/QFX/QIF/CSV parsers and amortization/forecast engines in pure TypeScript under `packages/`.

---

## 3. Feature Designs & Implementation Status

### 3.1 Complete Loan & Mortgage Support (Implemented)

Implemented across [`packages/core/src/loans.ts`](../../packages/core/src/loans.ts), [`packages/core/src/commands/normalize-loans.ts`](../../packages/core/src/commands/normalize-loans.ts), [`packages/kmy/src/kvp.ts`](../../packages/kmy/src/kvp.ts), and [`app/src/shared/te-loan-dialog.ts`](../../app/src/shared/te-loan-dialog.ts):

1. **Create & Edit Loans with Variable Interest Rate History (`ir-YYYY-MM-DD`):** `create-amortized-loan` and `update-amortized-loan` commands manage `termMonths`, `periodicPayment`, `compoundingFrequency`, `interestCategoryId`, `interestRateType`, and `interestRateHistory` (`<te-loan-rate-history-editor>`), selecting the latest effective rate `<= postDate` and supporting automatic payment recalculation.
2. **Escrow / Additional Recurring Fees Splits:** Preserves non-principal, non-interest counter-splits (property tax, insurance, PMI) via `<te-splits-editor>` while keeping amortization strictly on principal + interest.
3. **Borrowing (`loan`) & Lending (`asset-loan`):** Supports both liability loans and asset loans (`type="14"`) with inverted split signs.
4. **Amortization Schedule & Extra-Principal Payoff Calculator:** Pure `generateAmortizationSchedule` engine rendered in [`te-loan-amortization-panel.ts`](../../app/src/shared/te-loan-amortization-panel.ts) with interactive extra-monthly-principal payoff simulation.
5. **Balloon `final-payment` & Interest Timing:** Exact `Rational` balloon solver + KMyMoney `interest-calculation` KVP (`payment-received` vs. `payment-due`).
6. **Cross-Workspace Integration:** Accessible directly from **Accounts**, **Ledgers** (loan header actions), and **Scheduled**.

---

### 3.2 Scheduled Transactions Parity (Implemented)

Implemented across [`packages/core/src/schedules.ts`](../../packages/core/src/schedules.ts), [`packages/core/src/schedule-recurrence.ts`](../../packages/core/src/schedule-recurrence.ts), and [`app/src/features/schedules/te-schedules-view.ts`](../../app/src/features/schedules/te-schedules-view.ts):

1. **In-Place Schedule Editor (`<te-schedule-editor-dialog>`):** Edits name, type, frequency, multiplier, start/next/end dates, `lastDayInMonth`, weekend shifting, `autoEnter` / `fixed` flags, and multi-split templates.
2. **Safe Overdue `autoEnter` Banner (`<te-overdue-autoenter-banner>`):** Detects overdue `autoEnter` schedules on book load without mutating state silently on open, allowing 1-click undoable batch entry.
3. **Variable Amount & Loan Extra-Principal Prompt (`<te-enter-schedule-dialog>`):** Prompts before posting non-fixed bills or scheduled loan payments (supporting single-occurrence `extraPrincipal` or propagating updated split amounts/dates back to the template).
4. **Calendar View & Inline Register Preview:** Monthly CSS Grid calendar (`<te-schedule-calendar>`) plus overdue/due-today inline ledger rows and optional `<te-ledger-upcoming-strip>` preview in **Ledgers**.

---

### 3.3 Bank Statement Imports & Exports

Shared with [`myptez-feature-parity.md`](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import), with KMyMoney-compatible matching behavior.

#### Already Implemented

- **Core Client-Side Importers & UI (`packages/core/src/statement-import/` + `<te-statement-import-dialog>`):**
  - **OFX / QFX (v1 SGML & v2 XML):** [`ofx.ts`](../../packages/core/src/statement-import/ofx.ts) parses `<STMTTRN>` / `<INVTRAN>` blocks into candidate transactions, capturing `<FITID>` into `Split.bankId`, `<CHECKNUM>` into `Split.number`, `<DTPOSTED>` into civil `postDate`, and `<TRNAMT>` into exact `Rational`.
  - **CSV Importer + Register CSV Export:** [`csv.ts`](../../packages/core/src/statement-import/csv.ts) and [`te-statement-import-csv-mapper.ts`](../../app/src/features/statement-import/te-statement-import-csv-mapper.ts) provide auto-inferred and configurable column mapping (Date, Payee, Memo, Outflow/Inflow or Signed Amount, Check #, Category Hint, Bank/Ref ID) with privacy-safe per-account profiles in `localStorage` ([`csv-import-profiles.ts`](../../app/src/state/csv-import-profiles.ts)), paired with client-side **Account Register CSV Export** ([`register-csv.ts`](../../packages/core/src/register-csv.ts)) over any filtered register view.
- **KMyMoney-Style Transaction Matching Engine ([`matcher.ts`](../../packages/core/src/statement-import/matcher.ts) + [`command-builder.ts`](../../packages/core/src/statement-import/command-builder.ts)):**
  1. **Exact `bankId` Deduplication:** Skips rows whose `bankId` already exists on any split in the target account.
  2. **Uncleared Transaction Match:** Matches imported rows against existing uncleared (`·`) splits by amount + configurable date window (default ±4 days) or exact check number; on commit, merges memo/check-#, attaches `bankId`, and promotes reconcile state to **Cleared (`C`)** without altering existing multi-category splits.
  3. **Payee Auto-Categorization:** Applies `<PAYEE>` matching rules (Section 3.5) and `defaultAccountId` / historical payee categories for net-new transactions.
  4. **Transfer Detection:** Detects matching opposite-sign imported transactions across accounts and proposes linking them into a single transfer (`link-transfer`) instead of creating duplicate entries, committing the entire import as a single undoable `batch` command.

#### Remaining to Implement

- **Manual Import Matching (`Match` / `Unmatch` / `Accept`):**
  - Allow selecting two transactions in a ledger to manually merge an imported row with a hand-entered transaction when auto-matching misses, plus a subtle "Imported" badge until accepted.
- **Secondary & Migration Formats:**
  - **QIF Import & Export:** `!Type:Bank`, `!Type:CCard`, `!Type:Cash`, and `!Type:Invst` sections, including split lines (`S`/`E`/`$`).
  - **GnuCash XML Import & Account Hierarchy Templates:** Desktop GnuCash book migration and starter chart-of-accounts template import/export.
- **Online Banking (`AqBanking` / `KBanking`) Scope Note:**
  - Direct OFX / HBCI / FinTS bank connections require native TLS sockets or paid aggregator APIs due to browser CORS and credential security rules. TwinEntry preserves `<ONLINEJOBS>` losslessly and focuses on frictionless **OFX/QFX/CSV file import**, leaving room for an opt-in **SimpleFIN Bridge** adapter later without a TwinEntry-hosted server.

---

### 3.4 Scalable Reports Hub, Saved `<REPORTS>`, Shared Filter Engine, Forecast & Consistency Check

```mermaid
flowchart LR
  Filter["Shared TransactionFilterSpec (8 dimensions)"] --> Search["Global Find Transactions (Ctrl+Shift+F)"]
  Filter --> Engines["Composable Report Engines (@twinentry/core)"]
  Engines --> Pivot["Summary / Pivot Engine (Income/Exp, Net Worth, Budget, ProgramGroup)"]
  Engines --> TxReg["Itemized Transaction Engine (Account, Category, Payee, Tag, Tax)"]
  S["Active Schedules & History"] --> Forecast["5-Tab Forecast Engine"]
  Pivot --> Hub["Categorized Reports Hub + Configure Modal + Saved REPORTS"]
  TxReg --> Hub
  Forecast --> Hub
```

#### Already Implemented

1. **Categorized Master-Detail Reports Hub (`<te-reports-catalog>` + `<te-reports-view>`):** Collapsible left sidebar with instant search, `★ Favorites`, and 5 built-in groups (_Income & Expenses_, _Net Worth & Balances_, _Transactions & Audits_, _Budgets_, _Investments_), paired with `<te-report-period-bar>` (Calendar/Fiscal Year stepper, presets, and Monthly/Bi-Monthly/Quarterly/Yearly/Weekly/Daily/Single-Column intervals), adaptive **2D Pivot Grids** (`<te-pivot-report-table>`) + vertical **Timeline Summary** fallback (`> 24` periods), **Account Balances by Type / Institution** (`<te-account-balances-report>`), CSV export, and print formatting.
2. **Saved `<REPORTS>` XML Codec & Report Configure Modal:** Full round-trip `<REPORTS>` parser/serializer in [`packages/kmy/src/sections/reports.ts`](../../packages/kmy/src/sections/reports.ts) (`pivottable` & `querytable`, `columnsaredays`, `chartbydefault`, `hidetransactions`, `showrowtotals`, `showcolumntotals`, `includeunused`, `skipZero`, `negexpenses`, open-ended `<DATES>`), `SavedReportConfig` (`upsert-report` / `delete-report`), `<te-report-config-dialog>` (name, favorite, dynamic `dateLock`, interval, group-by, detail level, `Line` / `Bar` / `Stacked Bar` / `Pie` / `Ring` / `None` chart configuration), and multi-series + single-sided SVG Cartesian/Pie/Ring chart rendering in [`packages/charts/`](../../packages/charts/src/te-financial-chart.ts).
3. **Shared 8-Dimension `TransactionFilterSpec`, Itemized Transactions & Global Find (`Ctrl+Shift+F`):** Pure filter engine in [`transaction-filter.ts`](../../packages/core/src/transaction-filter.ts) + shared `<te-transaction-filter-panel>` in `@twinentry/ui`, powering both `<te-transaction-report>` (grouped by Account, Category, Payee, Tag, Month, Reconcile State, or flat, including `hidetransactions` group summaries) and global cross-account `<te-find-transactions-dialog>` with 1-click ledger jump and "Open as Report".
4. **Book Consistency Check (`Check` / `Jump ⌘K → Check Book Consistency…`):** Pure `checkLedgerConsistency` + `buildConsistencyRepairCommand` engine in [`consistency.ts`](../../packages/core/src/consistency.ts) and `<te-consistency-check-dialog>` in [`te-consistency-check-dialog.ts`](../../app/src/features/consistency-check/te-consistency-check-dialog.ts) auditing unbalanced splits, dangling entity/report/budget references, missing FX/security prices, orphaned/closed-account schedules (honoring KMyMoney `autoCalc` loan sentinels), and post-statement `R` splits, with 1-click jump and undoable batch auto-repair.

#### Remaining to Implement

1. **5-Tab Cash Flow Forecast (`Reports → Forecast`) & Forecast Pivot `<REPORT>` Parity:**
   - Pure `computeCashFlowForecast(state, options)` engine in `@twinentry/core` supporting KMyMoney's two methods (**Scheduled & Future Transactions** including dynamic loan splits, and **History-Based Moving Average**) across KMyMoney's **5 forecast views**: _Summary_ (account cycle balances + low-balance/overdraft alerts), _Details_ (per-date columns + net change), _Advanced_ (min/max/average per cycle), _Budget Forecast_ (category-level monthly projection), and _Chart_ (`@twinentry/charts`).
   - **Saved Forecast & Scheduled Pivot Reports (`<REPORT type="pivottable 1.15">`):** Parse and honor KMyMoney's `includesforecast="1"`, `includeschedules="1"`, `includesactuals`, and `includesmovingaverage` attributes on `SavedReportConfig` and wire them into `computePivotReport` so saved Forecast-group reports (e.g., _Net Worth Forecast Graph (1 year)_ with `group="Forecast"`, `datelock="next12months"`, `rowtype="assetliability"`, `columnsaredays="1"`, `includesforecast="1"`, `includesactuals="0"`) project upcoming scheduled transactions (including dynamic loan interest/principal splits) across future date columns instead of rendering flat balances.
2. **Remaining Built-In Report Kinds:**
   - **Tax Transactions Report:** Filter splits across categories flagged `Tax=Yes` (`<ACCOUNT><KEYVALUEPAIRS><PAIR key="Tax" value="Yes"/>`, plus a `Tax-related` checkbox in `<te-category-dialog>`) grouped by category or payee for a tax year.
   - **Cash Flow Transactions (Liquidity-Only)**.
   - **Investments Depth Reports:** Holdings by Account/Type and Annualized IRR Performance.
   - **Information Reference Reports:** Structural metadata tables for Accounts, Loans, and Schedules.
   - **Collapsible Nonprofit / PTA Catalog Group:** Hosts the reports specified in [`myptez-feature-parity.md` Section 3.3](./myptez-feature-parity.md#33-nonprofit--pta-board-reports--print-polish) when nonprofit features are used.

---

### 3.5 Home View Widgets, Ledger Ergonomics, Payee Matching & Settings (Remaining)

1. **Payee Matching Rules (`<PAYEE>` Match Keys — Implemented) & Link Matching (Remaining):**
   - **Implemented:** `Payee` (`matchType`, `usingMatchKey`, `matchIgnoreCase`, `matchKeys`) and [`packages/kmy/src/sections/entities.ts`](../../packages/kmy/src/sections/entities.ts) round-trip KMyMoney 5.x `matchingenabled`, `usingmatchkey`, `matchignorecase`, and `matchkey` losslessly; [`payee-matching.ts`](../../packages/core/src/payee-matching.ts) provides pure `matchPayeeForImportedText(state, rawPayee, rawMemo)` evaluation; and [`te-payee-matching-editor.ts`](../../app/src/features/entities/te-payee-matching-editor.ts) adds full pattern editing and live sample bank-text testing inside [`te-payees-view.ts`](../../app/src/features/entities/te-payees-view.ts).
   - **Remaining:** Optional **Link Matching** (URL templates turning invoice/reference numbers in memos into clickable links) and **Memorized Transaction Templates** (saving complex multi-split paychecks/bills for quick recall).
2. **Ledger Power-User Actions & Account Guardrails:**
   - **Duplicate Transaction (`Ctrl+D`)**, **Create Schedule from Selected Transaction**, **Move Transaction to Another Account**, and **Configurable Register Sort Order** (multi-key sort by Post Date, Entry Date, Number, Payee, Amount, Reconcile State).
   - **Multi-Select Bulk Ledger Editing:** Checkbox / `Shift+Click` / `Cmd+Click` multi-row selection in `<te-virtual-ledger>` with a floating action bar (**Set Category**, **Set Payee**, **Add/Remove Tag**, **Set Reconcile State (`·` / `C`)**, **Delete Selected**) dispatching a single undoable `batch` command (respecting locked `R`/`F` split confirmations).
   - **Account Balance Limits:** Honor KMyMoney's `minBalanceEarly` / `minBalanceAbsolute` / `maxCreditEarly` / `maxCreditAbsolute` KVPs with visual badges in Accounts, Ledgers, and Forecast views.
   - _(Shared with [`myptez-feature-parity.md`](./myptez-feature-parity.md)):_ **Audit-Safe Check Voiding** (`void-transaction`) and **Batch Deposit Slip** entry fit directly alongside these ledger workflow upgrades.
3. **Customizable Home View Widgets:**
   - Extend [`te-home-view.ts`](../../app/src/features/home/te-home-view.ts) with toggleable/reorderable KMyMoney-style summary cards: **★ Favorite Reports**, **Current-Month Budget & Overruns**, **Current-Month Cash Flow Summary**, and **Account / Net Worth Forecast Summary** alongside Preferred Accounts and Upcoming Schedules.
4. **Medium / Nice-to-Have KMyMoney Polish:**
   - **Tag Lifecycle UI:** Expose `Tag.closed` (already in `@twinentry/core` + `@twinentry/kmy`) in `<te-tags-view>` and `<te-tag-picker>`, plus optional reassign-on-delete.
   - **Category VAT Auto-Splitting:** Optional VAT % rate + linked VAT tax category on categories to auto-generate two-way VAT splits on entry.
   - **Settings / Preferences Dialog:** Persistent preferences for default ledger sort, hide-reconciled toggle, schedule preview horizon, holiday weekend-shift region, and custom online quote endpoints.

---

### 3.6 Investments & Securities Depth (Implemented)

Implemented across [`packages/core/src/investment-lots.ts`](../../packages/core/src/investment-lots.ts), [`packages/core/src/investments.ts`](../../packages/core/src/investments.ts), [`app/src/features/investments/te-investments-view.ts`](../../app/src/features/investments/te-investments-view.ts), and [`app/src/features/reports/te-capital-gains-report.ts`](../../app/src/features/reports/te-capital-gains-report.ts):

1. **Per-Lot Cost Basis & Capital Gains Report:** Exact `Rational` FIFO & Average Cost lot engine (`computeInvestmentLots`), Open Tax Lots panel (`<te-investment-lots-panel>`), and Short-Term / Long-Term Capital Gains report with CSV & print export.
2. **Complete Split Actions:** Buy, Sell, Dividend, Reinvest Dividend, Yield, Return of Capital (`return-of-capital` basis reduction), Interest Income (`interest-income`), Add/Remove Shares, and Stock Splits.
3. **Brokerage Auto-Creation & Quotes:** Optional `<Name> (Brokerage)` account creation + Finnhub API quote updates and bulk Price CSV import.

---

### 3.7 Budgets (Implemented)

Native `<BUDGETS>` XML codec ([`packages/kmy/src/sections/budgets.ts`](../../packages/kmy/src/sections/budgets.ts)), `Budget` state/commands ([`packages/core/src/budgets.ts`](../../packages/core/src/budgets.ts)), top-level **Budgets** workspace ([`te-budgets-view.ts`](../../app/src/features/budgets/te-budgets-view.ts)), and **Budget vs. Actual** report ([`te-budget-vs-actual-report.ts`](../../app/src/features/reports/te-budget-vs-actual-report.ts)) are complete; see [`myptez-feature-parity.md` Section 3.1](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting).

---

### 3.8 File Formats, Encryption & Niche KMyMoney Entities

| Feature                                          | KMyMoney Behavior                                                        | Recommended TwinEntry Approach                                                                                                                                                                                                                                                                    |
| :----------------------------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **GPG-Encrypted `.kmy`**                         | Encrypts gzip XML with local `gpg` binary                                | **Optional / Later:** Detect OpenPGP ASCII-armored / binary headers on open and show a clear message; evaluate either passphrase-based WebCrypto AES-GCM `.kmy.enc` or an optional desktop/CLI decrypt helper under `tools/` rather than pulling a large OpenPGP library into the browser bundle. |
| **SQLite / MySQL / PostgreSQL Backends**         | Desktop QtSql database storage                                           | **Out of scope for browser:** Replace with `@twinentry/state`'s `StorageBackend` abstraction (File System Access API, Shared Cloud Drive, or optional command-log sync server) while keeping `.kmy` as the universal interchange format.                                                          |
| **Cost Centers (`<COSTCENTERS>`)**               | Optional project/department dimension on splits                          | **Keep passthrough-only:** TwinEntry's **Tags** cover 95% of cost-center tracking while `<COSTCENTERS>` round-trips losslessly in `passthroughBlocks`.                                                                                                                                            |
| **Woob Python Bank Scraper & QtSql Debug Tools** | Local Python 3 bank-scraper plugin; QtSql/SQL-generation developer tools | **Out of scope for browser:** Incompatible with a 100% client-side browser PWA without a local Python/SQL runtime.                                                                                                                                                                                |
| **Check Printing**                               | KMyMoney Check Printing plugin                                           | Covered in [`myptez-feature-parity.md` Section 3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing) via calibrated `@media print` CSS.                                                                                                                              |

---

## 4. Prioritized Implementation Roadmap

To keep sequencing aligned across personal KMyMoney replacement, shared bookkeeping ergonomics, cloud sync, and PTA/myPTEZ workflows without duplicate lists drifting out of sync, the prioritized milestone order lives in a single document:

- **[TwinEntry Prioritized Feature Roadmap (`docs/design/roadmap.md`)](./roadmap.md)**
