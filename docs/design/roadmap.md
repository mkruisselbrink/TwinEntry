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
- **Multi-Tab / Multi-File Offline Document Sessions (`stagebus/session`):** `DocumentSessionManager` coordinating per-tab `?doc=<uuid>` sessions over `twin-entry-db` (`IndexedDB` v3 `'drafts'`, `'assets'`, and `'drive-bindings'` with automatic migrations), `<te-welcome-screen>` Start / Recent Ledgers picker, non-blocking Web Locks and `BroadcastChannel` tab presence/takeover, 400 ms debounced IDB autosave of queued `pendingCommands`, `createOpaqueEtagRevisionStrategy()`, and `<sbus-session-conflict-dialog entity-label="ledger">` deterministic external conflict-merge replay (`replayPendingOntoRemote`).
- **Payee `<MATCH>` Rules & Core Bank Import/Export (M2):** Lossless KMyMoney `<PAYEE>` `usingmatchkey` / `matchignorecase` / `matchkey` codec (`@twinentry/kmy`), `matchPayeeForImportedText` engine + `<te-payee-matching-editor>` (`<te-payees-view>`), zero-dependency client-side **OFX / QFX** (SGML v1 & XML v2) and configurable **CSV** statement importers (`<te-statement-import-dialog>`, saved per-account CSV profiles, `Split.bankId` deduplication, ±4-day / check-number `· → C` matching, opposite-sign transfer linking), and **Account Register CSV Export**.
- **Unified Ledger Power Tools, Audit-Safe Voiding & Batch Deposit Slips (M3):** Multi-select register checkboxes (`Shift+Click` range, `Cmd/Ctrl+Click`, Select-All-Filtered) + floating `<te-ledger-bulk-bar>` (**Set Category**, **Set Payee**, **Add/Remove Tag**, **Set Status**, **Accept**, **Match**, **Unmatch**, **Delete**), `te-import-review=pending` `Imported` pills + **`Needs review (N)`** filter and persistent 2-row **Match / Unmatch** (`te-matched-import`), reconcile-aware **`void-transaction` / `unvoid-transaction`** (in-place `$0.00` `VOID` row for `·`/`C` via `te-void-orig-splits`; linked reversing entry for `R`/`F` via `te-void-of`), **`+ Deposit Slip`** (`<te-deposit-slip-dialog>`), **Duplicate (`Ctrl/Cmd+D`)**, **Move to Account**, **Create Schedule from Transaction**, per-account multi-key register sort, portable **`TransactionTemplate`** (`te-tx-templates`), exact-`Rational` **Account Balance Limits**, and `Tag.closed` lifecycle + reassign-on-delete.
- **Google Drive Sync & Milestone Snapshots (M6):** Zero-DOM `GoogleDriveStorageBackend` (`drive.file` scope + Google Picker for personal My Drive and Shared Drives), durable `DriveBindingStore` persisted in `twin-entry-db` `IndexedDB` v3 `'drive-bindings'`, `DriveSyncController` wired into `DocumentSessionManager` + `createOpaqueEtagRevisionStrategy()` + `<sbus-session-conflict-dialog>` conflict-merge replay, `<te-welcome-screen>` / `<te-topbar>` `Synced` / `Unsaved` durability integration, and `milestone-backup.ts` automatic `backups/YYYY-MM-DD-reconciled.kmy` Drive archives + 1-click local milestone backup prompt on `finish-reconciliation` (verified by `m6-google-drive-sync.spec.ts`).
- **5-Tab Cash Flow Forecast & Catalog Reports (M4):** Pure `computeCashFlowForecast` (`packages/core/src/forecast.ts`, `forecast-projection.ts`, `forecast-budget.ts`) supporting Scheduled & Future Transactions (with dynamic loan amortization splits) and History-Based Moving Average, `<te-forecast-report-panel>` (Summary with M3 Account Balance Limit alerts, Details, Advanced, Budget Forecast, Chart), Forecast/Scheduled `<REPORT>` pivot projections (`includesforecast`, `includeschedules`, `includesactuals`, `includesmovingaverage`), plus **Tax Transactions** (`tax-report.ts`, `<te-tax-transactions-report>`, `Account.taxRelated` / `Tax=Yes` KVP), **Cash Flow Transactions (Liquidity-Only)** (`cash-flow-report.ts`, `<te-cash-flow-report>`), and **Investment Holdings & Annualized Performance (IRR / XIRR)** (`investment-performance.ts`, `investment-xirr.ts`, `<te-investment-performance-report>`), verified by `m4-forecast.spec.ts` and `m4-catalog-reports.spec.ts`.
- **Customizable Home Widgets, Unified Settings & Link Matching (M5 + Stabilization Checkpoint 2 — Phase A & Phase B 100% Shipped):** Toggleable/reorderable Home Dashboard widgets (`home-widgets.ts`, `<te-home-widget-customizer>`, `<te-home-widget-card>` in `<te-home-view>`), Unified Settings modal (`<te-settings-dialog>`, `app-settings.ts`) with regional weekend-and-holiday calendars (`holiday-calendars.ts`), Finnhub/custom `https://` quote endpoints, and Google Drive Client ID, plus ReDoS-guarded `https://`-only Payee Link Matching (`payee-links.ts`, `render-memo-links.ts`), verified across `m5-widgets-settings-links.spec.ts`, `phase-b-roundtrip.test.ts`, and `phase-b-regression.spec.ts`.

