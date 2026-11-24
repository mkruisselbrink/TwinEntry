# AGENTS.md — `apps/web` (`twin-entry-web`)

App-specific storage contracts, URL routing rules, and E2E/screenshot invariants for the TwinEntry web application.

## Storage & Privacy Contracts

- **URL Parameters (`src/state/workspace-state.ts`):**
  - `view` (`home` | `ledgers` | `accounts` | `institutions` | `scheduled` | `categories` | `payees` | `tags` | `investments` | `prices` | `reports`)
  - `acct` (opaque account ID, e.g. `A000001`)
  - `demoDate` (`YYYY-MM-DD` optional deterministic clock override for E2E & screenshot scenes)
  - Never place financial amounts, payee names, or memos in URL parameters.
- **`localStorage` Workspace Key:** `'twin-entry:workspace:v1'` (non-sensitive UI layout state: open account tabs, split-pane account ID, collapsed nav rail).
- **`IndexedDB` Database:** `'twin-entry-db'` (`version: 1`, stores: `'sessions'`, `'file-handles'`).
