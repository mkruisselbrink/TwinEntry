# `@twinentry/core`

Zero-DOM double-entry accounting engine (`"lib": ["es2022"]`), exact `BigInt` rational arithmetic (`num/denom`), civil `YYYY-MM-DD` schedule recurrence, float-free loan amortization solver, portfolio holdings, financial reports, `WeakMap`-memoized `LedgerIndex`, and deterministic command-sourced reducers (`LedgerCommandInput` → `ResolvedLedgerCommand`).

## Module Layout

- `src/rational.ts` — Canonical `Rational` (`gcdBigInt`, `powRational`), European/US amount expression parser (`parseAmountExpression`), and `CurrencyFormatSpec`-aware `formatMoney`.
- `src/calendar.ts` & `src/schedule-recurrence.ts` — Civil `YYYY-MM-DD` calendar math (`addDaysIso`, `addMonthsIso`, `advanceScheduleDate`, `adjustForWeekend`, and `getScheduleOccurrencesInRange` across all KMyMoney schedule frequencies including `every-half-month` and `every-thirty-days`).
- `src/entities.ts`, `src/defaults.ts`, `src/lookup.ts`, `src/index-cache.ts` — Normalized `LedgerState` domain types and O(1) `WeakMap<LedgerState, LedgerIndex>` secondary indexes.
- `src/prices.ts`, `src/balances.ts`, `src/register.ts`, `src/autofill.ts`, `src/payee-matching.ts`, `src/transaction-draft.ts` — Historical `asOfDate`-bounded FX lookup (with explicit `unpricedAccountIds` tracking), running register balances, payee autofill, KMyMoney `<PAYEE>` import-rule matching (`matchPayeeForImportedText`), and split-metadata-preserving transaction draft builder.
- `src/schedules.ts`, `src/loans.ts`, `src/investments.ts`, `src/budgets.ts`, `src/transaction-filter.ts`, `src/reports.ts`, `src/consistency.ts` (`src/consistency/`) — Overdue/upcoming schedule scanner, `BigInt` binary-search + `powRational` loan annuity solver, FIFO/average-cost investment holdings & tax lots, 12-month budgets, 8-dimension transaction filter & itemized reports, Net Worth / Income-Expense / Category / Tag reports, and book consistency auditing (`checkLedgerConsistency` + `buildConsistencyRepairCommand`).
- `src/commands/` — Pure separation between caller intent (`LedgerCommandInput`, including atomic `record-investment-trade`, `create-amortized-loan`, `import-prices`, and `batch`) and deterministic pre-resolved events (`ResolvedLedgerCommand`, `normalizeLedgerCommand`, `applyResolvedLedgerCommand`).
