# 01. Monorepo Architecture & `@twinentry/*` Package Boundaries

`TwinEntry` is a TypeScript + Vite + Lit 3 npm workspaces monorepo (`GPL-3.0-or-later`) with **`lit` as its sole runtime third-party dependency**. All domain math, KMyMoney `.kmy` XML/gzip serialization, persistence, and sync primitives live in zero-DOM workspace packages so they execute identically in browsers, Web Workers, Service Workers, Node CLI tools (`tools/verify-kmy.ts`), and Vitest suites.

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
  STATE["@twinentry/state — ReactiveUndoStore, Command Journal, IDB & StorageBackend"]
  PWA["@twinentry/pwa — Offline Service Worker Core & Vite Plugin"]

  WEB --> CHARTS
  WEB --> UI
  WEB --> KMY
  WEB --> CORE
  WEB --> STATE
  WEB --> PWA

  CHARTS --> UI
  CHARTS --> CORE
  UI --> CORE
  KMY --> CORE
  STATE --> CORE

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
| **`@twinentry/state`**  | [`packages/state`](../../packages/state/README.md)   | 60-step `ReactiveUndoStore` with `txKey` coalescing, strict-durability `IdbRepository`, `LedgerSessionStore` (`pendingCommands` offline mutation journal + conflict replay), and pluggable `StorageBackend` (`LocalFileHandleBackend`, `ManualFileBackend`, and future cloud/server backends).       |
| **`@twinentry/pwa`**    | [`packages/pwa`](../../packages/pwa/README.md)       | `@twinentry/pwa/client` (`registerOfflineServiceWorker`, `observeWindowControlsOverlay`), `@twinentry/pwa/sw` (Network-First + offline precache fallback), and `@twinentry/pwa/vite` (`twinEntryPwaPlugin`).                                                                                         |
| **`@twinentry/ui`**     | [`packages/ui`](../../packages/ui/README.md)         | Dual Light/Dark `light-dark()` CSS tokens, tabular numeric styles, `<te-modal>`, `<te-toast>`, virtualized register primitives, and Shadow-DOM-aware `dispatchKeyboardShortcut`.                                                                                                                     |
| **`@twinentry/charts`** | [`packages/charts`](../../packages/charts/README.md) | Responsive SVG & HTML financial charts (line, grouped/stacked bar, pie/ring) with hover readouts and click-to-drilldown events.                                                                                                                                                                      |
