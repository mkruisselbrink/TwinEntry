# AGENTS.md — `app` (`twin-entry-web`)

App-specific storage contracts, URL routing rules, component architecture, and E2E/screenshot invariants for the TwinEntry web application.

## Architecture & Decomposition

- **Shell & Routing (`src/shell/`, `src/routing/`, `src/shared/`):** Top-level application shell `src/shell/te-app.ts` delegating file/IDB persistence to `src/shell/file-persistence-controller.ts` (`FilePersistenceController`), URL/layout routing & lazy view rendering to `src/routing/` (`te-workspace-outlet.ts`, `workspace-router-controller.ts`, `routes.ts`, `lazy-view-controller.ts`), global dialogs & shell chrome to `src/shell/` (`te-global-dialogs.ts`, `<te-topbar>`, `<te-nav-rail>`, `<te-welcome-screen>`, `<te-overdue-autoenter-banner>`, `<te-quick-switcher>`, `<te-conflict-dialog>`, `<sbus-confirm-dialog>`), and cross-feature dialogs/widgets to `src/shared/` (`te-loan-dialog.ts`, `te-reconciliations-dialog.ts`, `te-investment-transaction-dialog.ts`, `te-finnhub-settings-dialog.ts`, `te-upcoming-occurrences.ts`, `te-fx-conversion-bar.ts`, `styles/modal-form.css.ts`).
- **Features (`src/features/`):** Feature-sliced views and dialogs (`home/`, `ledger/`, `entities/`, `schedules/`, `investments/`, `prices/`, `budgets/`, `reports/`, `statement-import/`, `find-transactions/`, `consistency-check/`) emitting synchronous `ledger-command` events via `src/state/command-event.ts` (`emitLedgerCommand`). Keep views and dialogs under `~400` LOC (`500` non-blank/non-comment LOC ESLint cap) by extracting `.css.ts` stylesheets and splitting approaching-`500`-LOC UI components into a **child custom element** (owning its own state) or a **Lit `ReactiveController`** — **never** a render function with a `>10`-field props bag or a grab-bag `*-helpers.ts` / `*-sections.ts` file.

## Storage & Privacy Contracts

- **URL Parameters (`src/state/workspace-state.ts`, `src/routing/workspace-router-controller.ts`):**
  - `view` (`home` | `ledgers` | `accounts` | `institutions` | `scheduled` | `categories` | `payees` | `tags` | `investments` | `prices` | `budgets` | `reports`)
  - `acct` (opaque account ID, e.g. `A000001`)
  - `demoDate` (`YYYY-MM-DD` optional deterministic clock & `InMemorySnapshotRepository` override for E2E & screenshot scenes so demo sessions never overwrite real IndexedDB sessions)
  - Never place financial amounts, payee names, or memos in URL parameters.
- **`localStorage` Keys:**
  - `'twin-entry:workspace:v1'` (non-sensitive UI layout state: open account tabs, split-pane account ID, collapsed nav rail)
  - `'te:color-scheme'` (`'light'` | `'dark'`; removed when `'system'`)
  - `'twin-entry:finnhub-api-key'` (optional user-supplied Finnhub API key for client-side quote updates; never written into `.kmy` exports)
  - `'twin-entry:csv-profiles:v1'` (privacy-safe per-account CSV column index & delimiter/date-format profiles keyed by opaque `accountId`)
- **`IndexedDB` Database:** `'twin-entry-db'` (`version: 1`, stores: `'sessions'`, `'file-handles'`).

## Declarative Documentation Screenshots (`docs/scripts/`)

- Author documentation and tutorial screenshots declaratively inside `<!-- screenshot ... -->` YAML blocks directly above `![alt](./images/...)` in `app/docs/user-guide.md` and `docs/tutorials/*.md` (`id`, `book`, `view`, `account`, `theme`, `region`/`regions`, `padding`, `steps` (`<= 12` actions via `click`, `fill`, `select`, `pickAccount`, `press`), and optional Top-Layer `annotations` callouts).
- Use `npm run docs:screenshots -- --only <id>` while iterating on an individual screenshot and `npm run docs:screenshots` for a clean full regeneration. Reserve `CUSTOM_SCREENSHOT_SETUPS` in `docs/scripts/screenshot-runner.ts` strictly for scenes requiring browser-API mocks.
