# TwinEntry

Client-only, offline-capable double-entry personal finance web application (`GPL-3.0-or-later`) with lossless **KMyMoney (`.kmy` / `.xml`)** round-trip compatibility.

## Highlights

- **100% Client-Side Privacy:** Financial data stays in your browser (`IndexedDB`) and local `.kmy` files (`FileSystemFileHandle` save-in-place on Chromium, Import/Export fallback everywhere else) with zero required backend server.
- **Lossless KMyMoney Coexistence:** Exact `BigInt` rational fractions (`num/denom`), unified multi-currency & security splits, dialect-preserving KMyMoney 5.x XML/gzip serialization, and opaque `kmyMeta` passthrough keep unimplemented XML sections and `<KEYVALUEPAIRS>` intact across round-trips.
- **Welcome Screen & Local File Workflows:** On first launch, choose **Open `.kmy` / `.xml` File…**, **Create Blank Book**, or **Explore Demo Book** (or append `?demo=1` to jump directly into the Household Demo Ledger).
- **Desktop-First Keyboard Register:** KMyMoney-style **Home Dashboard**, collapsible navigation rail, multi-tab & 2-pane split virtualized ledgers, modal transaction entry with payee autofill & searchable comboboxes, multi-line split editing, statement reconciliation, scheduled transactions, amortized loans, annual/monthly budgets, streamlined investment workflows with optional Finnhub quotes, and drilldown financial reports.
- **Future Sync Ready:** Pluggable `StorageBackend` (`etag` optimistic locking) + pure command-sourced `LedgerCommand` mutations leave both cloud single-file sync (Google Drive / WebDAV) and custom multi-client sync servers open.

## Workspace Packages (`@twinentry/*`)

| Package                                                              | Responsibility                                                                                                                                            |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/core`](packages/core/README.md) (`@twinentry/core`)       | Zero-DOM `BigInt` rational math, civil `YYYY-MM-DD` calendar, normalized `LedgerState`, `LedgerCommand` reducers, balances, schedules, loans, and reports |
| [`packages/kmy`](packages/kmy/README.md) (`@twinentry/kmy`)          | Zero-DOM lossless KMyMoney 5.x `.kmy` (gzip) / `.xml` codec with `kmyMeta` passthrough                                                                    |
| [`packages/state`](packages/state/README.md) (`@twinentry/state`)    | `ReactiveUndoStore`, `IdbRepository`, `LedgerSessionStore` (`pendingCommands` conflict replay), and pluggable `StorageBackend`                            |
| [`packages/pwa`](packages/pwa/README.md) (`@twinentry/pwa`)          | Offline Network-First Service Worker, `window-controls-overlay` observer, and Vite precache build plugin                                                  |
| [`packages/ui`](packages/ui/README.md) (`@twinentry/ui`)             | Light/Dark `light-dark()` CSS tokens, virtualized ledger register, modal/popover primitives, and Shadow-DOM shortcut router                               |
| [`packages/charts`](packages/charts/README.md) (`@twinentry/charts`) | Interactive SVG & HTML financial charts (line, grouped/stacked bars, pie/ring) with click-to-drilldown                                                    |

## Quickstart

```bash
npm install

# Run development server (http://localhost:5173)
npm run dev

# Typecheck, unit/integration/docs tests, production build & Playwright E2E
npm run typecheck
npm test
npm run build
npm run test:e2e

# Verify lossless round-trip on any local KMyMoney file (zero network / zero browser upload)
npm run verify:kmy -- /path/to/finances.kmy
```

### Static & Subpath Hosting (GitHub Pages)

`npm run build` emits a self-contained static PWA in `app/dist/` using relative `./` asset URLs by default (or an explicit subpath via `TE_BASE_PATH=/TwinEntry/ npm run build`). Pushing `main` to GitHub automatically builds and deploys `app/dist/` via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) once **Settings → Pages → Source** is set to **GitHub Actions**.

## Documentation

- **End-User Reference & Tutorials:**
  - [TwinEntry End-User Reference Guide](app/docs/user-guide.md)
  - [Step-by-Step Tutorial Series (`docs/tutorials/`)](docs/tutorials/README.md)
- **Developer Architecture:**
  - [01. Monorepo & Package Boundaries](docs/architecture/01-monorepo-and-packages.md)
  - [02. Exact Rational Math & Lossless `.kmy` Codec](docs/architecture/02-rational-math-and-kmy-codec.md)
  - [03. Command-Sourced Store & Pluggable Sync Backends](docs/architecture/03-command-store-and-sync-backends.md)
  - [04. Light/Dark Design Tokens, Virtualized Register & Overlays](docs/architecture/04-ui-tokens-and-virtual-ledger.md)
- **Roadmap & Feature Parity Designs:**
  - [Prioritized Feature Roadmap](docs/design/roadmap.md)
  - [KMyMoney 5.x Feature Parity Design](docs/design/kmymoney-feature-parity.md)
  - [myPTEZ / PTA Feature Parity Design](docs/design/myptez-feature-parity.md)
- **Agent Operational Rules:**
  - [AGENTS.md](AGENTS.md) and [app/AGENTS.md](app/AGENTS.md)
