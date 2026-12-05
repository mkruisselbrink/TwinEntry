# TwinEntry Prioritized Feature Roadmap

> [!NOTE]
> This document is the **single source of truth** for TwinEntry's feature prioritization across desktop **KMyMoney 5.x** parity ([`kmymoney-feature-parity.md`](./kmymoney-feature-parity.md)), **myPTEZ / PTA nonprofit** parity ([`myptez-feature-parity.md`](./myptez-feature-parity.md)), and multi-device storage durability. Detailed domain schemas and KMyMoney XML/KVP contracts live in the respective parity design docs.

---

## 1. Completed Baseline (Shipped in `main`)

TwinEntry already implements a complete local-first personal finance core with zero runtime dependencies beyond `lit`:

- **Core Double-Entry & Lossless `.kmy` Codec:** Exact `BigInt` `Rational` arithmetic (`@twinentry/core`), 60-step undo/redo (`@twinentry/state`), virtualized 50k+ row ledger register, unified `<te-splits-editor>` and searchable domain pickers (`@twinentry/ui`), and surgical lossless KMyMoney 5.1/5.2 `.kmy` / `.xml` round-tripping (`@twinentry/kmy`).
- **Bank Reconciliation & Statements:** Statement setup (with optional adjustment **Payee** + interest/fees, positive **Balance Owed** entry & display on credit cards and loans), default `Hide reconciled` with viewport scroll-anchor preservation, live `⧗ Reconciling through YYYY-MM-DD` register cutoff bar + Cleared (`C`) row tinting, `C`/`R`/`F` split states, LIFO reconciliation undo, inline register dividers, and printable multi-page Reconciliation Statement Reports.
- **Loans & Mortgages:** Liability (`loan`) and lending (`asset-loan`) accounts, variable-rate `ir-YYYY-MM-DD` history with payment auto-recalculation, escrow/fee splits, balloon `final-payment` solver, and interactive Amortization & Extra-Principal Payoff schedules.
- **Scheduled Transactions:** Full in-place Schedule Editor, safe overdue `autoEnter` banner, variable-amount & extra-principal Enter prompt, monthly Calendar view, and inline/upcoming Ledger previews.
- **Investments & Multi-Currency:** Buy/sell/dividend/reinvest/ROC/interest-income/yield/split/share-adjust flows, FIFO & Average Cost tax-lot engine, Open Tax Lots panel, Short-Term/Long-Term Capital Gains report, Brokerage auto-creation, Finnhub API quotes, and Price CSV import.
- **Budgets:** Native `<BUDGETS>` XML codec, top-level **Budgets** workspace (Monthly, Yearly, Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals), and **Budget vs. Actual** reporting.
- **Master-Detail Reports Hub & Global Search:** Categorized `<te-reports-catalog>` (`★ Favorites` + 5 groups, 11 built-in reports incl. hierarchical **2D Pivot Grids** for Income & Expenses / Net Worth, **Account Balances** grouped by Account Type or Institution, and **Itemized Transactions**), lossless `<REPORTS>` XML codec + **Report Configure** modal (multi-series Line/Bar/Stacked-Bar/Pie/Ring charts, `chartbydefault`, `columnsaredays`, dynamic `dateLock`, row/column totals), shared 8-dimension `TransactionFilterSpec`, and **Global Find Transactions (`Ctrl+Shift+F`)**.
- **Book Consistency Audit & Local Durability Signals (M1):** Pure `checkLedgerConsistency` + `buildConsistencyRepairCommand` engine (`@twinentry/core`), **`Check Book Consistency`** modal (`<te-consistency-check-dialog>`), startup `navigator.storage.persist()`, and explicit `<te-topbar>` book durability status badges (`Saved to disk`, `Exported`, `Synced`, `Local only`, `Demo`, `Unsaved`, `Unexported`).
- **Payee `<MATCH>` Rules & Core Bank Import/Export (M2):** Lossless KMyMoney `<PAYEE>` `usingmatchkey` / `matchignorecase` / `matchkey` codec (`@twinentry/kmy`), `matchPayeeForImportedText` engine + `<te-payee-matching-editor>` (`<te-payees-view>`), zero-dependency client-side **OFX / QFX** (SGML v1 & XML v2) and configurable **CSV** statement importers (`<te-statement-import-dialog>`, saved per-account CSV profiles, `Split.bankId` deduplication, ±4-day / check-number `· → C` matching, opposite-sign transfer linking), and **Account Register CSV Export**.

