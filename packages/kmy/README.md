# `@twinentry/kmy`

Zero-DOM lossless KMyMoney 5.x `.kmy` (gzip-compressed XML) and `.xml` parser and dialect-preserving serializer (`kmy-5.1-upper` and `kmy-5.2-lower`), retaining unknown XML blocks, duplicate passthrough sections, attributes, `<!DOCTYPE>` presence/absence, XML character encodings, and `<KEYVALUEPAIRS>` via `kmyMeta`.

## Subpath Exports

- `@twinentry/kmy` (`./src/index.ts`) — Production XML AST (`xml-ast.ts`), gzip stream codec (`gzip.ts`), KMyMoney enum tables (`enums.ts`), section parsers/serializers (`sections/`), and document codec (`document.ts`, `bytes.ts`).
- `@twinentry/kmy/fixtures` (`./src/fixtures/demo-ledger.ts`) — Deterministic Maple Household sample ledger (`createHouseholdDemoLedger`).
- `@twinentry/kmy/testing` (`./src/testing/diff.ts`) — Unbounded recursive XML AST structural & text-node comparator (`diffXmlElements`) for round-trip verification (`npm run verify:kmy`).
