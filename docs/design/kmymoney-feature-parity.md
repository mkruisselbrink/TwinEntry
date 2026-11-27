# Design Doc: KMyMoney Feature Parity for TwinEntry

> [!NOTE]
> This design document maps **TwinEntry's** current parity with desktop **KMyMoney 5.x** and outlines concrete designs for the remaining gaps—excluding Budgets (covered in detail in [`myptez-feature-parity.md`](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting))—while preserving TwinEntry's core invariants: **100% client-side privacy**, **exact `BigInt` `Rational` math**, **lossless `.kmy` / `.xml` round-tripping**, and **`lit` as the sole runtime dependency**.

---

## 1. Current Parity Snapshot

| Capability | TwinEntry Today | Desktop KMyMoney 5.x | Parity Status |
| :--- | :--- | :--- | :--- |
| **Double-entry ledger, splits, tags, institutions, multi-currency** | Full `@twinentry/core` ledger, virtualized register, split editor, 60-step undo/redo, lossless `.kmy` 5.1/5.2 codec | Full double-entry register, multi-currency, tags, institutions | **At parity** |
| **Bank reconciliation & historical statements** | Setup modal (+ bank interest/fees), locked `R` splits, LIFO reconciliation undo, inline ledger dividers, printable multi-page Reconciliation Statement Reports | Reconciliation wizard, locked `R` splits, reconciliation history KVPs | **At parity / Ahead** (built-in historical reconciliation reports) |
| **Loans & mortgages** | Unified Loan Dialog (Accounts, Ledgers, Scheduled), `loan` & `asset-loan`, variable-rate `ir-YYYY-MM-DD` history + auto-recalc, escrow/fee splits, balloon `final-payment` solver, exact Amortization & Extra-Principal Payoff tab | Create & edit liability/asset loans, variable-rate history (`ir-YYYY-MM-DD`), escrow/fee splits, balloon solver, full amortization preview | **At parity** |
| **Scheduled transactions** | Full in-place Schedule Editor (multi-split, frequency multiplier, end date, `lastDayInMonth`, `fixed`, `autoEnter`), variable-amount & loan extra-principal Enter dialog, safe overdue `autoEnter` banner, List & Calendar views, optional Ledger upcoming preview | In-place full schedule editor, `autoEnter` on startup, variable/estimated amount entry prompt, calendar view, inline ledger preview | **At parity** |
| **Bank statement imports & online banking** | `.kmy`/`.xml` books + price CSV import; `<ONLINEJOBS>` preserved via passthrough | OFX / QFX / QIF / CSV transaction import with duplicate & transfer matching; AqBanking / KBanking online download | **Missing** |
| **Forecast & custom saved reports** | Built-in Net Worth, Cash Flow, Income/Expense, Category, Payee, Tag, Investment, and Reconciliation reports; `<REPORTS>` preserved via passthrough | Cash Flow Forecast (scheduled + historical), user-defined saved `<REPORTS>`, Tax Report, `File → Check Consistency` | **Partial** |
| **Payees, bulk ledger edits & templates** | Payee CRUD, default category, merge; `<MATCH>` & address preserved via passthrough | Regex/keyword payee matching, default split templates, address editor, multi-select bulk transaction edit, memorized templates | **Partial** |
| **Investments & securities** | Buy/sell/dividend/reinvest/interest-income/return-of-capital/yield/split/add/remove shares, FIFO & Average Cost lot basis & Capital Gains report (ST/LT, CSV export), Open Tax Lots view, Brokerage auto-creation, Finnhub + CSV quotes | Lot-level cost basis / capital gains reports, Return of Capital & Interest Income flows, multi-provider price scrapers, brokerage auto-creation | **At parity** (Finnhub + CSV quotes) |
| **Budgets** | First-class `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals, any 12-month start date), and **Reports → Budget vs. Actual** with CSV & print/PDF | Native `<BUDGETS>` editor & Budget-vs-Actual reports | **At parity** |
| **Encryption, SQL backends & niche entities** | Plain `.xml` and gzip `.kmy` via `StorageBackend`; `<COSTCENTERS>` preserved via passthrough | GPG-encrypted `.kmy`, SQLite/MySQL backends, `<COSTCENTERS>` UI, Check Printing | **Missing / Out of scope** |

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
- **Online Banking (`AqBanking` / `KBanking`) Scope Note:**
  - Direct OFX / HBCI / FinTS bank connections require native TLS sockets or paid aggregator APIs (Plaid/SimpleFIN) due to browser CORS and credential security rules. TwinEntry should preserve `<ONLINEJOBS>` losslessly and focus first on frictionless **OFX/QFX/CSV file import**, with an optional opt-in **SimpleFIN Bridge** adapter later if users want automated bank feeds without a TwinEntry-hosted server.

---

### 3.4 Cash Flow Forecast, Custom Saved Reports & Consistency Check

```mermaid
flowchart LR
  S["Active Schedules"] --> F["Forecast Engine (@twinentry/core)"]
  H["Historical Ledger Averages"] --> F
  F --> Chart["Cash Flow Forecast View & Chart"]
  F --> Alerts["Low-Balance / Overdraft Warnings"]
