# Design Doc: myPTEZ Feature Parity for TwinEntry

> [!NOTE]
> This design document explores how **TwinEntry** could achieve practical feature parity with **myPTEZ** (formerly PTAEZ)—a cloud accounting platform tailored to PTA, PTO, and school booster-club volunteer treasurers—while preserving TwinEntry's core guarantees: **100% client-side privacy by default**, **exact `BigInt` `Rational` math**, **lossless KMyMoney (`.kmy`) compatibility**, and **`lit` as the sole runtime dependency**.

---

## 1. Current Parity Snapshot

| Capability                                                    | TwinEntry Today                                                                                                                                                                                                                                   | myPTEZ                                                                                                                                    | Parity Status                                     |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| **Double-entry ledger & multi-split transactions**            | Full double-entry (`@twinentry/core`), exact `Rational` math, split editor                                                                                                                                                                        | Single-currency cash-basis ledger with split checks/deposits                                                                              | **Ahead**                                         |
| **Bank reconciliation & historical reports**                  | Two-step setup modal (+ bank interest/fees), locked `R` status, LIFO history, inline statement dividers, multi-page printable **Account Reconciliation Report** (including historical uncleared checks)                                           | `Tools > Bank Reconciliation` + printable Bank Reconciliation PDF with signature lines                                                    | **At parity** (minus optional signature block)    |
| **Fiscal year reporting**                                     | Configurable Fiscal Year start month + Calendar/FY stepper in Reports                                                                                                                                                                             | Fiscal-year-scoped books and reports                                                                                                      | **At parity**                                     |
| **Budgets & Budget-vs-Actual**                                | First-class `<BUDGETS>` codec, top-level **Budgets** workspace (Monthly / Yearly / Month-by-Month, `Include Subaccounts`, clone & seed from prior-year actuals, any fiscal start month), and **Reports → Budget vs. Actual** with CSV & print/PDF | Annual & monthly budgets (even or seasonal), copy from prior year, Budget-vs-Actual                                                       | **At parity**                                     |
| **Nonprofit / PTA Board Reports**                             | Income/Expense, Net Worth, Category, Payee, Tag, Investment, Reconciliation                                                                                                                                                                       | Treasurer's Report, Financial Secretary's Report, Fundraiser Net Profit                                                                   | **Partial** (data exists; report layouts missing) |
| **Paired Fundraiser & Program/Event Groups (+ Pass-Through)** | Separate `Income:` and `Expense:` category trees + Tags                                                                                                                                                                                           | Paired Income + Expense under one **Fundraiser** (Net Profit) or **Program / Event** (Net Cost) group, plus **Pass-Through / Non-Budget** | **Missing**                                       |
| **Tax Worksheets (Form 990 / 990-EZ / CA 199)**               | Not implemented                                                                                                                                                                                                                                   | IRS 990 / 990-EZ & state tax category mapping + out-of-balance audit checks (paid add-on)                                                 | **Missing**                                       |
| **Check Voiding (audit trail)**                               | Delete transaction (with 60-step Undo & `R` warning)                                                                                                                                                                                              | Void / Unvoid checks & receipts with audit-trail reversing entries                                                                        | **Missing**                                       |
| **Check Printing**                                            | Check number field only                                                                                                                                                                                                                           | Print checks onto check stock via PDF + print confirmation & requeue                                                                      | **Missing**                                       |
| **Batch Deposit Slips & Bank CSV/OFX Import**                 | `.kmy`/`.xml` import, price CSV import                                                                                                                                                                                                            | Receipts-to-Deposit matching, Quick Deposits, CSV bank import                                                                             | **Partial**                                       |
| **myPTEZ Excel Export Import (Migration)**                    | Not implemented                                                                                                                                                                                                                                   | Native Excel (`.xlsx`/`.xls`) & CSV report exports                                                                                        | **Missing (Required)**                            |
| **Year-End Close / Fiscal Rollover**                          | Continuous multi-year ledger                                                                                                                                                                                                                      | Guided Year-End Close carrying balances & uncleared checks                                                                                | **Partial**                                       |
| **Multi-User Roles & Board Handoff**                          | Single-user local file (`StorageBackend` ready for sync)                                                                                                                                                                                          | Hosted multi-user RBAC (Treasurer, Financial Secretary, President, Auditor)                                                               | **Missing**                                       |
| **Durability & Off-Device Backups**                           | Browser `IndexedDB` + manual local `.kmy` save/export                                                                                                                                                                                             | Vendor-hosted cloud database & backups                                                                                                    | **Missing (Required for PTA)**                    |

