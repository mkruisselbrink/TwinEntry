# Design Doc: myPTEZ Feature Parity for TwinEntry

> [!NOTE]
> This design document maps **TwinEntry's** parity with **myPTEZ** (formerly PTAEZ)—a cloud accounting platform tailored to PTA, PTO, and school booster-club volunteer treasurers—while preserving TwinEntry's core guarantees: **100% client-side privacy by default**, **exact `BigInt` `Rational` math**, **lossless KMyMoney (`.kmy`) compatibility**, and **`lit` as the sole runtime dependency**. For prioritized execution order across both KMyMoney and PTA/myPTEZ tracks, see [`roadmap.md`](./roadmap.md).

---

## 1. Current Parity Snapshot

| Capability                                                    | TwinEntry Today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | myPTEZ                                                                                                                                    | Parity Status                                                                               |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| **Double-entry ledger & multi-split transactions**            | Full double-entry (`@twinentry/core`), exact `Rational` math, unified `<te-splits-editor>`, searchable domain pickers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Single-currency cash-basis ledger with split checks/deposits                                                                              | **Ahead**                                                                                   |
| **Bank reconciliation & historical reports**                  | Two-step setup modal (+ bank interest/fees), locked `R` status, LIFO history, inline statement dividers, multi-page printable **Account Reconciliation Report** (including historical uncleared checks)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `Tools > Bank Reconciliation` + printable Bank Reconciliation PDF with signature lines                                                    | **At parity** (minus optional signature block)                                              |
| **Fiscal year reporting**                                     | Configurable Fiscal Year start month + Calendar/FY stepper across the Reports Hub                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Fiscal-year-scoped books and reports                                                                                                      | **At parity**                                                                               |
| **Budgets & Budget-vs-Actual**                                | First-class `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals, any fiscal start month), and **Reports → Budget vs. Actual** with CSV & print/PDF                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Annual & monthly budgets (even or seasonal), copy from prior year, Budget-vs-Actual                                                       | **At parity**                                                                               |
| **PTA Budget Approval & Dated Fund Releases**                 | Not implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Manual notes / external meeting minutes (no native dated release tranches)                                                                | **Planned (Beyond myPTEZ)**                                                                 |
| **Nonprofit / PTA Board Reports**                             | Master-detail **Reports Hub** (2D Pivot Grids, Account Balances, Itemized Transactions, Budget vs. Actual, Reconciliation, M4 5-tab Cash Flow Forecast `<te-forecast-report-panel>`, Tax Transactions `<te-tax-transactions-report>`, Liquidity-Only Cash Flow `<te-cash-flow-report>`, Investment Holdings & IRR/XIRR `<te-investment-performance-report>`, saved `<REPORTS>`, and Global Find `Ctrl+Shift+F`)                                                                                                                                                                                                                                                                                                            | Treasurer's Report, Financial Secretary's Report, Fundraiser Net Profit                                                                   | **Partial** (hub & M4 report engines complete; PTA board layouts missing)                   |
| **Paired Fundraiser & Program/Event Groups (+ Pass-Through)** | Separate `Income:` and `Expense:` category trees + Tags + Liability accounts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Paired Income + Expense under one **Fundraiser** (Net Profit) or **Program / Event** (Net Cost) group, plus **Pass-Through / Non-Budget** | **Missing**                                                                                 |
| **Tax Worksheets (Form 990 / 990-EZ / CA 199)**               | Personal `Account.taxRelated` (`Tax=Yes` KVP) + Tax Transactions report (`tax-report.ts`) shipped in M4; nonprofit `te-tax-line` mapping & Form 990/990-EZ/CA 199 worksheets not yet implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | IRS 990 / 990-EZ & state tax category mapping + out-of-balance audit checks (paid add-on)                                                 | **Missing** (M9)                                                                            |
| **Check Voiding (audit trail)**                               | Reconcile-aware `void-transaction` / `unvoid-transaction` (`packages/core/src/voiding.ts`, `<te-void-transaction-dialog>`): in-place `$0.00` `VOID` audit row preserving check `#` (`te-void-orig-splits` KVP) for `·`/`C` checks, and linked reversing transaction (`te-void-of` KVP) on chosen void date for `R`/`F` checks                                                                                                                                                                                                                                                                                                                                                                                              | Void / Unvoid checks & receipts with audit-trail reversing entries                                                                        | **At parity**                                                                               |
| **Check Printing**                                            | Check number field only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Print checks onto check stock via PDF + print confirmation & requeue                                                                      | **Missing**                                                                                 |
| **Batch Deposit Slips & Bank CSV/OFX Import**                 | **`+ Deposit Slip`** (`<te-deposit-slip-dialog>`, `packages/core/src/deposit-slip.ts`) building balanced multi-split deposits with live totals; client-side **OFX / QFX & CSV bank statement import** (`Split.bankId` dedupe, ±4-day / check-# `· → C` matching, Payee `<MATCH>` categorization, opposite-sign transfer linking, saved per-account CSV profiles); full Import Review (`Imported` pill, **`Needs review (N)`** filter, Accept, 2-row manual Match & persistent Unmatch); **Account Register CSV Export**, price CSV import, report CSV export                                                                                                                                                               | Receipts-to-Deposit matching, Quick Deposits, CSV bank import                                                                             | **At parity**                                                                               |
| **myPTEZ Excel Export Import (Migration)**                    | Not implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Native Excel (`.xlsx`/`.xls`) & CSV report exports                                                                                        | **Missing (Required)**                                                                      |
| **Year-End Close / Fiscal Rollover**                          | Continuous multi-year ledger + immutable `frozen` (`F`) split enforcement in `@twinentry/core`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Guided Year-End Close carrying balances & uncleared checks                                                                                | **Partial**                                                                                 |
| **Multi-User Roles & Board Handoff**                          | Single-user local or Google Drive file (`GoogleDriveStorageBackend` + `DriveSyncController` + `etag` + `pendingCommands` conflict replay)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Hosted multi-user RBAC (Treasurer, Financial Secretary, President, Auditor)                                                               | **Tier 1 complete** (M11 adds optional RBAC server)                                         |
| **Durability & Off-Device Backups**                           | Startup `navigator.storage.persist()`, explicit topbar durability badge (`Local only` / `Saved to disk` / `Exported` / `Synced`), `stagebus/session` multi-tab / multi-file offline sessions (`DocumentSessionManager`, `<te-welcome-screen>` Start / Recent Ledgers picker, `twin-entry-db` `IndexedDB` v3 `'drafts'`/`'assets'`/`'drive-bindings'`, Web Locks & `BroadcastChannel` takeover, Chromium `FileSystemFileHandle` save-in-place, `beforeunload` guard, `createOpaqueEtagRevisionStrategy()`, `<sbus-session-conflict-dialog>` merge replay), plus M6 Google Drive sync (`GoogleDriveStorageBackend`, `DriveBindingStore`, `DriveSyncController`) and reconciliation milestone backups (`milestone-backup.ts`) | Vendor-hosted cloud database & backups                                                                                                    | **Tier 1 complete** (M6 Drive sync & milestone snapshots shipped; WebDAV/OneDrive deferred) |

---

## 2. Architectural Guardrails & `.kmy` Format Transition

> [!IMPORTANT]
> **Two-Stage Format Strategy (Coordinated with [`kmymoney-feature-parity.md`](./kmymoney-feature-parity.md) and [`roadmap.md`](./roadmap.md)):**
>
> - **Stage 1 (Phases A–C, sequenced `M3 → Stabilization 1 → M6 → M4 → M5 → Stabilization 2 [Phase A & B Shipped] → M7 [Next]`):** Keep strict lossless `.kmy` round-tripping as the primary file format while storing clean TwinEntry workflow metadata in `<KEYVALUEPAIRS>` (`te-void-orig-splits`, `te-void-of`, `te-import-review`, `te-matched-import`, `te-tx-templates`, `te-budget-governance-*`, etc.)—prioritizing the **best, fastest UX and feature set** rather than inheriting KMyMoney UI/format quirks. Core PTA features (Budgets, Board Reports, `ProgramGroup`, Form 990-EZ mapping, Audit-Safe Voiding, Check Printing, myPTEZ Excel Import, and M6 `GoogleDriveStorageBackend`) all fit cleanly into native `.kmy` elements and `<KEYVALUEPAIRS>` with zero format breakage.
> - **Stage 2 (Post-Cutover Dual-Purpose Format — Phase D):** Once TwinEntry replaces personal desktop KMyMoney usage, demote `.kmy` from primary storage to **Import / Export** and adopt a native TwinEntry storage format (snapshot + append-only `ResolvedLedgerCommand` log). This removes XML round-trip constraints for PTA-heavy collaboration features—specifically **multi-user RBAC**, **per-user immutable audit trails**, **receipt/invoice attachments**, **reimbursement approval workflows**, and **restricted fund accounting**.

Any parity features added to TwinEntry follow four invariants from [`AGENTS.md`](../../AGENTS.md):

1. **First-Class Domain Models, Zero Mode-Flag Hacks:** Model budgets, voided checks, deposit slips, program groups, and tax line mappings as clean sibling domain concepts in `@twinentry/core` rather than overloading unrelated fields.
2. **Lossless `.kmy` Compatibility:** Reuse native KMyMoney XML elements (`<BUDGETS>`, `reconcileflag="3"` frozen splits, `Split.bankId`, `<ACCOUNT><KEYVALUEPAIRS>`) alongside clean TwinEntry KVPs so books remain openable in desktop KMyMoney without data loss.
3. **Zero New Runtime Dependencies:** Keep `lit` and `stagebus` (Generic Web Foundation subpaths) as the sole third-party runtime dependencies; use browser-native `@media print` / `@page` CSS for PDFs and check printing instead of heavy PDF libraries.
4. **Opt-In Cloud / Multi-User Only:** Keep local-first, offline operation (`stagebus/session` + `twin-entry-db` `IndexedDB` v3) as the default. Any cloud sync or multi-user collaboration plugs cleanly into `DocumentSessionManager`, `StorageBackend`, and the `ResolvedLedgerCommand` log.

---

## 3. Feature Designs & Implementation Status

### 3.1 Budgets & Budget-vs-Actual Reporting

**Status: Implemented** across [`packages/core/src/budgets.ts`](../../packages/core/src/budgets.ts), [`packages/kmy/src/sections/budgets.ts`](../../packages/kmy/src/sections/budgets.ts), [`app/src/features/budgets/te-budgets-view.ts`](../../app/src/features/budgets/te-budgets-view.ts), and [`app/src/features/reports/te-budget-vs-actual-report.ts`](../../app/src/features/reports/te-budget-vs-actual-report.ts).

- **Data Model (`@twinentry/core` + `@twinentry/kmy`):**
  - Native `<BUDGETS>` XML codec mapped into `LedgerState.budgets: Readonly<Record<string, Budget>>`:
    ```ts
    export type BudgetLevel = 'monthly' | 'yearly' | 'month-by-month';

    export interface BudgetAccountAllocation {
      readonly accountId: string;
      readonly level: BudgetLevel;
      readonly includeSubaccounts: boolean;
      /** Exact monthly or annual allocations keyed by `YYYY-MM-01` (matches KMyMoney `<PERIOD start="..." amount="..."/>`). */
      readonly periods: Readonly<Record<IsoDate, Rational>>;
      readonly kmyMeta?: KmyPassthroughMeta;
    }

    export interface Budget {
      readonly id: string; // B000001
      readonly uuid: string;
      readonly name: string; // e.g. "FY 2026-27 Approved Budget"
      readonly startDate: IsoDate; // Any 12-month start date (e.g. 2026-07-01)
      readonly version?: number;
      readonly allocations: Readonly<Record<string, BudgetAccountAllocation>>;
      readonly kmyMeta?: KmyPassthroughMeta;
    }
    ```
  - Pure commands: `upsert-budget` and `delete-budget`, plus cloning an existing budget or seeding allocations from prior-year actuals in `<te-new-budget-dialog>`.
- **UI (`Budgets` workspace + `Reports → Budget vs. Actual`):**
  - Hierarchical income/expense tree editor supporting **Monthly**, **Yearly**, and **Month-by-Month** seasonal allocations with `Include Subaccounts` rollups.
  - **Budget vs. Actual Report** in the Reports Hub with exact `Rational` variance and `% Used`, over-budget badges, click-to-drilldown into Ledgers, CSV export, and `@media print` board-packet formatting.

#### Planned PTA Governance Extensions: Budget Approval Date & Dated Fund Releases

Under PTA parliamentary procedure (e.g., California State PTA / National PTA financial guidelines), **adopting a budget** approves the annual plan, while actual authority to write checks requires an association motion to **release funds**—often in dated tranches across fall and winter association meetings—and auditors check both that the budget was formally approved and that disbursements never exceeded cumulative released funds.

- **First-Class Sibling Domain Model (`@twinentry/core`):**
  - Keep `BudgetAccountAllocation.periods` strictly for planned budget amounts (`yearly` / `monthly` / `month-by-month`), and model governance approval + fund releases as explicit sibling fields on `Budget` rather than overloading monthly period buckets:
    ```ts
    export interface BudgetAmendmentRecord {
      readonly date: IsoDate; // Association meeting date approving the revision
      readonly memo?: string; // e.g. "Jan General Mtg — added Jogathon shade structure"
    }

    export interface BudgetFundRelease {
      readonly id: string; // REL0001
      readonly accountId: string; // Expense category ID (or ProgramGroup expense category)
      readonly releaseDate: IsoDate; // Effective association / board authorization date
      readonly amount: Rational; // Exact Rational tranche released on releaseDate (can be negative to rescind)
      readonly memo?: string; // e.g. "Sept Association Mtg motion"
    }

    export interface BudgetGovernance {
      readonly approvedDate?: IsoDate; // Initial association adoption date (undefined = Draft)
      readonly approvalMemo?: string; // e.g. "Adopted at May 2026 General Association Mtg"
      readonly amendments?: readonly BudgetAmendmentRecord[];
      readonly releases: readonly BudgetFundRelease[];
    }
    ```
  - **Opt-In Governance (`governance === undefined` vs. Governed `Draft`):** Personal household budgets keep `governance === undefined` (rendering zero `Draft` badges and triggering zero Ledger, schedule, or consistency warnings). Enabling PTA governance on a budget initializes `governance: { releases: [] }`, where `approvedDate === undefined` explicitly represents an unapproved **`Draft`** PTA budget until adopted.
  - **Entity Lifecycle & Cloning Cleanup:** `cloneBudgetForNewPeriod` (and §3.7 Hard Rollover) resets `governance` to `undefined` so prior-year approval dates, amendments, and releases are never carried into a new fiscal year. Deleting or reassigning an expense category (`delete-account` with `reassignToAccountId`) rewrites or prunes matching `BudgetFundRelease.accountId` entries, and `checkLedgerConsistency` flags any dangling `release.accountId` references.
- **Lossless Stage-1 `.kmy` Persistence (`@twinentry/kmy`):**
  - Upstream `KDE/kmymoney`'s `MyMoneyBudget` does **not** inherit `MyMoneyKeyValueContainer`, so desktop KMyMoney strips unknown attributes or child elements inside `<BUDGET>`. Instead, serialize `Budget.governance` into top-level `<KMYMONEY-FILE><KEYVALUEPAIRS>` (`PAIR key="te-budget-governance-B000001"` with exact `"num/denom"` `Rational` strings), which `MyMoneyFile` preserves untouched across desktop KMyMoney open/save round-trips. On parse, `@twinentry/kmy` strips `te-budget-governance-*` keys from `fileMeta.kmyMeta.kvp` (hydrating `Budget.governance` onto matching `state.budgets[id]` and dropping orphans if a `<BUDGET>` was deleted externally in desktop KMyMoney) and re-emits `te-budget-governance-<id>` strictly from `state.budgets` on serialize so `delete-budget` never leaves stale KVPs.
- **Exact `Rational` Authorization Rules & Warnings:**
  1. **Cumulative Released vs. Fiscal-Year Actuals (`computeBudgetReleasedAsOf`):**
     - **Date Windows:** Because PTAs routinely adopt next year's `2026-07-01` budget and pass summer startup releases at a May/June association meeting, cumulative released funds on `budget` as of `asOfDate` sum all matching `releases` with `releaseDate <= asOfDate` (including pre-`budget.startDate` releases; unbudgeted expense categories have `0/1` released), whereas actual expenses for that budget are strictly bounded to `[budget.startDate, min(asOfDate, budgetEnd)]` in `baseCurrencyId` (`convertCommodityAmount`).
     - **Subaccount Rollup & `ProgramGroup` Gross-Expenditure Rule:** Resolve subaccount ownership using the same `includeSubaccounts` owner rule as `computeBudgetVsActual`. On `ProgramGroup` rows, aggregate `Released`, `Remaining Released`, and `Over Released` strictly across `expenseCategoryIds` (gross expenditure authorization—`incomeCategoryIds` receipts never offset or increase released spending authority without an association amendment and release).
     - **Three Distinct Governed States:**
       - **Unapproved / Pre-Approval:** `governance !== undefined` and (`governance.approvedDate === undefined` or `asOfDate < governance.approvedDate`).
       - **Over Released (Warning):** Cumulative fiscal-year actual expenses through `asOfDate` exceed cumulative released funds as of `asOfDate` (even when still within the annual `Budget`!).
       - **Over Budget (Warning):** Cumulative fiscal-year actual expenses exceed the adopted annual/period `Budget`.
  2. **Budgets Workspace (`<te-budgets-view>`):**
     - Optional **Enable PTA Governance** toggle; when enabled, shows a header governance bar with **`Draft`** vs. **`Approved YYYY-MM-DD`** (1-click **`Record Approval / Amendment…`**) and a **`Release Funds…`** batch dialog to select a meeting date, check multiple expense lines (or an entire section), and release 100% of remaining budgeted amounts or custom tranche amounts in one undoable command, alongside **`Released`** and **`Unreleased`** columns.
  3. **Live Transaction & Check Entry Guardrail (`<te-transaction-entry-form>`, `<te-enter-schedule-dialog>`):**
     - Non-blocking warning callout when entering an expense split on `postDate` within `[budget.startDate, budgetEnd]` of a governed budget (`budget.governance !== undefined`) whose `approvedDate` is unset / after `postDate`, or where the split pushes cumulative category spending in `[budget.startDate, postDate]` past `releasedAsOf(postDate)` (displaying `Actual + Draft`, `Released as of YYYY-MM-DD`, and `Over Released by $X`).
  4. **Board Reports & Consistency Audit (`Budget vs. Actual`, `Treasurer's Report`, `checkLedgerConsistency`):**
     - Show budget `Approved: YYYY-MM-DD` (and latest `Amended: YYYY-MM-DD`) in governed report headers, **`Released`** / **`Remaining Released`** columns and **`Over Released`** badges in **Budget vs. Actual** and **Treasurer's Report**, and consistency audit checks flagging dangling `release.accountId` references or governed fiscal-year expense splits that exceeded released funds or preceded budget approval on their `postDate`.

---

### 3.2 Audit-Safe Check Voiding & Check Stock Printing

#### Audit-Safe Voiding (Implemented — M3.2, Shared Personal + PTA Ledger Feature)

PTAs and nonprofits cannot simply delete a spoiled or stopped check—auditors verify sequential check numbers (`#101`, `#102`, `#103`, ...), and personal checkbook users benefit from the same audit trail.

- **Two complementary paths auto-selected by reconcile state via `void-transaction` / `unvoid-transaction` commands ([`packages/core/src/voiding.ts`](../../packages/core/src/voiding.ts) + `<te-void-transaction-dialog>`):**
  1. **Uncleared (`·`) or Cleared (`C`) Void (zero-value audit record):** Zeroes all split `value`/`shares` to `0/1`, prepends `VOID — ` to memo, preserves check `number`, `postDate`, and `payeeId`, and stores `{ 'te-voided': 'yes', 'te-void-date': YYYY-MM-DD, 'te-void-orig-splits': ... }` (exact `Rational` split amounts) in `transaction.kmyMeta.kvp` so `unvoid-transaction` restores them cleanly. Desktop KMyMoney displays a `$0.00` voided check row cleanly in sequence.
  2. **Reconciled (`R`) or Frozen (`F`) Void (reversing entry — myPTEZ style):** Prompts for a void date, leaves the original transaction untouched (preserving prior reconciled statements), and creates a linked reversing transaction on the void date (`Void of Check #<num>`, `'te-void-of': '<origUuid>'` in KVP); `unvoid-transaction` removes the reversing entry if still uncleared.

#### Check Stock Printing

- **Queueing:** Add an optional **`Print check`** checkbox in `<te-transaction-entry-form>` (setting `kmyMeta.kvp['te-check-print-status'] = 'queued'`).
- **Print Check Dialog (`Checks → Print Queue`):**
  - Lists queued checks with editable starting check number (auto-incremented from the account's highest numeric `Split.number`).
  - Renders a dedicated `@media print` `@page { size: letter; margin: 0; }` sheet supporting standard **Voucher (1 check + 2 stubs)** and **3-per-page** check stock layouts, with per-printer X/Y millimeter calibration offsets saved in `localStorage`.
  - After `window.print()`, prompts **"Did the checks print cleanly?"** — **Yes** assigns the check numbers and marks `'printed'`; **No** keeps them `'queued'` for alignment retry (mirroring myPTEZ's exact workflow with zero external PDF dependencies).

---

### 3.3 Nonprofit / PTA Board Reports & Print Polish

All of these reuse `@twinentry/core`'s existing transaction, balance, budget, and reconciliation engines with zero schema breaking changes:

1. **Optional Organization Header & Signature Block (Print Settings):**
   - Store optional `organizationName` (e.g., `Maya Lin Elementary PTA`) and `showSignatureLines` toggle (`Prepared By / Date`, `Reviewed By / Date`) in book KVP (`te-org-name`) so printed Reconciliation Reports and Treasurer's Reports match formal board/audit expectations without cluttering personal-finance users.
2. **Treasurer's Report (`Reports → Nonprofit / PTA → Treasurer's Report`):**
   - Single print-ready board summary for any date window (e.g., last month + Fiscal YTD):
     - **Cash Summary Box:** Beginning Balance, Total Receipts, Total Disbursements, Ending Register Balance, and Cleared/Uncleared summary for each active bank account.
     - **Budget-vs-Actual Summary Table:** Income and Expense categories (and `ProgramGroup` rows) with Period Actual, YTD Actual, Annual Budget, and Variance.
3. **Financial Secretary's Report:**
   - Chronological itemized register of all **Receipts / Deposits**, **Payment Authorizations / Checks**, and **Transfers** for a selected meeting-to-meeting date range, with category subtotals.
4. **Paired Fundraiser & Program / Event Groups (`ProgramGroup`) + Pass-Through Funds:**
   - **Why a first-class grouping model is needed:** Standard double-entry splits Income and Expense into two separate trees (`Income:Jogathon` and `Expense:Jogathon`), whereas PTA boards and myPTEZ budget and report **events/programs as a single paired unit** showing Gross Income, Direct Expense, and Net together—while still distinguishing **Fundraisers** from **Programs/Events** for board reporting and IRS Form 990-EZ:
     - **`fundraiser`** (e.g., _Fall Jogathon_, _Book Fair_, _Auction_): Primary goal is raising net revenue. Grouped under **Fundraising** showing _Gross Receipts − Direct Costs = Net Profit_ (maps to **IRS Form 990-EZ Part I Lines 6a/6b/6c**, triggering **Schedule G** if gross receipts exceed \$15,000).
     - **`program`** (e.g., _Science Camp_, _Yearbook_, _Family Movie Night_, _Field Trips_): Primary goal is delivering the PTA's mission even when ticket/registration fees offset part of the cost. Grouped under **Programs & Services** showing _Program Fees − Program Costs = Net Cost / Subsidy_ (maps to **990-EZ Part I Line 2** for revenue and **Lines 10–17 / Part III** for program expenses).
   - **Data Model & Lossless `.kmy` Persistence:**
     ```ts
     export type ProgramGroupKind = 'fundraiser' | 'program';

     export interface ProgramGroup {
       readonly id: string;
       readonly name: string;
       readonly kind: ProgramGroupKind;
       readonly incomeCategoryIds: readonly string[];
       readonly expenseCategoryIds: readonly string[];
       readonly tagId?: string; // Optional link to an existing Tag for ad-hoc cross-category tagging
     }
     ```
     - Stored in book/account `<KEYVALUEPAIRS>` (e.g., `te-program-group=<id>` + `te-program-kind=fundraiser|program` on linked categories, or a compact JSON KVP on `<FILEINFO>`) so desktop KMyMoney continues to see valid standard `Income:` and `Expense:` categories with zero data loss on round-trip.
     - Surfaces paired rows in **Budgets**, **Reports → Budget vs. Actual**, **Treasurer's Report**, and **Fundraiser / Program Net Profit Report** (Gross Actual/Budget, Expense Actual/Budget, Net Actual/Budget, and Variance).
5. **Pass-Through / Non-Budget Funds (e.g., State/National PTA Dues):**
   - Modeled cleanly using TwinEntry's existing **Liability** accounts (`Liability:PTA Membership Dues Payable`, flagged with `te-pass-through=1` in KVP). Collected dues credit the liability (never inflating gross unit income or pushing small PTAs over the \$50,000 Form 990-N threshold); checks remitting dues to council/state debit the liability.
   - Displayed in a dedicated **Non-Budget / Pass-Through** section at the bottom of the Treasurer's Report (Receipts In, Remittances Out, Ending Balance Owed) and checked by the Tax Worksheet audit panel (warning if non-zero at fiscal year-end).

---

### 3.4 Tax Worksheets (IRS Form 990 / 990-EZ & State Forms)

- **Category & Account Tax Categorization:**
  - Add an optional `taxLineCode?: string` field on `Account` (covering both **Income/Expense categories** for Part I and **Asset/Liability accounts** for Part II Balance Sheet, serialized into `<ACCOUNT><KEYVALUEPAIRS>` as `te-tax-line`, preserving lossless `.kmy` round-tripping).
  - Categories belonging to a `ProgramGroup` inherit sensible defaults based on `ProgramGroup.kind` (`fundraiser` → 990-EZ Lines `6a`/`6b`; `program` → Line `2` / Lines `10–17`), with per-category override support.
  - Provide a **Tax Mapping** panel listing built-in presets for **IRS Form 990-EZ** (Part I Revenue lines 1–9, Expense lines 10–17, Part II Balance Sheet lines 22–27), **IRS Form 990**, and optional state schedules (e.g., **CA Form 199**).
- **Audit Integrity Checks (myPTEZ parity):**
  - Automatically warn if any Income/Expense category with non-zero fiscal-year activity is **unmapped** (`Uncategorized Totals`), if gross fundraising receipts exceed \$15,000 (Schedule G reminder), or if a pass-through Liability account has a non-zero year-end balance.
  - Export worksheet totals as printable PDF or CSV for filing software.

---

### 3.5 Batch Deposit Slips & Bank CSV / OFX Import

- **Batch Deposit Builder ("Deposit Slip" — Implemented in M3.2):**
  - Implemented across [`packages/core/src/deposit-slip.ts`](../../packages/core/src/deposit-slip.ts) and [`te-deposit-slip-dialog.ts`](../../app/src/features/ledger/te-deposit-slip-dialog.ts): a dedicated **`+ Deposit Slip`** first-class sibling dialog (`<te-deposit-slip-dialog>`) to **`+ New`** lets the user enter a list of checks/cash items (Payer, Check #, Category, Memo, Amount) with a live total and 1-click commit into a single balanced multi-split transaction (one positive split on the Bank Account matching the single line on the bank statement, offset by itemized counter-splits), reusing `@twinentry/ui` pickers (`<te-payee-picker>`, `<te-account-picker>`).
- **Bank Statement Import (OFX / QFX / CSV — Implemented):**
  - Implemented across [`packages/core/src/statement-import/`](../../packages/core/src/statement-import/matcher.ts) and [`te-statement-import-dialog.ts`](../../app/src/features/statement-import/te-statement-import-dialog.ts) (shared with [`kmymoney-feature-parity.md` Section 3.3](./kmymoney-feature-parity.md#33-bank-statement-imports--exports)): zero-dependency client-side OFX/QFX (SGML v1 & XML v2) and configurable CSV parsers (with saved per-account column profiles) deduplicating via `Split.bankId` (OFX `FITID` or deterministic CSV hash), auto-categorizing via Payee `<MATCH>` rules, linking opposite-sign cross-account transfers, and matching existing uncleared checks/deposits by check number/amount/date to promote them to **Cleared (`C`)**.

---

### 3.6 myPTEZ Excel Export Importer (Required Migration Path)

Just as lossless `.kmy` round-tripping is vital for KMyMoney users, **importing directly from myPTEZ's Excel exports** is required so a PTA or booster club can migrate historical books (or run TwinEntry in parallel for a fiscal year) without manual re-entry.

- **Supported Container Formats (Zero New Browser Dependencies):**
  1. **OOXML `.xlsx` (ZIP + XML):** Parse client-side using a lightweight zero-dependency ZIP central-directory reader backed by the browser's built-in `DecompressionStream('deflate-raw')` (mirroring `@twinentry/kmy`'s gzip approach) plus XML parsing of `xl/workbook.xml`, `xl/sharedStrings.xml`, and `xl/worksheets/sheet*.xml`.
  2. **HTML-Table `.xls` & `.csv`:** Detect HTML `<table>` markup saved with a `.xls` extension vs. `PK\x03\x04` ZIP vs. plain `.csv` by magic bytes and parse in the same pipeline.
  3. **Legacy Binary BIFF8 `.xls` (OLE2 `D0 CF 11 E0`):** Display a clear prompt to re-save as `.xlsx` or `.csv` in Excel/Numbers/LibreOffice (or convert via an optional Node CLI script under `tools/`), keeping the browser bundle strictly `lit`-only.
- **Semantic Mapping into `@twinentry/core` (`LedgerCommandInput`):**
  - **Sheet & Report Auto-Detection:** Identify sheet schemas (Transaction Detail / Register, Budget-to-Actual, Category List, Bank Reconciliation) from normalized column headers, with manual column-override dropdowns.
  - **Exact Accounting Parsing:** Convert `MM/DD/YYYY` dates to civil `IsoDate`, convert currency strings including accounting parentheses `(7,374.23)` directly to exact `BigInt` `Rational`, and map `CHECK`, `DEPOSIT`, `NSF CHECK`, `ADJUSTMENT`, and `VOID` rows cleanly (routing `VOID` rows onto the `void-transaction` representation from Section 3.2).
  - **Multi-Split Reconstruction & Entity Creation:** Reassemble split checks and batch deposits into balanced multi-split `Transaction` records; auto-create or match Bank Accounts, hierarchical Categories, Payees, Tags, Cleared/Reconciled flags, and Budget allocations.
- **Dry-Run Preview & Penny-Exact Verification:**
  - Before writing to the ledger, show a **Migration Preview** dialog summarizing counts (`Accounts`, `Categories`, `Payees`, `Transactions`, `Skipped/Duplicates`, `Warnings`) and computed **Ending Balance per Bank Account** so the treasurer can confirm it matches myPTEZ to the cent before committing as a single undoable `batch` command.

---

### 3.7 Year-End Close & Fiscal Rollover

TwinEntry's continuous multi-year ledger is ideal for multi-year trend reporting, so year-end close offers two non-destructive options:

1. **Soft Close / Audit Lock (Recommended Default):**
   - A `close-fiscal-year` command promotes all `reconciled` (`R`) splits on or before `closeDate` to KMyMoney's native **`frozen` (`F`, `reconcileflag="3"`)** state and records `te-lock-date` in `fileMeta.kmyMeta.kvp`.
   - Frozen splits are already strictly immutable in TwinEntry's reducer (`Cannot alter reconcile state of a frozen split`), preventing accidental edits to audited prior years while keeping full multi-year history searchable.
2. **Hard Rollover (New Fiscal-Year Book):**
   - Generates a fresh `.kmy` file for the new fiscal year containing:
     - Chart of accounts, payees, tags, institutions, and cloned budget structure,
     - Opening Balance transactions equal to each account's prior-year reconciled ending balance, and
     - Carried-forward **uncleared** checks and deposits from the closing year so the first month's bank reconciliation ties out seamlessly.

---

### 3.8 Multi-User Governance & Board Handoff

TwinEntry's `@twinentry/state` layer (`StorageBackend` + `ResolvedLedgerCommand`) already separates domain mutations from storage transport. Multi-user support scales in three progressive tiers:

```mermaid
flowchart LR
  T1["Tier 1: Shared Cloud File (Drive / WebDAV)"]
  T2["Tier 2: Read-Only Audit Bundle"]
  T3["Tier 3: Optional Self-Hosted Sync Server (RBAC)"]

  T1 --> T2 --> T3
```

| **Tier**                                       | **How It Works**                                                                                                                                                                                                                                  | **Governance & Roles**                                                                                                                                                 | **Server Required?** |
| :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------- |
| **Tier 1: Cloud File Sync (M6 — Shipped)**     | `GoogleDriveStorageBackend` (`drive.file` scope + Google Picker), `DriveBindingStore` (IDB v3 `'drive-bindings'`), and `DriveSyncController` plugged into `DocumentSessionManager` + `createOpaqueEtagRevisionStrategy()` + conflict-merge replay | File-level sharing (Treasurer = write, President/Auditor = read-only viewer via personal Drive or PTA Shared Drive permissions); WebDAV/OneDrive deferred from Phase B | No custom server     |
| **Tier 2: Signed Read-Only Snapshot**          | Export a read-only `.kmy` snapshot or printable monthly Board Packet (Treasurer's Report + Reconciliation Report + Register PDF)                                                                                                                  | Zero write risk; easy annual archive for auditors                                                                                                                      | None                 |
| **Tier 3: Self-Hosted Sync Server (Optional)** | Small server persisting `ResolvedLedgerCommand` append-only log per book with authenticated user identity (`actorId`, `timestamp`)                                                                                                                | Full RBAC (`treasurer`, `financial-secretary`, `auditor-readonly`, `president-readonly`), immutable audit log, and clean annual board handoff without passing files    | Optional self-hosted |

---

### 3.9 Durability, Backup & Data-Loss Prevention

For both multi-device personal users and PTA boards, browser `IndexedDB` must be treated strictly as an offline working cache, never as the sole copy.

- **Already Implemented in [`file-persistence-controller.ts`](../../app/src/shell/file-persistence-controller.ts), [`drive-sync-controller.ts`](../../app/src/shell/drive-sync-controller.ts), [`milestone-backup.ts`](../../app/src/shell/milestone-backup.ts), [`<te-welcome-screen>`](../../app/src/shell/te-welcome-screen.ts) & `@twinentry/state` (`stagebus/session`):**
  - Startup `requestPersistentBrowserStorage` (`navigator.storage.persist()`), explicit `<te-topbar>` durability badge (`computeBookDurabilityStatus`: `Local only`, `Saved to disk`, `Exported`, `Synced`, `Demo`, `Unsaved`, `Unexported`), `DocumentSessionManager` coordinating multi-tab / multi-file `?doc=<uuid>` sessions over `twin-entry-db` (`IndexedDB` v3 `'drafts'`, `'assets'`, and `'drive-bindings'`, with automatic migrations), `<te-welcome-screen>` Start / Recent Ledgers picker, non-blocking Web Locks & `BroadcastChannel` presence/takeover, 400 ms debounced IDB autosave of queued `pendingCommands`, Chromium `FileSystemFileHandle` save-in-place, `beforeunload` unsaved-changes guard, `createOpaqueEtagRevisionStrategy()`, and `<sbus-session-conflict-dialog entity-label="ledger">` deterministic conflict-merge replay (`replayPendingOntoRemote`).
  - **Google Drive Sync (`GoogleDriveStorageBackend` — Shipped in M6):** `noDomGlobals`-clean backend in [`packages/state/src/google-drive-backend.ts`](../../packages/state/src/google-drive-backend.ts) (injectable `fetch`) using least-privilege `drive.file` OAuth scope ([`app/src/state/google-drive-auth.ts`](../../app/src/state/google-drive-auth.ts)) + Google Picker ([`app/src/shell/google-drive-picker.ts`](../../app/src/shell/google-drive-picker.ts)) for personal Drive and PTA Shared Drives (`supportsAllDrives=true`, Client ID via `VITE_GOOGLE_CLIENT_ID`). `DriveBindingStore` ([`packages/state/src/drive-bindings.ts`](../../packages/state/src/drive-bindings.ts)) persists Drive bindings in IDB v3 `'drive-bindings'`, and `DriveSyncController` ([`app/src/shell/drive-sync-controller.ts`](../../app/src/shell/drive-sync-controller.ts)) integrates `DocumentSessionManager`, `createOpaqueEtagRevisionStrategy()` (`headRevisionId` / `md5Checksum` / `modifiedTime`), `<te-welcome-screen>`, `<te-topbar>`, and `<sbus-session-conflict-dialog>` with explicit `Cmd/Ctrl+S` save and passive metadata-only revision checks on window focus/reopen (verified by [`packages/state/src/google-drive-backend.test.ts`](../../packages/state/src/google-drive-backend.test.ts) and [`app/tests/e2e/m6-google-drive-sync.spec.ts`](../../app/tests/e2e/m6-google-drive-sync.spec.ts)).
  - **Automatic Immutable Milestone Snapshots ([`milestone-backup.ts`](../../app/src/shell/milestone-backup.ts) — Shipped in M6):** Whenever `finish-reconciliation` completes, `finishReconciliationBackup` automatically writes an immutable timestamped archive (`backups/YYYY-MM-DD-reconciled.kmy`) alongside the Drive file via `GoogleDriveStorageBackend.saveMilestoneSnapshot`, and offers a non-blocking 1-click **Download Milestone Backup** prompt in `<te-topbar>` for local/manual-file users.
- **Deferred / Future Durability Upgrades:**
  - **WebDAV & OneDrive:** Deferred from M6/Phase B until demand warrants.
  - **Fiscal Year Close Integration (M9):** M9's `close-fiscal-year` will reuse `GoogleDriveStorageBackend.saveMilestoneSnapshot` / `milestone-backup.ts` to archive year-end close snapshots alongside reconciliation snapshots.
  - **Optional Multi-User RBAC Sync Server (M11):** Tier-3 server-backed command-log sync and immutable per-user audit trails remain planned in Phase D.

---

## 4. Prioritized Implementation Roadmap

To keep sequencing aligned across personal KMyMoney replacement, shared bookkeeping ergonomics, multi-device cloud sync, and PTA/myPTEZ workflows without duplicate lists drifting out of sync, the finalized execution sequence (`M3 → Stabilization Checkpoint 1 → M6 → M4 → M5 → Stabilization Checkpoint 2 [Phase A & B 100% Shipped] → M7 [Next]`) and full milestone breakdown live in a single document:

- **[TwinEntry Prioritized Feature Roadmap (`docs/design/roadmap.md`)](./roadmap.md)**