---

## 2. Sequencing Principles

1. **Two-Stage Storage Format & Clean TwinEntry Metadata Strategy:**
   - **Stage 1 (Phases A–C):** Keep strict lossless `.kmy` + `<KEYVALUEPAIRS>` compatibility as the primary file format through 100% personal KMyMoney replacement, multi-device Cloud File Sync, and PTA bookkeeping/reporting. Store clean, structured TwinEntry metadata in `.kmy` `<KEYVALUEPAIRS>` (`te-import-review`, `te-matched-import`, `te-void-orig-splits`, `te-void-of`, `te-tx-templates`, `te-budget-governance-*`, etc.)—prioritizing the **best, fastest UX and feature set** rather than inheriting KMyMoney UI or format quirks—while keeping every file cleanly round-trippable with desktop KMyMoney.
   - **Stage 2 (Phase D):** Only after personal `.kmy` cutover is battle-tested, demote `@twinentry/kmy` to lossless **Import / Export** and adopt a native snapshot + append-only `ResolvedLedgerCommand` format for multi-user RBAC, actor-attributed audit logs, and receipt attachments.
2. **Prerequisite-Driven Ordering:** Build foundational checks and entity rules directly ahead of the workflows that consume them (`Check Consistency` before bulk imports; Payee `<MATCH>` rules with OFX/CSV imports; `void-transaction` before the myPTEZ `.xlsx` migration importer; `ProgramGroup` before PTA board and 990-EZ reports).
3. **Interleaved Shared Ergonomics:** Group shared checkbook and treasurer workflows (**Audit-Safe Check Voiding** and **Batch Deposit Slips**) directly with **Ledger Power Tools** so `<te-ledger-pane>` and `<te-transaction-entry-form>` are upgraded cohesively in a single pass.
4. **Early Multi-Device Cloud Sync (`M3 → Stabilization 1 → M6 → M4 → M5 → Stabilization 2`):** Pull **M6 (`GoogleDriveStorageBackend` + Milestone Snapshots)** immediately after **M3 / Stabilization Checkpoint 1** so personal users gain cross-device sync (including Safari/Firefox/tablets without `FileSystemFileHandle`) earliest, and PTA treasurers inherit proven Shared Drive durability before touching live org books. Defer WebDAV/OneDrive until demand warrants.
5. **Periodic Stabilization Checkpoints:** Per [`AGENTS.md`](../../AGENTS.md), run dedicated stabilization, `.kmy` round-trip verification, and cleanup checkpoints (`Stabilization Checkpoint 1` after M3, `Stabilization Checkpoint 2` after M5, and `Stabilization Checkpoint 3` after M9).

---

## 3. Milestone Dependency Overview