```

1. **Cash Flow Forecast (`Reports → Forecast`):**
   - Implement a pure `computeCashFlowForecast(state, options)` engine in `@twinentry/core` supporting KMyMoney's two forecast methods:
     - **Scheduled & Future Transactions:** Projects current account balances forward `30 / 60 / 90 / 180 / 365` days by expanding all active `ScheduledTransaction`s (including dynamic loan principal/interest splits) and future-dated ledger transactions.
     - **History-Based Moving Average:** Projects balances from prior-cycle category averages when a user doesn't maintain schedules for every bill.
   - Surface a multi-account balance projection table, SVG balance-trend chart (`@twinentry/charts`), and **minimum projected balance / negative-balance date** callouts.

2. **Custom Saved Reports (`<REPORTS>`):**
   - Promote KMyMoney's `<REPORTS>` XML section from `kmyMeta` passthrough into first-class `SavedReportConfig` records in `LedgerState.reports` (preserving unknown attributes/elements in `kmyMeta`).
   - Add a **Configure / Save Report** drawer to the Reports view allowing users to filter by account subset, category, payee, tag, date range preset, reconcile state, and column grouping, and save custom views back into `<REPORTS>` so they travel inside the `.kmy` file.

3. **Tax Report & `File → Check Consistency`:**
   - **Tax Report:** Filter transactions across categories flagged `tax="yes"` (KMyMoney's native `<ACCOUNT><KEYVALUEPAIRS><PAIR key="Tax" value="Yes"/>`) grouped by category and tax year, with CSV/print export.
   - **Consistency Check (`Settings / Tools → Check Consistency`):** Port KMyMoney's read-only + auto-repair audit checks:
     - Unbalanced transactions (`sum(split.value) !== 0`),
     - Splits referencing missing accounts, payees, or tags,
     - Missing currency/security prices on foreign-currency or investment splits,
     - Orphaned schedules pointing to deleted accounts,
     - Reconciled (`R`) splits dated after an account's latest `reconciliationHistory` entry.

---

### 3.5 Payee Matching Rules, Bulk Ledger Edits & Memorized Templates

1. **Payee Matching Rules (`<MATCH>`) & Full Payee Details:**
   - Promote KMyMoney's `<PAYEE>` `matchingenabled`, `usingmatchkey`, `matchignorecase`, `matchkey` (regex/substring patterns), and `<ADDRESS>` child element into first-class fields on `Payee` (already preserved on round-trip via `kmyMeta`).
   - Expose matching rules, default split templates, and contact address in the **Payees** inspector, and run the matcher during OFX/CSV import and new transaction entry.
2. **Multi-Select Bulk Ledger Editing:**
   - Add checkbox / `Shift+Click` / `Cmd+Click` multi-row selection to `<te-virtual-ledger>`.
   - When multiple transactions are selected, show a floating action bar: **Set Category**, **Set Payee**, **Add/Remove Tag**, **Set Reconcile State (`·` / `C`)**, or **Delete Selected**, dispatching a single undoable `batch` command (while respecting locked `R`/`F` split confirmations).
3. **Memorized Transaction Templates:**
   - Allow saving any multi-split transaction as a reusable template (e.g., paycheck with 6 tax/401k splits) or auto-filling from the most recent transaction for the selected payee (KMyMoney's "autofill with previous transaction" behavior).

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

| Feature | KMyMoney Behavior | Recommended TwinEntry Approach |
| :--- | :--- | :--- |
| **GPG-Encrypted `.kmy`** | Encrypts gzip XML with local `gpg` binary | **Optional / Phase 4:** Detect OpenPGP ASCII-armored / binary headers on open and show a clear message; evaluate either passphrase-based WebCrypto AES-GCM `.kmy.enc` or an optional desktop/CLI decrypt helper under `tools/` rather than pulling a large OpenPGP library into the browser bundle. |
| **SQLite / MySQL / PostgreSQL Backends** | Desktop QtSql database storage | **Out of scope for browser:** Replace with `@twinentry/state`'s `StorageBackend` abstraction (File System Access API, Shared Cloud Drive, or optional command-log sync server) while keeping `.kmy` as the universal interchange format. |
| **Cost Centers (`<COSTCENTERS>`)** | Optional project/department dimension on splits | **Keep passthrough-only for now:** TwinEntry's existing **Tags** cover 95% of cost-center tracking; promote `<COSTCENTERS>` to UI only if users request strict KMyMoney cost-center parity. |
| **Check Printing** | KMyMoney Check Printing plugin | Covered in [`myptez-feature-parity.md` Section 3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing) via calibrated `@media print` CSS. |

---

## 4. Recommended Phased Roadmap

Prioritized for personal daily-driver KMyMoney replacement first (**Loans**, **Schedules**, and **Investments**):

1. **Phase 1 — Loans & Schedules Completion (Completed):**
   - ✅ Unified Loan Dialog (Accounts, Loan Ledgers, Scheduled) with edit, variable rate (`ir-YYYY-MM-DD`) history + auto-recalculation, **Escrow / Additional Fees** splits, `asset-loan` lending, balloon `final-payment` solver, and full Amortization & Extra-Principal Payoff tab.
   - ✅ Full in-place **Schedule Editor**, safe non-mutating overdue `autoEnter` banner, variable-amount / loan extra-principal Enter confirmation dialog, Scheduled **Calendar view**, and optional **Upcoming** scheduled preview in Ledgers.
2. **Phase 2 — Investments & Securities Depth (Completed):**
   - ✅ Exact `Rational` FIFO & Average Cost **Capital Gains & Lot Basis Report** (Short-Term vs. Long-Term realized gains, CSV export, print/PDF) + **Open Tax Lots** panel in Investments.
   - ✅ Dedicated **Return of Capital** (`ReturnOfCapital`) & **Interest Income** (`IntIncome`) flows and **Brokerage auto-creation** (`<Name> (Brokerage)`).
3. **Phase 3 — Bank Imports, Payee Matching & Bulk Ledger Tools:**
   - Client-side **OFX / QFX / QIF / CSV** importer with `bankId` deduplication, uncleared-check matching, and transfer detection.
   - Native `<MATCH>` payee regex/keyword rules + **Multi-select Bulk Ledger Edit** + payee autofill from previous transaction.
4. **Phase 4 — Budgets, Cash Flow Forecast & Custom Reports (Bridge to Dual-Purpose Format):**
   - Native `<BUDGETS>` codec, editor, and Budget-vs-Actual report (shared with myPTEZ Phase 1).
   - **Cash Flow Forecast** (scheduled + historical average), editable/saved `<REPORTS>`, **Tax Report**, **Check Consistency** audit tool, and readiness to demote `.kmy` to Import/Export once personal cutover is complete.