---

## 2. Architectural Guardrails & `.kmy` Format Transition

> [!IMPORTANT]
> **Two-Stage Format Strategy (Coordinated with [`kmymoney-feature-parity.md`](./kmymoney-feature-parity.md)):**
>
> - **Stage 1 (Until Personal KMyMoney Replacement Is Complete):** Keep strict lossless `.kmy` round-tripping as the primary format. Core PTA features (Budgets, Board Reports, Form 990-EZ mapping, Audit-Safe Voiding, Check Printing, and myPTEZ Excel Import) all fit cleanly into native `.kmy` elements and `<KEYVALUEPAIRS>` with minimal friction.
> - **Stage 2 (Post-Cutover Dual-Purpose Format):** Once TwinEntry replaces personal desktop KMyMoney usage, demote `.kmy` from primary storage to **Import / Export** and adopt a native TwinEntry storage format (snapshot + append-only `ResolvedLedgerCommand` log). This removes XML round-trip constraints for PTA-heavy collaboration features—specifically **multi-user RBAC**, **per-user immutable audit trails**, **receipt/invoice attachments**, **reimbursement approval workflows**, and **restricted fund accounting**.

Any parity features added to TwinEntry should follow four invariants from [`AGENTS.md`](../../AGENTS.md):

1. **First-Class Domain Models, Zero Mode-Flag Hacks:** Model budgets, voided checks, deposit slips, and tax line mappings as clean sibling domain concepts in `@twinentry/core` rather than overloading unrelated fields.
2. **Lossless `.kmy` Compatibility:** Reuse native KMyMoney XML elements (`<BUDGETS>`, `reconcileflag="3"` frozen splits, `Split.bankId`, `<ACCOUNT><KEYVALUEPAIRS>`) so books remain openable in desktop KMyMoney without data loss.
3. **Zero New Runtime Dependencies:** Keep `lit` as the sole third-party runtime dependency; use browser-native `@media print` / `@page` CSS for PDFs and check printing instead of heavy PDF libraries.
4. **Opt-In Cloud / Multi-User Only:** Keep local-first, offline operation as the default. Any multi-user or cloud collaboration must plug cleanly into `@twinentry/state`'s existing `StorageBackend` and `ResolvedLedgerCommand` log.

---

## 3. Feature Designs

### 3.1 Budgets & Budget-vs-Actual Reporting

**Why build this first:** Budgeting is the single highest-value feature for **both** personal finance users and PTA boards, and KMyMoney already defines a standard `<BUDGETS>` XML format.