```mermaid
flowchart TD
  subgraph PhaseA["Phase A: Shared Cutover & Ledger Bookkeeping"]
    M1["M1: Consistency Check & Persistence Guard (Done)"]
    M2["M2: Payee Match Rules + OFX/QFX & CSV Import/Export (Done)"]
    M3["M3: Bulk Ledger Tools + Audit-Safe Voiding + Deposit Slips (Done)"]
    S1["Stabilization Checkpoint 1 (Done)"]
    M1 --> M2 --> M3 --> S1
  end

  subgraph PhaseB["Phase B: Multi-Device Sync & KMyMoney Parity (M6 → M4 → M5 — 100% Done)"]
    M6["M6: Google Drive Sync + Milestone Snapshots (Done)"]
    M4["M4: 5-Tab Cash Flow Forecast + Tax/CashFlow/IRR Reports (Done)"]
    M5["M5: Customizable Home Widgets, Unified Settings & Link Matching (Done)"]
    S2["Stabilization Checkpoint 2 (Done)"]
    M6 --> M4 --> M5 --> S2
  end

  subgraph PhaseC["Phase C: PTA / myPTEZ Migration, Reports & Checks (.kmy)"]
    M7["M7: myPTEZ .xlsx/.csv Importer + Org Print Signatures (Next)"]
    M8["M8: ProgramGroup + Budget Approvals/Releases + Board Reports"]
    M9["M9: Form 990-EZ Tax Worksheet + Check Printing + Fiscal Close"]
    S3["Stabilization Checkpoint 3"]
    M7 --> M8 --> M9 --> S3
  end

  subgraph PhaseD["Phase D: Stage-2 Native Format & Multi-User RBAC"]
    M10["M10: Native Command-Log Format + Receipt Attachments"]
    M11["M11: Optional Multi-User RBAC Sync Server"]
    M10 --> M11
  end

  S1 --> M6
  S2 --> M7
  S3 --> M10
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
- **Refs:** [KMyMoney §3.3](./kmymoney-feature-parity.md#33-bank-statement-imports--exports), [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-implemented), [myPTEZ §3.5](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import).

#### M3. Unified Ledger Power Tools, Audit-Safe Voiding & Batch Deposit Slips (Completed)

- **Shipped (Clean TwinEntry `.kmy` `<KEYVALUEPAIRS>` metadata with lossless `.kmy` round-tripping):**
  - **M3.1 — Multi-Select Bulk Editing & Full Import Review / Match / Unmatch (Completed):**
    - Always-visible compact checkbox column in `<te-virtual-ledger>` (`Shift+Click` range, `Cmd/Ctrl+Click` toggle, header Select-All-Filtered) + floating `<te-ledger-bulk-bar>` (**Set Category**, **Set Payee**, **Add/Remove Tag**, **Set Status (`·` / `C`)**, **Accept**, **Match (2 rows)**, **Unmatch**, **Delete Selected**) backed by `packages/core/src/register-bulk-actions.ts` dispatching a single atomic undoable `batch` command (confirming via `<sbus-confirm-dialog>` when deleting or touching `R`/`F` splits).
    - Newly imported and auto-matched rows carry `te-import-review=pending` rendered as a subtle `Imported` pill paired with a **`Needs review (N)`** filter chip in `<te-ledger-toolbar>`. **Accept** clears `te-import-review`; **2-Row Manual Match** (`packages/core/src/import-matching.ts`) merges an imported row's `bankId`, memo/check-#, and `C` state onto a hand-entered transaction (preserving multi-category splits) and stashes original fields in `te-matched-import` JSON KVP; **Persistent Unmatch** splits any auto-matched or manually matched transaction back into two rows across reloads.
  - **M3.2 — Audit-Safe Check Voiding & Batch Deposit Slips (Completed):**
    - `void-transaction` / `unvoid-transaction` (`packages/core/src/voiding.ts` + `<te-void-transaction-dialog>`) auto-selected by reconcile state: Uncleared (`·`) / Cleared (`C`) creates an in-place `$0.00` `VOID` audit row preserving check `#`, `postDate`, and `payeeId` while stashing exact `Rational` split amounts in `te-void-orig-splits` KVP; Reconciled (`R`) / Frozen (`F`) prompts for a void date and creates a linked reversing transaction (`Void of Check #<num>`, `te-void-of=<origUuid>` KVP) leaving prior reconciled statements untouched.
    - Dedicated **`+ Deposit Slip`** dialog (`<te-deposit-slip-dialog>` + `packages/core/src/deposit-slip.ts`) sibling to **`+ New`** for entering itemized checks/cash (Payer, Check #, Category, Memo, Amount) with live total and 1-click commit into a balanced multi-split deposit transaction, reusing `@twinentry/ui` pickers (`<te-payee-picker>`, `<te-account-picker>`).
  - **M3.3 — Single-Row Ergonomics, Per-Account Sort, Memorized Templates, Balance Limits & Tags (Completed):**
    - **Duplicate Transaction (`Ctrl/Cmd+D`)**, **Move Transaction to Another Account** (`<te-move-account-dialog>` with transfer/reconcile guards), and **Create Schedule from Transaction** (`packages/core/src/register-actions.ts`).
    - Configurable per-account multi-key register sort (`packages/core/src/register-sort.ts` + `<te-register-sort-popover>`, supporting `postDate`, `entryDate`, `number`, `payee`, `amount`, `reconcileState` + asc/desc) persisted in `localStorage` (`twin-entry:workspace:v1`), falling back to the global default sort.
    - First-class `TransactionTemplate` stored in book `<KEYVALUEPAIRS>` (`te-tx-templates`, portable across devices) with `upsert-transaction-template` / `delete-transaction-template`, **Save as Template…** (`<te-save-template-dialog>`), and quick recall in **`+ New`** (`<te-tx-template-bar>`).
    - Exact-`Rational` **Account Balance Limits** (`minBalanceEarly`, `minBalanceAbsolute`, `maxCreditEarly`, `maxCreditAbsolute` KVPs) with inputs in `<te-account-dialog>` and warning badges in `<te-accounts-view>`, `<te-ledger-toolbar>`, and M4 Forecast.
    - Exposed `Tag.closed` toggle and optional reassign-on-delete in `<te-tags-view>`, hiding closed tags by default in `<te-tag-picker>`.
- **Refs:** [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-implemented), [myPTEZ §3.2](./myptez-feature-parity.md#32-audit-safe-check-voiding--check-stock-printing), [myPTEZ §3.5](./myptez-feature-parity.md#35-batch-deposit-slips--bank-csv--ofx-import).

> **Stabilization Checkpoint 1 (End of Phase A — Completed):** Full `.kmy` round-trip verification across all M3 TwinEntry KVPs (`te-import-review`, `te-matched-import`, `te-void-orig-splits`, `te-void-of`, `te-tx-templates`, balance limits) in `packages/kmy/src/m3-roundtrip.test.ts`, 5,000-row virtualized register bulk-edit E2E verification (`app/tests/e2e/m3-large-register.spec.ts` + M3 E2E suites), and updated user guide/tutorials with visually inspected screenshots completed before Phase B.

---

### Phase B — Multi-Device Cloud Sync & Personal KMyMoney Parity (`M6 → M4 → M5` — 100% Shipped)

All of **Phase A and Phase B** are shipped in `main` (`M3 → Stabilization Checkpoint 1 → M6 → M4 → M5 → Stabilization Checkpoint 2`), with **M7 (Phase C)** up next.

#### M6. Google Drive Sync (`GoogleDriveStorageBackend`) & Milestone Snapshots (Completed)

- **Shipped:**
  - `GoogleDriveStorageBackend` ([`packages/state/src/google-drive-backend.ts`](../../packages/state/src/google-drive-backend.ts), `noDomGlobals`-clean with injectable `fetch`) using least-privilege **`drive.file`** OAuth scope ([`app/src/state/google-drive-auth.ts`](../../app/src/state/google-drive-auth.ts)) + **Google Picker** ([`app/src/shell/google-drive-picker.ts`](../../app/src/shell/google-drive-picker.ts)), supporting personal My Drive and PTA Shared Drives (`supportsAllDrives=true`) without restricted-scope app verification (Client ID configurable via `VITE_GOOGLE_CLIENT_ID`).
  - `DriveBindingStore` ([`packages/state/src/drive-bindings.ts`](../../packages/state/src/drive-bindings.ts)) persisting `docId` → Google Drive file metadata (`fileId`, `parentFolderId`, `driveId`, `lastSyncedEtag`) in `twin-entry-db` `IndexedDB` v3 `'drive-bindings'` ([`packages/state/src/ledger-session-adapter.ts`](../../packages/state/src/ledger-session-adapter.ts)).
  - `DriveSyncController` ([`app/src/shell/drive-sync-controller.ts`](../../app/src/shell/drive-sync-controller.ts)) plugged into `DocumentSessionManager` + `createOpaqueEtagRevisionStrategy()` (`headRevisionId` / `md5Checksum` / `modifiedTime`) + `<sbus-session-conflict-dialog entity-label="ledger">`: explicit **Save (`Cmd/Ctrl+S`)** with passive metadata-only revision checks on window focus/reopen and deterministic command-log merge replay (`resolveConflictRemoteDocument`) on external edits.
  - Surfaced connected Drive files in the Start / Recent Ledgers picker (`<te-welcome-screen>`) with `Synced` / `Unsaved` durability badges in `<te-topbar>`.
  - **Automatic Immutable Milestone Snapshots (`milestone-backup.ts`):** [`app/src/shell/milestone-backup.ts`](../../app/src/shell/milestone-backup.ts) (`finishReconciliationBackup`) automatically writes an immutable timestamped archive (`backups/YYYY-MM-DD-reconciled.kmy`) alongside the Drive file on every `finish-reconciliation` (and will hook into M9's `close-fiscal-year`), while offering a non-blocking 1-click **Download Milestone Backup** prompt in `<te-topbar>` for local/manual-file users; verified by [`packages/state/src/google-drive-backend.test.ts`](../../packages/state/src/google-drive-backend.test.ts) and [`app/tests/e2e/m6-google-drive-sync.spec.ts`](../../app/tests/e2e/m6-google-drive-sync.spec.ts).
  - **Explicit Scope Deferral:** **WebDAV** (`WebDavStorageBackend`) and **OneDrive** (`OneDriveStorageBackend`) remain deferred from M6/Phase B so M6 shipped Google Drive sync cleanly and quickly.
- **Refs:** [myPTEZ §3.8](./myptez-feature-parity.md#38-multi-user-governance--board-handoff), [myPTEZ §3.9](./myptez-feature-parity.md#39-durability-backup--data-loss-prevention).

#### M4. 5-Tab Cash Flow Forecast & Remaining Reports (Completed)

- **Shipped:**
  - **M4.1 — 5-Tab Cash Flow Forecast (`Reports → Forecast`) (Completed):** Pure `computeCashFlowForecast(state, options)` engine in [`packages/core/src/forecast.ts`](../../packages/core/src/forecast.ts) (with [`forecast-projection.ts`](../../packages/core/src/forecast-projection.ts) and [`forecast-budget.ts`](../../packages/core/src/forecast-budget.ts)) supporting **Scheduled & Future Transactions** (including dynamic loan amortization splits) and **History-Based Moving Average**, hosted in [`<te-forecast-report-panel>`](../../app/src/features/reports/te-forecast-report-panel.ts) inside **Reports → Forecast** (keeping the left Nav Rail clean at 12 items): _Summary_ (cycle balances + M3's Account Balance Limit alerts), _Details_ (per-date columns + net change), _Advanced_ (min/max/average per cycle), _Budget Forecast_ (category-level monthly projection), and _Chart_ (`@twinentry/charts`), verified by [`app/tests/e2e/m4-forecast.spec.ts`](../../app/tests/e2e/m4-forecast.spec.ts).
  - **Forecast & Scheduled Pivot `<REPORT>` Projection (Completed):** Parses and honors KMyMoney's `includesforecast`, `includeschedules`, `includesactuals`, and `includesmovingaverage` attributes in `@twinentry/kmy` + `computePivotReport` so saved Forecast-group pivot reports (e.g., `Net Worth Forecast Graph (1 year)` with `datelock="next12months"`, `columnsaredays="1"`, `includesforecast="1"`) project upcoming scheduled transactions into future report columns and charts.
  - **M4.2 — Remaining Catalog Reports (Completed):**
    - **Tax Transactions Report:** [`packages/core/src/tax-report.ts`](../../packages/core/src/tax-report.ts) + [`<te-tax-transactions-report>`](../../app/src/features/reports/te-tax-transactions-report.ts) (`Account.taxRelated` / `Tax=Yes` checkbox in `<te-category-dialog>`, grouped by Category or Payee).
    - **Cash Flow Transactions (Liquidity-Only):** [`packages/core/src/cash-flow-report.ts`](../../packages/core/src/cash-flow-report.ts) + [`<te-cash-flow-report>`](../../app/src/features/reports/te-cash-flow-report.ts) (excluding internal transfers between liquid accounts).
    - **Investment Holdings by Account/Type & Annualized Performance (IRR / XIRR):** [`packages/core/src/investment-performance.ts`](../../packages/core/src/investment-performance.ts), [`packages/core/src/investment-xirr.ts`](../../packages/core/src/investment-xirr.ts), and [`<te-investment-performance-report>`](../../app/src/features/reports/te-investment-performance-report.ts) via exact-`Rational` cash-flow extraction + XIRR solver in `@twinentry/core`, verified by [`app/tests/e2e/m4-catalog-reports.spec.ts`](../../app/tests/e2e/m4-catalog-reports.spec.ts).
  - **Explicit Scope Cut:** **Information Reference Reports** (structural metadata tables for Accounts, Loans, and Schedules) were cut from M4.
- **Refs:** [KMyMoney §3.4](./kmymoney-feature-parity.md#34-scalable-reports-hub-saved-reports-shared-filter-engine-forecast--consistency-check).

#### M5. Customizable Home Dashboard Widgets, Unified Settings & Link Matching (Completed)

- **Shipped:**
  - **Customizable Home Dashboard Widgets (`<te-home-view>`):** Toggleable and reorderable cards persisted in `localStorage` (`'twin-entry:home-widgets:v1'`) via [`home-widgets.ts`](../../app/src/state/home-widgets.ts), [`<te-home-widget-customizer>`](../../app/src/features/home/te-home-widget-customizer.ts), and [`<te-home-widget-card>`](../../app/src/features/home/te-home-widget-cards.ts): **★ Favorite Reports**, **Current-Month Budget & Overruns**, **Current-Month Cash Flow Summary**, and **Account / Net Worth Forecast Summary** (linking directly to `Reports → Forecast`) alongside Assets & Liabilities, Preferred Accounts, and Upcoming Schedules.
  - **Unified Settings / Preferences Dialog ([`<te-settings-dialog>`](../../app/src/shared/te-settings-dialog.ts)):** Tabbed modal (`General`, `Quotes`, `Cloud / Google Drive`) backed by [`app-settings.ts`](../../app/src/state/app-settings.ts) (`'twin-entry:settings:v1'`) managing default register sort, default `Hide reconciled`, schedule preview horizon, weekend-and-holiday business-day shifting across regional calendars in [`holiday-calendars.ts`](../../packages/core/src/holiday-calendars.ts) (`none`, `us-federal`, `uk`, `ca`, `eu-target`), Finnhub / custom `https://` quote endpoints (consolidating `<te-finnhub-settings-dialog>`), and Google Drive OAuth Client ID.
  - **Payee Link Matching:** Pure ReDoS-guarded regex + `https://`-only URL template engine in [`payee-links.ts`](../../packages/core/src/payee-links.ts) (`Payee.linkRule`, lossless `.kmy` round-tripping) paired with [`render-memo-links.ts`](../../packages/ui/src/render-memo-links.ts) turning invoice/order reference numbers in register memos into safe clickable `https://` links; verified by [`app/tests/e2e/m5-widgets-settings-links.spec.ts`](../../app/tests/e2e/m5-widgets-settings-links.spec.ts).
  - **Explicit Scope Deferrals/Cuts:** **QIF Import & Export**, **GnuCash XML Import**, **Account Hierarchy Templates**, and **Category VAT Auto-Splitting** remain deferred/dropped from Phase B.
- **Refs:** [KMyMoney §3.3](./kmymoney-feature-parity.md#33-bank-statement-imports--exports), [KMyMoney §3.5](./kmymoney-feature-parity.md#35-home-view-widgets-ledger-ergonomics-payee-matching--settings-implemented).

> **Stabilization Checkpoint 2 (End of Phase B — Completed):** Integrated lossless `.kmy` round-trip and cleanup verification across all Phase A & Phase B extensions in [`packages/kmy/src/phase-b-roundtrip.test.ts`](../../packages/kmy/src/phase-b-roundtrip.test.ts), integrated cross-feature Phase B regression E2E coverage in [`app/tests/e2e/phase-b-regression.spec.ts`](../../app/tests/e2e/phase-b-regression.spec.ts), updated user guide & tutorials with visually inspected Retina screenshots (including [`app/docs/images/09-settings-dialog.png`](../../app/docs/images/09-settings-dialog.png)), and synced living roadmap docs — completing **100% of Phase A and Phase B**.

---

### Phase C — PTA / Nonprofit Migration, Board Reporting & Check Printing (`myPTEZ` Parity on `.kmy`)

All Phase C milestones remain **100% lossless `.kmy`-compatible** via `<KEYVALUEPAIRS>` and native `frozen` (`F`) splits.

#### M7. myPTEZ Migration Importer (`.xlsx` / HTML-`.xls` / `.csv`) & Organization Print Polish (Next)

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

| Milestone | Status   | Phase   | Primary Track | `.kmy` Storage Mode | Key Unlock                                                                                                                                                                                                                                                  |
| :-------- | :------- | :------ | :------------ | :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M1**    | **Done** | Phase A | Shared        | Primary (lossless)  | `Check Consistency` audit + `storage.persist()` & backup status badge                                                                                                                                                                                       |
| **M2**    | **Done** | Phase A | Shared        | Primary (lossless)  | Payee `<MATCH>` rules + OFX/QFX & CSV bank import + Register CSV export                                                                                                                                                                                     |
| **M3**    | **Done** | Phase A | Shared        | Primary (lossless)  | Bulk ledger edit, Import Review/Match/Unmatch, Voiding, Deposit Slips, Templates, Balance Limits                                                                                                                                                            |
| **M6**    | **Done** | Phase B | Shared        | Primary (lossless)  | `GoogleDriveStorageBackend` (`drive.file` + Picker), `DriveBindingStore` (IDB v3), `DriveSyncController` & `milestone-backup.ts`                                                                                                                            |
| **M4**    | **Done** | Phase B | KMyMoney      | Primary (lossless)  | 5-tab Cash Flow Forecast (`<te-forecast-report-panel>`) + Tax, Liquidity-Only Cash Flow & Investment Holdings/IRR/XIRR reports                                                                                                                              |
| **M5**    | **Done** | Phase B | KMyMoney      | Primary (lossless)  | Customizable Home widgets (`home-widgets.ts`, `<te-home-widget-customizer>`, `<te-home-widget-card>`), Unified Settings (`<te-settings-dialog>`, `app-settings.ts`, `holiday-calendars.ts`), Payee Link Matching (`payee-links.ts`, `render-memo-links.ts`) |
| **M7**    | **Next** | Phase C | PTA / myPTEZ  | Primary (lossless)  | myPTEZ `.xlsx`/`.csv` migration importer + Org header/signature print polish                                                                                                                                                                                |
| **M8**    | Planned  | Phase C | PTA / myPTEZ  | Primary (lossless)  | `ProgramGroup`, Budget Approval & Dated Fund Releases, Pass-Through & Board Reports                                                                                                                                                                         |
| **M9**    | Planned  | Phase C | PTA / myPTEZ  | Primary (lossless)  | Form 990-EZ / CA 199 tax worksheet, Check Stock Printing & Fiscal Year Close                                                                                                                                                                                |
| **M10**   | Planned  | Phase D | Stage 2       | Import / Export     | Native command-log storage format + receipt/invoice attachments                                                                                                                                                                                             |
| **M11**   | Planned  | Phase D | Stage 2       | Import / Export     | Optional multi-user RBAC sync server & immutable actor audit log                                                                                                                                                                                            |