---

## 2. Sequencing Principles

1. **Two-Stage Storage Format Strategy:**
   - **Stage 1 (Phases A–C):** Keep strict lossless `.kmy` + `<KEYVALUEPAIRS>` compatibility as the primary file format through 100% personal KMyMoney replacement, multi-device Cloud File Sync, and PTA bookkeeping/reporting.
   - **Stage 2 (Phase D):** Only after personal `.kmy` cutover is battle-tested, demote `@twinentry/kmy` to lossless **Import / Export** and adopt a native snapshot + append-only `ResolvedLedgerCommand` format for multi-user RBAC, actor-attributed audit logs, and receipt attachments.
2. **Prerequisite-Driven Ordering:** Build foundational checks and entity rules directly ahead of the workflows that consume them (`Check Consistency` before bulk imports; Payee `<MATCH>` rules with OFX/CSV imports; `void-transaction` before the myPTEZ `.xlsx` migration importer; `ProgramGroup` before PTA board and 990-EZ reports).
3. **Interleaved Shared Ergonomics:** Group shared checkbook and treasurer workflows (**Audit-Safe Check Voiding** and **Batch Deposit Slips**) directly with **Ledger Power Tools** so `<te-ledger-pane>` and `<te-transaction-entry-form>` are upgraded cohesively in a single pass.
4. **Early Multi-Device Cloud Sync:** Deliver `GoogleDriveStorageBackend` / `WebDavStorageBackend` right after personal KMyMoney parity so personal users gain cross-device sync (including Safari/Firefox/tablets without `FileSystemFileHandle`) and PTA treasurers inherit proven Shared Drive durability before touching live org books.
5. **Periodic Stabilization Checkpoints:** Per [`AGENTS.md`](../../AGENTS.md), run a dedicated stabilization, round-trip verification, and cleanup pass at the end of each phase (every 3 milestones).

---

## 3. Milestone Dependency Overview

```mermaid
flowchart TD
  subgraph PhaseA["Phase A: Shared Cutover & Ledger Bookkeeping"]
    M1["M1: Consistency Check & Persistence Guard (Done)"]
    M2["M2: Payee Match Rules + OFX/QFX & CSV Import/Export (Done)"]
    M3["M3: Bulk Ledger Tools + Audit-Safe Voiding + Deposit Slips"]
    M1 --> M2 --> M3
  end

  subgraph PhaseB["Phase B: 100% KMyMoney Parity & Cloud File Sync"]
    M4["M4: 5-Tab Cash Flow Forecast + Tax/IRR/Info Reports"]
    M5["M5: Home Widgets + Settings + QIF/GnuCash/Templates"]
    M6["M6: Cloud Drive StorageBackend (Drive/WebDAV) + Snapshots"]
    M4 --> M5 --> M6
  end

  subgraph PhaseC["Phase C: PTA / myPTEZ Migration, Reports & Checks (.kmy)"]
    M7["M7: myPTEZ .xlsx/.csv Importer + Org Print Signatures"]
    M8["M8: ProgramGroup + Budget Approvals/Releases + Board Reports"]
    M9["M9: Form 990-EZ Tax Worksheet + Check Printing + Fiscal Close"]
    M7 --> M8 --> M9
  end

  subgraph PhaseD["Phase D: Stage-2 Native Format & Multi-User RBAC"]
    M10["M10: Native Command-Log Format + Receipt Attachments"]
    M11["M11: Optional Multi-User RBAC Sync Server"]
    M10 --> M11
  end

  M3 --> M4
  M3 --> M7
  M6 --> M7
  M6 --> M9
  M9 --> M10
```

---

## 4. Prioritized Milestones

### Phase A — Shared Daily-Driver Cutover & Ledger Bookkeeping

Everything in Phase A directly serves **both** personal KMyMoney daily-driver cutover and PTA bookkeeping.

#### M1. Book Consistency Audit & Local Durability Signals (Completed)