- **Data Model (`@twinentry/core` + `@twinentry/kmy`):**
  - Promote KMyMoney's `<BUDGETS>` section from `fileMeta.passthroughBlocks` into `LedgerState.budgets: Readonly<Record<string, Budget>>`:
    ```ts
    export type BudgetPeriodMode = 'yearly' | 'monthly-even' | 'monthly-custom';

    export interface BudgetAccountAllocation {
      readonly accountId: string;
      readonly mode: BudgetPeriodMode;
      readonly includeSubaccounts: boolean;
      /** 12 exact monthly allocations keyed by YYYY-MM-01 (matches KMyMoney <PERIOD start="..." amount="num/denom"/>). */
      readonly periods: Readonly<Record<IsoDate, Rational>>;
    }

    export interface Budget {
      readonly id: string; // B000001
      readonly uuid: string;
      readonly name: string; // e.g. "FY 2026-27 Approved Budget"
      readonly startDate: IsoDate; // Fiscal year start (e.g. 2026-07-01)
      readonly allocations: Readonly<Record<string, BudgetAccountAllocation>>;
      readonly kmyMeta?: KmyPassthroughMeta;
    }
    ```
  - Add pure commands: `upsert-budget`, `delete-budget`, and `copy-budget` (cloning a prior year's budget into the next fiscal year, optionally scaling or seeding from prior-year actuals).
- **UI (`Budgets` nav section or tab + `Budget vs. Actual` report):**
  - Hierarchical income/expense tree editor supporting three entry modes per category: **Annual Total** (auto-divided into 12 months), **Monthly Fixed**, or **Month-by-Month** (essential for seasonal PTA fundraisers like Fall Book Fair or Spring Jogathon).
  - **Budget vs. Actual Report** in **Reports**: shows `Category`, `Period Actual`, `YTD Actual`, `Annual Budget`, `Remaining`, and `% Used` (with visual over-budget warning badges, click-to-drilldown into Ledgers, and `@media print` board-packet formatting).

---

### 3.2 Audit-Safe Check Voiding & Check Stock Printing

#### Audit-Safe Voiding

PTAs and nonprofits cannot simply delete a spoiled or stopped check—auditors verify sequential check numbers (`#101`, `#102`, `#103`, ...).

- **Two complementary paths via a `void-transaction` command:**
  1. **Uncleared / Current-Period Void (zero-value audit record):** Zeroes all split `value`/`shares` to `0/1`, prepends `VOID — ` to memo, preserves check `number`, `postDate`, and `payeeId`, and stores `{ 'te-voided': 'yes', 'te-void-date': YYYY-MM-DD }` in `transaction.kmyMeta.kvp`. Desktop KMyMoney displays a `$0.00` voided check row cleanly in sequence.
  2. **Reconciled / Prior-Period Void (reversing entry — myPTEZ style):** If any split is already `R` (`reconciled`), leave the original transaction untouched (preserving prior reconciled statements) and create a linked reversing transaction on the void date (`Void of Check #118`) referencing the original transaction UUID in KVP.
- **Unvoid:** Reverses an uncleared void (via 60-step Undo or explicit `unvoid-transaction` restoring stashed original split amounts from KVP).

#### Check Stock Printing

- **Queueing:** Add an optional **`Print check`** checkbox in `<te-transaction-entry-form>` (setting `kmyMeta.kvp['te-check-print-status'] = 'queued'`).
- **Print Check Dialog (`Checks → Print Queue`):**
  - Lists queued checks with editable starting check number (auto-incremented from the account's highest numeric `Split.number`).
  - Renders a dedicated `@media print` `@page { size: letter; margin: 0; }` sheet supporting standard **Voucher (1 check + 2 stubs)** and **3-per-page** check stock layouts, with per-printer X/Y millimeter calibration offsets saved in `localStorage`.
  - After `window.print()`, prompts **"Did the checks print cleanly?"** — **Yes** assigns the check numbers and marks `'printed'`; **No** keeps them `'queued'` for alignment retry (mirroring myPTEZ's exact workflow with zero external PDF dependencies).

---

### 3.3 Nonprofit / PTA Board Reports & Print Polish

All of these reuse `@twinentry/core`'s existing transaction, balance, and reconciliation engines with zero schema breaking changes:

1. **Optional Organization Header & Signature Block (Print Settings):**
   - Store optional `organizationName` (e.g., `Maya Lin Elementary PTA`) and `showSignatureLines` toggle (`Prepared By / Date`, `Reviewed By / Date`) in book KVP (`te-org-name`) so printed Reconciliation Reports and Treasurer's Reports match formal board/audit expectations without cluttering personal-finance users.
2. **Treasurer's Report (`Reports → Treasurer's Report`):**
   - Single print-ready board summary for any date window (e.g., last month + Fiscal YTD):
     - **Cash Summary Box:** Beginning Balance, Total Receipts, Total Disbursements, Ending Register Balance, and Cleared/Uncleared summary for each active bank account.
     - **Budget-vs-Actual Summary Table:** Income and Expense categories grouped with Period Actual, YTD Actual, Annual Budget, and Variance.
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
   - Modeled cleanly using TwinEntry's existing **Liability** accounts (`Liability:PTA Membership Dues Payable`, optionally flagged with `te-pass-through=1` in KVP). Collected dues credit the liability (never inflating gross unit income or pushing small PTAs over the \$50,000 Form 990-N threshold); checks remitting dues to council/state debit the liability.
   - Displayed in a dedicated **Non-Budget / Pass-Through** section at the bottom of the Treasurer's Report (Receipts In, Remittances Out, Ending Balance Owed) and checked by the Tax Worksheet audit panel (warning if non-zero at fiscal year-end).

---

### 3.4 Tax Worksheets (IRS Form 990 / 990-EZ & State Forms)

- **Category & Account Tax Categorization:**
  - Add an optional `taxLineCode?: string` field on `Account` (covering both **Income/Expense categories** for Part I and **Asset/Liability accounts** for Part II Balance Sheet, serialized into `<ACCOUNT><KEYVALUEPAIRS>` as `te-tax-line`, preserving lossless `.kmy` round-tripping).
  - Categories belonging to a `ProgramGroup` can inherit sensible defaults based on `ProgramGroup.kind` (`fundraiser` → 990-EZ Lines `6a`/`6b`; `program` → Line `2` / Lines `10–17`), with per-category override support.
  - Provide a **Tax Mapping** panel listing built-in presets for **IRS Form 990-EZ** (Part I Revenue lines 1–9, Expense lines 10–17, Part II Balance Sheet lines 22–27), **IRS Form 990**, and optional state schedules (e.g., **CA Form 199**).
- **Audit Integrity Checks (myPTEZ parity):**
  - Automatically warn if any Income/Expense category with non-zero fiscal-year activity is **unmapped** (`Uncategorized Totals`), if gross fundraising receipts exceed \$15,000 (Schedule G reminder), or if a pass-through Liability account has a non-zero year-end balance.
  - Export worksheet totals as printable PDF or CSV for filing software.

---

### 3.5 Batch Deposit Slips & Bank CSV / OFX Import

- **Batch Deposit Builder ("Deposit Slip"):**
  - In a PTA, a treasurer often receives 15 individual checks/cash envelopes for a fundraiser and deposits them in one lump sum at the bank.
  - A dedicated **Deposit Slip** entry mode builds a single balanced multi-split transaction: one positive split on Checking (`+$4,685.00`, matching the single line on the bank statement) offset by itemized counter-splits (each with its own donor/payee memo, category, and optional check/receipt number).
- **Bank Statement Import (CSV / OFX / QFX):**
  - Zero-dependency client-side parsers in a new `@twinentry/import` workspace package (or `@twinentry/core/import`).
  - Deduplicates imported transactions using `Split.bankId` (OFX `FITID` or deterministic CSV hash)—which TwinEntry's `.kmy` codec already preserves—and matches existing uncleared checks/deposits by check number/amount/date to auto-mark them **Cleared (`C`)** during reconciliation.

---

### 3.6 myPTEZ Excel Export Importer (Required Migration Path)

Just as lossless `.kmy` round-tripping is vital for KMyMoney users, **importing directly from myPTEZ's Excel exports** is a required feature so a PTA or booster club can migrate historical books (or run TwinEntry in parallel for a fiscal year) without manual re-entry.

- **Supported Container Formats (Zero New Browser Dependencies):**
  1. **OOXML `.xlsx` (ZIP + XML):** Parse client-side using a lightweight zero-dependency ZIP central-directory reader backed by the browser's built-in `DecompressionStream('deflate-raw')` (mirroring `@twinentry/kmy`'s gzip approach) plus XML parsing of `xl/workbook.xml`, `xl/sharedStrings.xml`, and `xl/worksheets/sheet*.xml`.
  2. **HTML-Table `.xls` & `.csv`:** Many web-based accounting exporters emit HTML `<table>` markup saved with a `.xls` extension or plain `.csv`; detect by magic bytes (`PK\x03\x04` vs. `<html`/`<table` vs. plain text) and parse cleanly in the same pipeline.
  3. **Legacy Binary BIFF8 `.xls` (OLE2 `D0 CF 11 E0`):** If a user uploads a binary `.xls`, display a clear prompt to re-save as `.xlsx` or `.csv` in Excel/Numbers/LibreOffice (or convert via an optional Node CLI script under `tools/`), keeping the browser bundle strictly `lit`-only.
- **Semantic Mapping into `@twinentry/core` (`LedgerCommandInput`):**
  - **Sheet & Report Auto-Detection:** Identify sheet schemas (Transaction Detail / Register, Budget-to-Actual, Category List, Bank Reconciliation) from normalized column headers, with manual column-override dropdowns if myPTEZ changes a column title.
  - **Exact Accounting Parsing:** Convert `MM/DD/YYYY` dates to civil `IsoDate`, convert currency strings including accounting parentheses `(7,374.23)` directly to exact `BigInt` `Rational` (zero floating-point parsing), and map `CHECK`, `DEPOSIT`, `NSF CHECK`, `ADJUSTMENT`, and `VOID` rows cleanly.
  - **Multi-Split Reconstruction:** Reassemble split checks and batch deposits (rows sharing check number + date + payee, or continuation rows with blank leading date/number cells) into single balanced multi-split `Transaction` records.
  - **Entity & Budget Creation:** Auto-create or match Bank Accounts, hierarchical Income/Expense Categories, Payees, Tags, Cleared/Reconciled flags, and (once Section 3.1 ships) Budget allocations.
- **Dry-Run Preview & Penny-Exact Verification:**
  - Before writing to the ledger, show a **Migration Preview** dialog summarizing counts (`Accounts`, `Categories`, `Payees`, `Transactions`, `Skipped/Duplicates`, `Warnings`) and computed **Ending Balance per Bank Account** so the treasurer can confirm it matches myPTEZ to the cent before committing as a single undoable `batch` command.

---

### 3.7 Year-End Close & Fiscal Rollover

TwinEntry's continuous multi-year ledger is already superior for multi-year trend reporting, so year-end close should offer two non-destructive options:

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

TwinEntry's `@twinentry/state` layer (`StorageBackend` + `ResolvedLedgerCommand`) already separates domain mutations from storage transport. Multi-user support can scale in three progressive tiers:

```mermaid
flowchart LR
  T1["Tier 1: Shared Cloud File (Drive / WebDAV)"]
  T2["Tier 2: Read-Only Audit Bundle"]
  T3["Tier 3: Optional Self-Hosted Sync Server (RBAC)"]

  T1 --> T2 --> T3
```

| Tier                                           | How It Works                                                                                                                       | Governance & Roles                                                                                                                                                  | Server Required?     |
| :--------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------- |
| **Tier 1: Cloud File Sync**                    | Implement `GoogleDriveStorageBackend` / `WebDavStorageBackend` using `etag` optimistic locking + `pendingCommands` conflict merge  | File-level sharing (Treasurer = write, President/Auditor = read-only viewer via Drive/Nextcloud permissions)                                                        | No custom server     |
| **Tier 2: Signed Read-Only Snapshot**          | Export a read-only `.kmy` snapshot or printable monthly Board Packet (Treasurer's Report + Reconciliation Report + Register PDF)   | Zero write risk; easy annual archive for auditors                                                                                                                   | None                 |
| **Tier 3: Self-Hosted Sync Server (Optional)** | Small server persisting `ResolvedLedgerCommand` append-only log per book with authenticated user identity (`actorId`, `timestamp`) | Full RBAC (`treasurer`, `financial-secretary`, `auditor-readonly`, `president-readonly`), immutable audit log, and clean annual board handoff without passing files | Optional self-hosted |

---

### 3.9 Durability, Backup & Data-Loss Prevention

For a PTA or nonprofit, losing a fiscal year's books—due to a failed volunteer laptop, cleared browser storage, Safari's 7-day `IndexedDB` eviction, or mid-year officer turnover—creates a serious audit and IRS 990-EZ compliance failure. A local-first architecture is only viable for an organization if **browser `IndexedDB` is treated strictly as an offline cache, never as the sole copy**.

#### Failure Modes to Eliminate

1. **Browser storage eviction:** Request `navigator.storage.persist()` on startup, and surface a persistent topbar status indicator (`Local only — not backed up` vs. `Synced to Shared Drive · 2m ago`) whenever edits exist only in browser storage.
2. **Single-laptop bus factor & officer turnover:** Store the live `.kmy` book in an **organization-owned** durable location (not a volunteer's personal disk or personal account) so the President and Auditor always retain access.
3. **Silent overwrites:** Rely on `StorageBackend` `etag` / revision checks + `LedgerSessionStore`'s `pendingCommands` conflict-merge replay so concurrent edits never silently clobber one another.
4. **Accidental destructive edits:** Maintain immutable point-in-time snapshots so any bad edit or deleted reconciliation can be recovered even weeks later.

#### Progressive Backup & Sync Options

| Option                                                    | Durable Backing Store                                                                                                                                    | Versioning & Audit Recovery                                                                                             | Operational Overhead                                     |
| :-------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| **A. Org Shared Cloud Drive (Recommended for most PTAs)** | `GoogleDriveStorageBackend` / `OneDriveStorageBackend` targeting a PTA-owned Shared Drive (e.g., free Google Workspace for Nonprofits)                   | Auto-save on idle; Drive keeps 30–100+ revisions and supports `keepForever` pins on every completed Bank Reconciliation | **Zero custom servers**                                  |
| **B. Private Git Repo (`GitHubStorageBackend`)**          | Uncompressed deterministic `.xml` stored in a private PTA GitHub/GitLab repository                                                                       | Every save creates an attributed commit with exact line-by-line XML diffs and infinite rollback                         | **Zero custom servers** (best for tech-savvy treasurers) |
| **C. Command-Log Sync Server**                            | Append-only `ResolvedLedgerCommand` log (`seq`, `actorId`, `timestamp`) + periodic `.kmy` snapshots in versioned object storage (R2/S3 with Object Lock) | Immediate per-transaction replication, immutable per-user audit trail, and true RBAC                                    | Low (Cloudflare Workers + D1/R2 or self-hosted SQLite)   |

#### Defense-in-Depth Safeguards (All Modes)

- **Automatic Milestone Snapshots:** Whenever `finish-reconciliation` or `close-fiscal-year` completes, automatically write an immutable timestamped archive (e.g. `backups/2026-10-30-reconciled.kmy` in the connected Shared Drive folder or backup store) so audited checkpoints can never be overwritten.
- **Rolling Local Backup Copies:** Maintain a ring buffer of recent valid `.kmy` snapshots in a separate backup folder/store before writing a new save so a mid-write crash cannot corrupt the last good book.
- **Unbacked-Changes Guard:** Warn on tab close (`beforeunload`) and in the topbar whenever `hasUnsavedFileChanges` is true and no durable `StorageBackend` sync has succeeded.

---

## 4. Recommended Phased Roadmap

1. **Phase 1 — Budgets & Board Print Polish (High value for both personal & PTA users):**
   - Native `<BUDGETS>` codec in `@twinentry/kmy`, `Budget` state & commands in `@twinentry/core`, Budget editor UI, **Budget vs. Actual** report, optional Organization Name / Signature Lines print settings, and `navigator.storage.persist()` + durable-backup status indicator.
2. **Phase 2 — Migration, Bookkeeping & Import Ergonomics:**
   - **myPTEZ Excel (`.xlsx` / HTML-`.xls` / `.csv`) Migration Importer** with dry-run balance verification, audit-safe `void-transaction` (in-place `$0.00` for uncleared, reversing entry for reconciled), **Batch Deposit Slip** builder, and client-side **CSV / OFX / QFX** bank importer with `bankId` deduplication.
3. **Phase 3 — Nonprofit / PTA Reporting & Check Printing:**
   - **Treasurer's Report**, **Financial Secretary's Report**, **Fundraiser Net Profit** report, **Form 990-EZ / CA 199** category tax mapping + balance checks, and calibrated `@media print` **Check Stock Printing**.
4. **Phase 4 — Durability, Fiscal Close & Multi-User Collaboration:**
   - **Org Shared Drive `StorageBackend`** (Google Drive / OneDrive / WebDAV) with auto-save and automatic milestone reconciliation snapshots, **Fiscal Year Soft Lock** (`frozen` splits + `lockDate`) and Hard Rollover wizard, and (if needed) an optional **Command-Log RBAC Sync Server** or `GitHubStorageBackend`.
