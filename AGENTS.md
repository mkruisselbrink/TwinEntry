# AGENTS.md — `TwinEntry` Workspace Guide

Operational rules and invariants for coding agents working in `TwinEntry`. Read the relevant `packages/<pkg>/README.md` and `docs/architecture/` guides before modifying domain or UI code.

## Commands

- **Typecheck all workspaces, tools & docs:** `npm run typecheck`
- **Run all unit, integration & docs-integrity tests:** `npm test`
- **Run a single workspace project's tests:** `npx vitest run --project <name>` (`@twinentry/core`, `@twinentry/kmy`, `@twinentry/state`, `@twinentry/pwa`, `@twinentry/ui`, `@twinentry/charts`, `twin-entry-web`, `docs`)
- **Build production PWA bundle (`app/dist/`):** `npm run build`
- **Run Playwright E2E suites:** `npm run test:e2e` (`http://localhost:5173`)
- **Verify lossless `.kmy` round-tripping locally:** `npm run verify:kmy -- <path-to-file.kmy>`
- **Regenerate all Retina documentation & PWA screenshots:** `npm run docs:screenshots`

## Strict Package Dependency DAG

Imports must flow strictly top-down with **zero circular dependencies** and **`lit` as the sole runtime third-party dependency**:

1. **Zero-DOM / Worker & Node-Safe Core (`0` `lit` or browser DOM dependencies):**
   - `@twinentry/core` (`0` dependencies; `"lib": ["es2022"]`)
   - `@twinentry/kmy` (depends only on `@twinentry/core`; `"lib": ["es2022"]`)
   - `@twinentry/state` (depends only on `@twinentry/core`; `"lib": ["es2022"]`; `IndexedDB` must preserve `'memory'` fallback for Node tests)
   - `@twinentry/pwa` (`./client`, `./sw`, `./vite` entrypoints; `0` dependencies)
2. **Browser Rendering & UI Layer (`lit` dependency):**
   - `@twinentry/ui` (depends on `lit`, `@twinentry/core`)
   - `@twinentry/charts` (depends on `lit`, `@twinentry/core`, `@twinentry/ui`)
3. **Applications & Tooling (`app/`, `tools/`, `docs/`):**
   - Never import from `app/`, `tools/*`, or `docs/*` back into `packages/*`.

## Core Accounting, Sync & UI Guardrails

- **Exact `Rational` Math Only:** Never use IEEE-754 `number` for account balances, split sums, share counts, or currency conversions. Use `Rational` (`{ readonly num: bigint; readonly denom: bigint }`) from `@twinentry/core`; reserve `rationalToApproxNumber` strictly for chart pixel scaling.
- **Lossless `.kmy` Round-Trip Contract:** Unknown top-level XML blocks, unknown attributes, and untouched `<KEYVALUEPAIRS>` must be preserved in `kmyMeta` / `fileMeta.passthroughBlocks` so round-tripping between TwinEntry and desktop KMyMoney never strips user data.
- **Command-Sourced Mutations (`LedgerCommandInput` → `ResolvedLedgerCommand`) & Pluggable `StorageBackend`:** Route every domain mutation through `LedgerSessionStore.dispatch(command)` (`normalizeLedgerCommand` + `applyResolvedLedgerCommand`) and file I/O through `StorageBackend` so undo/redo, offline `pendingCommands` conflict replay, future cloud file sync (Google Drive / WebDAV), and future multi-client sync servers work seamlessly.
- **Privacy-Safe URL & Storage State:** Never serialize account names, payee names, memos, or monetary amounts into URL query parameters (`?view=...&acct=A000001` opaque IDs only).
- **Direct TypeScript Source Exports:** Every `@twinentry/*` package points its `exports` directly at `./src/index.ts` (resolved by Vite, Vitest, and `tsc --noEmit` with zero intermediate build steps). Use `.js` extensions on relative intra-package imports (`import { ... } from './rational.js'`) and bare workspace specifiers (`@twinentry/core`) across packages.
- **Shared Domain UI Primitives (`@twinentry/ui`):** Always reuse shared components from `@twinentry/ui` (e.g., `<te-modal>`, `<te-account-picker>`, `<te-payee-picker>`, `TeComboboxBase`) instead of writing ad-hoc inline `<select>`, `<datalist>`, or modal markup in `app/src/views/`. Whenever a domain control is needed in a second view or upgraded in one dialog, extract/extend a shared primitive in `@twinentry/ui` and migrate all sibling call sites in the same pass.
- **Light + Dark Theme & Shadow-DOM Styling:** Declare `<meta name="color-scheme" content="light dark">` + `:root { color-scheme: light dark }`, use `light-dark()` custom property tokens, set `font-variant-numeric: tabular-nums` on all monetary/numeric columns, set `font: inherit; color: inherit` on native controls inside Shadow DOM, and never use `:host-context()`.
- **Browser Support:** Target modern evergreen desktop/tablet browsers (`Baseline 2025+`). Allow Newly Available web platform features (`<dialog closedby>`, Popover API, `light-dark()`, `FileSystemFileHandle`) with lightweight inline fallbacks (`<= 20` lines) and zero UI polyfill dependencies.
- **Documentation, Tutorials & Visual Screenshot Verification:** Whenever implementing a new user-facing feature, workspace, or dialog, update `app/docs/user-guide.md` and `docs/tutorials/` with step-by-step instructions and `<!-- screenshot -->` specs (including key modals/dialogs, not only top-level views), regenerate screenshots (`npm run docs:screenshots`), and visually inspect every newly added or changed PNG before committing.
- **Compact SPDX Headers (`GPL-3.0-or-later`):** Start every `.ts`/`.js` source file with:
  ```ts
  // Copyright (C) 2026 TwinEntry Contributors
  // SPDX-License-Identifier: GPL-3.0-or-later
  ```
  If porting any reference logic from KMyMoney, verify the source file carries `GPL-2.0-or-later` (not `GPL-2.0-only`) and include an attribution line.