- **Shipped:**
  - Pure `checkLedgerConsistency(state, options)` + non-clobbering `buildConsistencyRepairCommand(state, options)` in `@twinentry/core` and **`Check Book Consistency`** (`<te-consistency-check-dialog>`, accessible from topbar `Check` and `Jump ⌘K`) detecting unbalanced transactions, dangling account/payee/tag/budget/report references, missing implied FX/security prices, orphaned/closed-account schedules (honoring KMyMoney `autoCalc` loan sentinels), and post-statement `R` splits, with 1-click navigation and undoable batch auto-repair.
  - `requestPersistentBrowserStorage` (`navigator.storage.persist()`) + `computeBookDurabilityStatus` in `@twinentry/state`, wired into `FilePersistenceController` and `<te-topbar>` (`Saved to disk`, `Exported`, `Synced`, `Local only`, `Demo`, `Unsaved`, `Unexported`).
- **Refs:** [KMyMoney §3.4](./kmymoney-feature-parity.md#34-scalable-reports-hub-saved-reports-shared-filter-engine-forecast--consistency-check), [myPTEZ §3.9](./myptez-feature-parity.md#39-durability-backup--data-loss-prevention).

#### M2. Payee `<MATCH>` Rules & Core Bank Import/Export (OFX/QFX + CSV) (Completed)

- **Shipped:**
  - Extended `Payee` (`matchType`, `usingMatchKey`, `matchIgnoreCase`, `matchKeys`) and `@twinentry/kmy` (`packages/kmy/src/sections/entities.ts`) for lossless KMyMoney 5.x `<PAYEE>` `matchingenabled` / `usingmatchkey` / `matchignorecase` / `matchkey` round-tripping, pure `matchPayeeForImportedText` evaluation (`packages/core/src/payee-matching.ts`), and `<te-payee-matching-editor>` with live bank-description testing in `<te-payees-view>`.
  - Zero-dependency client-side **OFX / QFX** (SGML v1 & XML v2) and configurable **CSV** importers (`packages/core/src/statement-import/`) + `<te-statement-import-dialog>` (with privacy-safe per-account CSV profiles in `localStorage`), implementing `Split.bankId` deduplication, ±4-day / check-number uncleared split matching (`·` → `C`), Payee `<MATCH>` + `defaultAccountId` categorization, opposite-sign transfer linking, and single-step atomic `batch` Undo/Redo.
  - Client-side **Account Register CSV Export** (`exportAccountRegisterCsv` in `packages/core/src/register-csv.ts` + `Export CSV` toolbar action in `<te-ledger-pane>`) over any filtered register view.
- **Refs:** [KMyMoney §3.3](./kmymoney-feature-parity.md#33-bank-statement-imports--exports), [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-remaining), [myPTEZ §3.5](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import).

#### M3. Unified Ledger Power Tools, Audit-Safe Voiding & Batch Deposit Slips

- **Scope:**
  - **Multi-Select Bulk Ledger Editing** in `<te-virtual-ledger>` (`Shift+Click` / `Cmd+Click` / checkboxes + floating batch bar for Set Category, Set Payee, Add/Remove Tag, Set `·`/`C`, Delete Selected as a single undoable `batch` command).
  - **Manual Import Match / Unmatch / Accept** for merging imported rows with hand-entered transactions outside the auto-match window.
  - **Audit-Safe Check Voiding** (`void-transaction` / `unvoid-transaction`: `$0.00` in-place audit row preserving check `#` for uncleared splits; linked reversing entry on void date for reconciled `R`/`F` splits) and **Batch Deposit Slip** multi-check deposit builder.
  - **Single-Row Ergonomics & Guardrails:** Duplicate Transaction (`Ctrl+D`), Move Transaction to Another Account, Create Schedule from Transaction, configurable multi-key register sort, Memorized Transaction Templates, **Account Balance Limits** (`minBalance` / `maxCredit` KVPs), and **Tag `closed` toggle** in `<te-tags-view>`.
- **Refs:** [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-remaining), [myPTEZ §3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing), [myPTEZ §3.5](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import).
- **Why interleaved here:** Upgrading `<te-ledger-pane>` and `<te-transaction-entry-form>` in one cohesive pass serves both household checkbook users and PTA treasurers, immediately complements M2's bank imports, and establishes the canonical `void-transaction` model before migration importers need it.

> **Stabilization Checkpoint 1 (End of Phase A):** Full `.kmy` round-trip verification with KMyMoney 5.1/5.2 fixtures, large-register E2E performance check on multi-select & imports, and UI/component cleanup before Phase B.

---

### Phase B — 100% Personal KMyMoney Parity & Multi-Device Cloud Sync

Completes every remaining personal desktop KMyMoney workflow and adds zero-server cloud file sync across devices.

#### M4. 5-Tab Cash Flow Forecast & Remaining KMyMoney Reports

- **Scope:**
  - Pure `computeCashFlowForecast(state, options)` engine in `@twinentry/core` supporting **Scheduled & Future Transactions** (including dynamic loan amortization splits) and **History-Based Moving Average** across KMyMoney's 5 tabs (_Summary_ with M3's Account Balance Limit alerts, _Details_, _Advanced_, _Budget Forecast_, and _Chart_).
  - **Forecast & Scheduled Pivot `<REPORT>` Projection:** Parse and honor KMyMoney's `includesforecast`, `includeschedules`, `includesactuals`, and `includesmovingaverage` attributes in `@twinentry/kmy` + `computePivotReport` so saved Forecast-group pivot reports (e.g., `Net Worth Forecast Graph (1 year)` with `datelock="next12months"`, `columnsaredays="1"`, `includesforecast="1"`) project upcoming scheduled transactions into future report columns and charts.
  - Remaining KMyMoney catalog reports: **Tax Transactions Report** (`Tax=Yes` category KVP + `<te-category-dialog>` flag), **Cash Flow Transactions (Liquidity-Only)**, **Investment Holdings by Account/Type & Annualized IRR**, and **Information Reports** (Accounts, Loans, Schedules).
- **Refs:** [KMyMoney §3.4](./kmymoney-feature-parity.md#34-scalable-reports-hub-saved-reports-shared-filter-engine-forecast--consistency-check).
- **Why now:** Builds cleanly on the shipped Reports Hub, `<REPORTS>` codec, `@twinentry/charts`, and M3's Account Balance Limits.

#### M5. Customizable Home Dashboard Widgets, Preferences & Secondary Interchange Formats

- **Scope:**
  - Toggleable/reorderable `<te-home-view>` widgets: **★ Favorite Reports**, **Current-Month Budget & Overruns**, **Current-Month Cash Flow Summary**, and **Account / Net Worth Forecast Summary**.
  - **Settings / Preferences Dialog:** Default register sort, hide-reconciled preference, schedule preview days, holiday weekend-shift calendar, custom online quote endpoints, Link Matching memo URL templates, and optional Category VAT auto-splitting.
  - **Secondary Import/Export Formats** (follow-up to M2): **QIF Import & Export**, **GnuCash XML Import**, and **Account Hierarchy Templates** import/export.
- **Refs:** [KMyMoney §3.3](./kmymoney-feature-parity.md#33-bank-statement-imports--exports), [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-remaining).
- **Why now:** Home widgets project Saved Reports, Budgets, and M4's Forecast—building them here requires zero throwaway stubs and marks **100% personal KMyMoney 5.x parity**.

#### M6. Multi-Device Cloud File `StorageBackend` (Google Drive / WebDAV) & Milestone Snapshots

- **Scope:**
  - Implement `GoogleDriveStorageBackend` and `WebDavStorageBackend` (plus optional `OneDriveStorageBackend`) in `@twinentry/state` plugging into `LedgerSessionStore`'s `etag` optimistic locking, `pendingCommands` conflict-merge replay, and `<te-conflict-dialog>`.
  - Automatic immutable milestone `.kmy` archive snapshots on every `finish-reconciliation` (e.g., `backups/YYYY-MM-DD-reconciled.kmy`).
- **Refs:** [myPTEZ §3.8](./myptez-feature-parity.md#38-multi-user-governance--board-handoff), [myPTEZ §3.9](./myptez-feature-parity.md#39-durability-backup--data-loss-prevention).
- **Why pulled forward before Phase C:** Gives personal users seamless multi-device `.kmy` sync across desktop, non-Chromium browsers (Safari/Firefox), and tablets with zero custom servers—and ensures org-owned Shared Drive durability is battle-tested _before_ onboarding volunteer PTA treasurers in Phase C.

> **Stabilization Checkpoint 2 (End of Phase B):** Personal daily-driver cutover milestone; verify cloud conflict-merge edge cases, offline-to-online replay, and lossless desktop KMyMoney coexistence.

---

### Phase C — PTA / Nonprofit Migration, Board Reporting & Check Printing (`myPTEZ` Parity on `.kmy`)

All Phase C milestones remain **100% lossless `.kmy`-compatible** via `<KEYVALUEPAIRS>` and native `frozen` (`F`) splits.

#### M7. myPTEZ Migration Importer (`.xlsx` / HTML-`.xls` / `.csv`) & Organization Print Polish

- **Scope:**
  - Zero-dependency client-side importer supporting OOXML `.xlsx` (ZIP central-directory reader + `DecompressionStream('deflate-raw')` + worksheet XML), HTML-table `.xls`, and `.csv` exports from myPTEZ.
  - Reconstruct multi-split checks, batch deposits, `VOID` checks (targeting M3's `void-transaction`), accounts, categories, payees, reconciled flags, and budgets, gated by a **Dry-Run Migration Preview** verifying penny-exact ending bank balances before dispatching a single undoable `batch`.
  - Optional book-level **Organization Name & Signature Block** (`te-org-name`, `Prepared By / Date`, `Reviewed By / Date`) on printed Reconciliation and Board reports.
- **Refs:** [myPTEZ §3.3](./myptez-feature-parity.md#33-nonprofit--pta-board-reports--print-polish), [myPTEZ §3.6](./myptez-feature-parity.md#36-myptez-excel-export-importer-required-migration-path).
- **Why first in Phase C:** Importing real historical PTA books up front lets M8 and M9 be validated directly against real volunteer treasurer statements and prior tax filings.

#### M8. `ProgramGroup`, PTA Budget Governance (Approvals & Releases) & Board Reports

- **Scope:**
  - First-class `ProgramGroup` (`fundraiser` vs. `program` pairing `Income:` + `Expense:` categories via `.kmy` KVP) and `te-pass-through` flag on Liability accounts (e.g., State/National PTA dues payable).
  - **PTA Budget Approval & Dated Fund Releases** (`Budget.governance` persisted losslessly in root `<KEYVALUEPAIRS>`): budget `approvedDate` + amendment log, batch/per-category dated `BudgetFundRelease` tranches, live **Over Released** / **Pre-Approval** warnings during expense & check entry, and `checkLedgerConsistency` audit rules.
  - Collapsible **Nonprofit / PTA** group in `<te-reports-catalog>` adding **Treasurer's Report**, **Financial Secretary's Report**, and **Fundraiser & Program Net Profit Report**, plus paired `ProgramGroup` net views and `Approved Date` / `Released` / `Over Released` columns in **Budgets** and **Budget vs. Actual**.
- **Refs:** [myPTEZ §3.1](./myptez-feature-parity.md#31-budgets--budget-vs-actual-reporting), [myPTEZ §3.3](./myptez-feature-parity.md#33-nonprofit--pta-board-reports--print-polish).
- **Why before M9:** Both the PTA board packet and IRS Form 990-EZ Part I (Lines 6a–6c fundraising vs. Line 2 program service revenue vs. excluded pass-through dues) depend on `ProgramGroup` and `te-pass-through` semantics.

#### M9. Tax Mapping (Form 990 / 990-EZ / CA 199), Check Stock Printing & Fiscal Year Close

- **Scope:**
  - `Account.taxLineCode` (`te-tax-line` KVP with defaults inherited from `ProgramGroup.kind`) + **IRS Form 990-EZ / 990 / CA 199 Tax Worksheet** and automated audit warnings (unmapped active categories, \>\$15,000 Schedule G trigger, non-zero year-end pass-through liabilities).
  - Calibrated `@media print` **Check Stock Printing** (`Voucher` and `3-per-page` check stock, per-printer millimeter X/Y offsets, post-print confirmation/requeue).
  - **Fiscal Year Close & Rollover:** `close-fiscal-year` **Soft Lock** (promoting `R` → `F` frozen splits on or before `closeDate` + automatic milestone backup via M6) and optional **Hard Rollover** `.kmy` generator carrying opening balances and uncleared checks/deposits into a new fiscal-year book.
- **Refs:** [myPTEZ §3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing), [myPTEZ §3.4](./myptez-feature-parity.md#34-tax-worksheets-irs-form-990--990-ez--state-forms), [myPTEZ §3.7](./myptez-feature-parity.md#37-year-end-close--fiscal-rollover).

> **Stabilization Checkpoint 3 (End of Phase C):** End-to-end PTA fiscal-year E2E & print-layout verification (migrate myPTEZ `.xlsx` → import bank CSV → queue & print checks → reconcile statement → generate Board Packet & 990-EZ worksheet → close fiscal year).

---

### Phase D — Stage-2 Native Dual-Purpose Format & Multi-User Collaboration

Initiated only after Stage-1 `.kmy` workflows across Phases A–C are complete and proven in daily use.

#### M10. Native Snapshot + Command-Log Storage Format & Receipt Attachments

- **Scope:**
  - Introduce TwinEntry's native storage container (canonical state snapshot + append-only `ResolvedLedgerCommand` log with `seq`, `actorId`, `timestamp` + content-addressed attachment store) while retaining `@twinentry/kmy` as lossless **Import / Export**.
  - Add receipt/invoice attachments, reimbursement request metadata, and restricted-fund metadata cleanly without `.kmy` KVP constraints.
- **Refs:** [KMyMoney §2](./kmymoney-feature-parity.md#2-architectural-guardrails--format-transition-strategy), [myPTEZ §2](./myptez-feature-parity.md#2-architectural-guardrails--kmy-format-transition).

#### M11. Optional Self-Hosted / Edge Multi-User RBAC Sync Server

- **Scope:**
  - Optional lightweight sync server (`StorageBackend` + command-log API, suitable for Cloudflare Workers + D1/R2 or self-hosted SQLite) enforcing organization roles (`treasurer`, `financial-secretary`, `president-readonly`, `auditor-readonly`), immutable per-user audit trails, and seamless annual officer handoff.
- **Refs:** [myPTEZ §3.8](./myptez-feature-parity.md#38-multi-user-governance--board-handoff), [myPTEZ §3.9](./myptez-feature-parity.md#39-durability-backup--data-loss-prevention).

---

## 5. Summary Table

| Milestone | Status   | Phase   | Primary Track | `.kmy` Storage Mode | Key Unlock                                                                          |
| :-------- | :------- | :------ | :------------ | :------------------ | :---------------------------------------------------------------------------------- |
| **M1**    | **Done** | Phase A | Shared        | Primary (lossless)  | `Check Consistency` audit + `storage.persist()` & backup status badge               |
| **M2**    | **Done** | Phase A | Shared        | Primary (lossless)  | Payee `<MATCH>` rules + OFX/QFX & CSV bank import + Register CSV export             |
| **M3**    | **Next** | Phase A | Shared        | Primary (lossless)  | Bulk ledger edit, Manual Match, Audit-Safe Voiding, Deposit Slips, Balance Limits   |
| **M4**    | Planned  | Phase B | KMyMoney      | Primary (lossless)  | 5-tab Cash Flow Forecast + Tax, Cash Flow, Holdings/IRR & Info reports              |
| **M5**    | Planned  | Phase B | KMyMoney      | Primary (lossless)  | Home widgets, Preferences, QIF/GnuCash/Account Templates (**100% KMyMoney parity**) |
| **M6**    | Planned  | Phase B | Shared        | Primary (lossless)  | Google Drive / WebDAV `StorageBackend` + automatic milestone backups                |
| **M7**    | Planned  | Phase C | PTA / myPTEZ  | Primary (lossless)  | myPTEZ `.xlsx`/`.csv` migration importer + Org header/signature print polish        |
| **M8**    | Planned  | Phase C | PTA / myPTEZ  | Primary (lossless)  | `ProgramGroup`, Budget Approval & Dated Fund Releases, Pass-Through & Board Reports |
| **M9**    | Planned  | Phase C | PTA / myPTEZ  | Primary (lossless)  | Form 990-EZ / CA 199 tax worksheet, Check Stock Printing & Fiscal Year Close        |
| **M10**   | Planned  | Phase D | Stage 2       | Import / Export     | Native command-log storage format + receipt/invoice attachments                     |
| **M11**   | Planned  | Phase D | Stage 2       | Import / Export     | Optional multi-user RBAC sync server & immutable actor audit log                    |
