# AGENTS.md — `TwinEntry` Workspace Guide

Operational rules and invariants for coding agents working in `TwinEntry`. Read the relevant `packages/<pkg>/README.md` and `docs/architecture/` guides before modifying domain or UI code.

## Commands

- **Typecheck all workspaces, tools & docs:** `npm run typecheck`
- **Lint & architectural checks:** `npm run lint`
- **Check / apply Prettier formatting:** `npm run format:check` / `npm run format`
- **Run all unit, integration & docs-integrity tests:** `npm test`
- **Run a single workspace project's tests:** `npx vitest run --project <name>` (`@twinentry/core`, `@twinentry/kmy`, `@twinentry/state`, `@twinentry/ui`, `@twinentry/charts`, `twin-entry-web`, `docs`)
- **Build production PWA bundle (`app/dist/`):** `npm run build`
- **Run Playwright E2E suites:** `npm run test:e2e` (`http://localhost:5173`)
- **Verify lossless `.kmy` round-tripping locally:** `npm run verify:kmy -- <path-to-file.kmy>`
- **Regenerate all Retina documentation & PWA screenshots:** `npm run docs:screenshots`

## Strict Package Dependency DAG

Imports must flow strictly top-down with **zero circular dependencies** and **`lit` + `stagebus` (Generic Web Foundation subpaths only — never audio/live-sound subpaths) as the sole runtime third-party dependencies**:

1. **Zero-DOM / Worker & Node-Safe Core (`0` `lit` or browser DOM dependencies):**
   - `@twinentry/core` (`0` dependencies; `"lib": ["es2022"]`)
   - `@twinentry/kmy` (depends only on `@twinentry/core`; `"lib": ["es2022"]`)
   - `@twinentry/state` (depends only on `@twinentry/core` and `stagebus/state|utils`; `"lib": ["es2022"]`; `IndexedDB` must preserve `'memory'` fallback for Node tests)
2. **Browser Rendering & UI Layer (`lit` dependency):**
   - `@twinentry/ui` (depends on `lit`, `@twinentry/core`, and `stagebus/ui|utils`)
   - `@twinentry/charts` (depends on `lit`, `@twinentry/core`, `@twinentry/ui`)
3. **Applications & Tooling (`app/`, `tools/`, `docs/`):**
   - Never import from `app/`, `tools/*`, or `docs/*` back into `packages/*`.

## Core Accounting, Sync & UI Guardrails

- **Exact `Rational` Math Only:** Never use IEEE-754 `number` for account balances, split sums, share counts, or currency conversions. Use `Rational` (`{ readonly num: bigint; readonly denom: bigint }`) from `@twinentry/core`; reserve `rationalToApproxNumber` strictly for chart pixel scaling.
- **Lossless `.kmy` Round-Trip Contract:** Unknown top-level XML blocks, unknown attributes, and untouched `<KEYVALUEPAIRS>` must be preserved in `kmyMeta` / `fileMeta.passthroughBlocks` so round-tripping between TwinEntry and desktop KMyMoney never strips user data.
- **Command-Sourced Mutations (`LedgerCommandInput` → `ResolvedLedgerCommand`) & Pluggable `StorageBackend`:** Route every domain mutation through `LedgerSessionStore.dispatch(command)` (`normalizeLedgerCommand` + `applyResolvedLedgerCommand`) and file I/O through `StorageBackend` so undo/redo, offline `pendingCommands` conflict replay, future cloud file sync (Google Drive / WebDAV), and future multi-client sync servers work seamlessly.
- **Privacy-Safe URL & Storage State:** Never serialize account names, payee names, memos, or monetary amounts into URL query parameters (`?view=...&acct=A000001` opaque IDs only).
- **Direct TypeScript Source Exports:** Every `@twinentry/*` package points its `exports` directly at `./src/index.ts` (resolved by Vite, Vitest, and `tsc --noEmit` with zero intermediate build steps). Use `.js` extensions on relative intra-package imports (`import { ... } from './rational.js'`) and bare workspace specifiers (`@twinentry/core`) across packages.
- **Shared Domain UI Primitives (`@twinentry/ui`):** Always reuse shared components from `@twinentry/ui` (e.g., `<te-modal>`, `<te-account-picker>`, `<te-payee-picker>`, `TeComboboxBase`) instead of writing ad-hoc inline `<select>`, `<datalist>`, or modal markup in `app/src/features/`, `app/src/shell/`, or `app/src/shared/`. Whenever a domain control is needed in a second view or upgraded in one dialog, extract/extend a shared primitive in `@twinentry/ui` and migrate all sibling call sites in the same pass.
- **Light + Dark Theme & Shadow-DOM Styling:** Declare `<meta name="color-scheme" content="light dark">` + `:root { color-scheme: light dark }`, use `light-dark()` custom property tokens, set `font-variant-numeric: tabular-nums` on all monetary/numeric columns, set `font: inherit; color: inherit` on native controls inside Shadow DOM, and never use `:host-context()`.
- **Browser Support:** Target modern evergreen desktop/tablet browsers (`Baseline 2025+`). Allow Newly Available web platform features (`<dialog closedby>`, Popover API, `light-dark()`, `FileSystemFileHandle`) with lightweight inline fallbacks (`<= 20` lines) and zero UI polyfill dependencies.
- **Documentation, Tutorials & Visual Screenshot Verification:** Whenever implementing a new user-facing feature, workspace, or dialog, update `app/docs/user-guide.md` and `docs/tutorials/` with step-by-step instructions and `<!-- screenshot -->` specs (including key modals/dialogs, not only top-level views), regenerate screenshots (`npm run docs:screenshots`), and visually inspect every newly added or changed PNG before committing.
- **Compact SPDX Headers (`GPL-3.0-or-later`) & Doc Comments:** Start every `.ts`/`.js` source file with:
  ```ts
  // Copyright (C) 2026 TwinEntry Contributors
  // SPDX-License-Identifier: GPL-3.0-or-later
  ```
  If porting any reference logic from KMyMoney, verify the source file carries `GPL-2.0-or-later` (not `GPL-2.0-only`) and include an attribution line. Give every non-test source file a brief top-of-file summary comment, and add a concise JSDoc comment to every class and exported symbol (functions, interfaces, types, constants).
