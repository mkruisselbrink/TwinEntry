# 01. Monorepo Architecture & `@twinentry/*` Package Boundaries

`TwinEntry` is a TypeScript + Vite + Lit 3 npm workspaces monorepo (`GPL-3.0-or-later`) with **`lit` and `stagebus` (Generic Web Foundation subpaths only) as its sole runtime third-party dependencies**. All domain math, KMyMoney `.kmy` XML/gzip serialization, persistence, and sync primitives live in zero-DOM workspace packages so they execute identically in browsers, Web Workers, Service Workers, Node CLI tools (`tools/verify-kmy.ts`), and Vitest suites.

---

## 1. Layered Package Dependency Graph

Dependencies flow strictly downward with zero circular references:

```mermaid
graph TD
  WEB["app — TwinEntry PWA Shell, Home Dash & Views"]
  CLI["tools/verify-kmy.ts — Local Node Round-Trip Verifier"]
  DOCS["docs/ — Architecture, Tutorials, Integrity Suite & Screenshot Generator"]

  CHARTS["@twinentry/charts — Interactive SVG & HTML Financial Charts"]
  UI["@twinentry/ui — Light/Dark Tokens, Virtualized Register & Overlays"]

  KMY["@twinentry/kmy — Lossless KMyMoney 5.x XML/Gzip Codec"]
  CORE["@twinentry/core — Rational Math, LedgerState, LedgerCommands & Reports"]
  STATE["@twinentry/state — Command Journal, StorageBackend & stagebus/state"]
  SBUS["stagebus — Generic Web Foundation (pwa, state, ui, utils, doc-tools, eslint)"]

  WEB --> CHARTS
  WEB --> UI
  WEB --> KMY
  WEB --> CORE
  WEB --> STATE
  WEB --> SBUS

  CHARTS --> UI
  CHARTS --> CORE
  UI --> CORE
  UI --> SBUS
  KMY --> CORE
  STATE --> CORE
  STATE --> SBUS

  CLI --> KMY
  CLI --> CORE
  DOCS --> WEB
```

---

## 2. Package Responsibilities

| Package                 | Directory                                            | Core Exports & Invariants                                                                                                                                                                                                                                                                            |
| :---------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`@twinentry/core`**   | [`packages/core`](../../packages/core/README.md)     | `BigInt` exact `Rational` (`num/denom`) arithmetic & inline expression parser, civil `YYYY-MM-DD` date & KMyMoney schedule recurrence rules, normalized `LedgerState`, pure `LedgerCommand` reducers, balance & stock-split calculators, loan amortization solver, and financial report aggregators. |
| **`@twinentry/kmy`**    | [`packages/kmy`](../../packages/kmy/README.md)       | Zero-dependency gzip stream auto-detection + custom lossless XML AST tokenizer/serializer supporting KMyMoney 5.1 uppercase and 5.2 lowercase dialects while preserving untouched XML sections and `<KEYVALUEPAIRS>` in `kmyMeta`.                                                                   |
| **`@twinentry/state`**  | [`packages/state`](../../packages/state/README.md)   | `LedgerSessionStore` (`pendingCommands` offline mutation journal + conflict replay), pluggable `StorageBackend` (`LocalFileHandleBackend`, `ManualFileBackend`, and future cloud/server backends), and re-exports of `ReactiveUndoStore` + strict-durability `IdbRepository` from `stagebus/state`.  |
| **`@twinentry/ui`**     | [`packages/ui`](../../packages/ui/README.md)         | Dual Light/Dark `light-dark()` CSS tokens, tabular numeric styles, domain pickers, virtualized register primitives, and thin wrappers over `stagebus/ui` (`<te-modal>`, `<te-toast>`, `dispatchKeyboardShortcut`).                                                                                   |
| **`@twinentry/charts`** | [`packages/charts`](../../packages/charts/README.md) | Responsive SVG & HTML financial charts (line, grouped/stacked bar, pie/ring) with hover readouts and click-to-drilldown events.                                                                                                                                                                      |
