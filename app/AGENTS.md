# AGENTS.md — `app` (`twin-entry-web`)

App-specific storage contracts, URL routing rules, component architecture, and E2E/screenshot invariants for the TwinEntry web application.

## Architecture & Decomposition

- **`src/te-app.ts`:** Top-level application shell delegating file/IDB persistence to `src/controllers/file-persistence-controller.ts` (`FilePersistenceController`) and UI chrome to `src/components/` (`<te-topbar>`, `<te-nav-rail>`, `<te-quick-switcher>`, `<te-find-transactions-dialog>`, `<te-consistency-check-dialog>`, `<te-statement-import-dialog>`, `<te-conflict-dialog>`, `<te-confirm-dialog>`, `<te-upcoming-occurrences>`).
- **Views (`src/views/`):** Focused view components (`home-view.ts`, `ledger-pane.ts` + `ledger/`, `schedules-view.ts` + `schedules/`, `investments-view.ts` + `investments/`, `prices-view.ts`, `budgets-view.ts` + `budgets/`, `entities/` (`te-accounts-view.ts`, `te-categories-view.ts`, `te-institutions-view.ts`, `te-payees-view.ts`, `te-tags-view.ts`, `te-account-dialog.ts`, `te-category-dialog.ts`, `te-institution-dialog.ts`, `te-entity-transactions-table.ts`), `reports-view.ts` + `reports/`) emitting synchronous `ledger-command` events via `src/state/command-event.ts` (`emitLedgerCommand`). Keep views and dialogs under `~400` LOC (`500` non-blank/non-comment LOC ESLint cap) by extracting `.css.ts` stylesheets and splitting approaching-`500`-LOC UI components into a **child custom element** (owning its own state) or a **Lit `ReactiveController`** — **never** a render function with a `>10`-field props bag or a grab-bag `*-helpers.ts` / `*-sections.ts` file.

## Storage & Privacy Contracts

- **URL Parameters (`src/state/workspace-state.ts`, `src/state/url-search-sync.ts`):**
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