- **Small, Domain-Named Modules (`<= ~400` LOC Target / `500` LOC ESLint Cap):**
  - Keep every non-test, non-fixture source file in `packages/*/src/` and `app/src/` focused on a single sub-domain or component (`<= ~400` lines target; enforced by ESLint `max-lines: 500` excluding blank lines and comments).
  - **Never reformat, compress, inline, or line-golf code** (e.g., collapsing readable multi-line expressions or removing clarity) just to squeeze a file under the `500`-LOC cap — treat approaching the limit (`~450`+ LOC) as a structural signal to split by logical responsibility.
  - Name every extracted module by its **logical domain responsibility** (e.g., `src/commands/`, `src/consistency/`, `book-io-controller.ts`, `drive-sync-controller.ts`) — never by arbitrary numbers, milestone/phase labels, or banned grab-bag suffixes (`*-helpers.*`, `*-utils.*`, `*-sections.*`).
  - Extract Shadow DOM CSS into companion `*.css.ts` modules. When a UI component approaches the `500`-LOC cap, split by extracting a **child custom element** (owning its own state) or a **Lit `ReactiveController`**; when a shell/domain controller approaches the cap, compose focused sibling sub-controllers — **never** a render function with a `>10`-field props bag or a grab-bag `*-helpers.ts` / `*-sections.ts` file.
- **Google TypeScript Style Guide & Lit Carve-Outs:** Follow Google TS Style (enforced by `.prettierrc.json` and `eslint.config.js`) with two deliberate Lit Web Component carve-outs: (1) `@customElement`, `@property`, `@state`, and `@query` decorators are permitted (`experimentalDecorators: true`), and (2) `useDefineForClassFields: false` is retained for Lit reactive property semantics.

## Future Feature Working Agreement

Apply this 6-part workflow on every new feature so domain correctness, commit quality, and roadmap docs stay clean as the codebase grows:

1. **Short Contract Before Code:** Before writing code for any non-trivial feature, align on (a) the exact domain data model & invariants, (b) the upstream KMyMoney XML/KVP schema verified directly against `KDE/kmymoney` source (never from memory), and (c) every existing sibling view, reducer, and delete/merge path affected.
2. **"Core First, UI Thin" Boundary:** Put every calculation, filter, date rule, CSV builder, and multi-entity mutation in `@twinentry/core` with unit tests _before_ authoring any Lit component. Keep both core domain modules and UI views/dialogs small (`<= ~400` LOC target, `500` non-blank/non-comment LOC ESLint cap) that each own one clear responsibility.
3. **Rule of Two & Sibling Sweep:** The second time a control, modal pattern, or action appears, extract or extend a shared primitive in `@twinentry/ui` immediately and migrate all sibling call sites in the same pass. When adding an enum value or entity type, grep all switch/reducer/delete sites so no sibling is left behind.
4. **Automate Invariants Instead of Relying on Memory:** Keep `npm run lint`, `npm run format:check`, `npm run typecheck`, and `docs-integrity.test.ts` green on every milestone so dependency DAG leaks, UTC date drift, `:host-context()`, missing SPDX headers, and stale screenshot specs are caught mechanically.
5. **Definition of Done + Periodic Stabilization:** Close every feature milestone with (a) happy-path and edge-case/round-trip unit tests (including delete, undo, foreign-currency, and empty-input paths), (b) Playwright E2E coverage, and (c) updated docs with visually inspected screenshots. Schedule a short review/cleanup pass every 2–3 major features.
6. **Fresh-Context Subagent Review per Commit & Living Roadmap Sync:**
   - **Review Every Commit:** After creating _every_ local git commit (source, tests, screenshot assets, or user-facing docs—skipping standalone roadmap/parity design-doc updates under `docs/design/*.md`), write `git show <sha>` to `<appDataDir>/brain/<conversation-id>/scratch/commit-<sha>.patch` (or `git show --stat <sha>` + changed `.png` paths for binary screenshot commits) and launch a fresh, minimal-context read-only reviewer subagent (`define_subagent` with `EnableWriteTools: false` + a new `invoke_subagent` call per commit; note `EnableWriteTools: false` has `read_file`/search tools but not `run_command`) to audit the `.patch` and surrounding files against `AGENTS.md` and `app/AGENTS.md` invariants, accounting/codec edge cases, Undo/Redo safety, and WAI-ARIA/Shadow-DOM rules. Resolve any `CHANGES_REQUESTED` findings in a follow-up commit and review that commit too before concluding.
   - **Sync & Verify Roadmap Docs per Milestone:** Whenever finishing a roadmap milestone, update `docs/design/roadmap.md` alongside `docs/design/kmymoney-feature-parity.md` and `docs/design/myptez-feature-parity.md` to reflect the shipped state, and run `npx vitest run --project docs` to verify all links, `#heading` anchors, GFM tables, and Mermaid diagrams.
