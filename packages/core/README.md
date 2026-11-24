# `@twinentry/core`

Zero-DOM double-entry accounting engine, exact `BigInt` rational arithmetic (`num/denom`), civil `YYYY-MM-DD` schedule recurrence, loan amortization solver, portfolio holdings, financial reports, and JSON-serializable `LedgerCommand` reducers.

## Key Invariants

- **Zero Floating-Point Money Math:** All monetary values, share quantities, and commodity exchange rates are exact `Rational` (`{ readonly num: bigint; readonly denom: bigint }`) fractions canonicalized via `gcdBigInt` (`denom > 0n`).
- **Balanced Double-Entry Splits:** `validateTransactionSplits` enforces $\sum \text{split.value} = 0$ in the transaction's commodity, with the sole KMyMoney-compatible exception of single-split `split-shares` stock-split ratio entries.
- **Command-Sourced Mutations:** Every domain mutation is expressed as a pure `LedgerCommand` applied via `applyLedgerCommand(state, command)`.
