# 03. Command-Sourced Store & Pluggable Sync Backends

While TwinEntry operates 100% locally in the browser with zero required backend server, [`@twinentry/state`](../../packages/state/README.md) (`"lib": ["es2022"]`, zero DOM dependencies) separates **resolved domain command history** from **byte-level and command-level storage backends** so both single-file cloud sync (Google Drive / WebDAV) and custom multi-client servers remain cleanly open.

---

## 1. Intent vs. Resolved Events (`LedgerSessionStore`)

Every user action dispatches a `LedgerCommandInput` (`upsert-transaction`, `record-investment-trade`, `create-amortized-loan`, `import-prices`, `set-split-reconcile-state`, `finish-reconciliation`, `enter-schedule-occurrence`, `merge-payees`, etc.) which `normalizeLedgerCommand` resolves once at dispatch time into a deterministic, clock- and RNG-free `ResolvedLedgerCommand`:

- **Encapsulated 60-Deep Undo/Redo:** `LedgerSessionStore` encapsulates `ReactiveUndoStore` privately so `undo()` and `redo()` stay strictly synchronized with `pendingCommands` (emitting a deterministic `computeStateDeltaCommand` if the user undoes across a `markSynced` boundary).
- **Multi-Tab Crash-Safe Working Ledgers (`stagebus/session` + `IdbDraftStore` & `InMemorySnapshotRepository`):** `DocumentSessionManager` coordinates per-tab `?doc=<uuid>` sessions over `twin-entry-db` v2 (`'drafts'` and `'assets'`, with one-time idempotent migration from legacy v1 `'sessions'` / `'file-handles'` normalizing `mtime:` etags to `etag:`), non-blocking Web Locks, `BroadcastChannel` presence/takeover, 400 ms debounced IDB autosave, and `createOpaqueEtagRevisionStrategy()`. Queued `pendingCommands: ResolvedLedgerCommand[]` (`BigInt` rationals encoded losslessly via `serializeWithRationals`) are persisted atomically inside `draft.appState` (`LedgerDraftExtras`), and `onDocumentReplaced` keeps `LedgerSessionStore`'s `ReactiveUndoStore` strictly synchronized across opens, reloads, takeovers, and conflict merges. Demo sessions (`?demoDate=...`) inject `InMemorySnapshotRepository` and an isolated no-op environment so automated previews never touch real IndexedDB drafts.
- **Deterministic Conflict Replay (`replayPendingOntoRemote` + `<sbus-session-conflict-dialog>`):** If an external tool (desktop KMyMoney or another device via cloud drive) updates the base `.kmy` file while local edits are queued, `createOpaqueEtagRevisionStrategy()` detects the revision change without hashing full gzipped archives and opens `<sbus-session-conflict-dialog entity-label="ledger">`. Choosing the slotted **Merge Local Edits onto Disk File** action lazily decodes the latest disk file, replays `pendingCommands` deterministically on top, and persists the merged result via `resolveExternalConflictWithDocument(...)`, surfacing any rejected commands in `failedReplayCommands`.

---

## 2. Pluggable `StorageBackend` & `CommandSyncBackend` Contracts

```mermaid
graph TD
  STORE["LedgerSessionStore (Encapsulated Undo + pendingCommands)"]
  IFACE["StorageBackend Interface (load / save / expectedRevision / hasPermission / acquireLease)"]
  CMD_IFACE["CommandSyncBackend Interface (pushCommands / pullCommands)"]
  FS["LocalFileHandleBackend (Chromium FileSystemFileHandle)"]
  MANUAL["ManualFileBackend (Import / Download .kmy)"]
  CLOUD["Future: GoogleDriveBackend / WebDavBackend (ETag + Lease)"]
  SRV["Future: CustomSyncServerBackend (ResolvedLedgerCommand Stream)"]

  STORE --> IFACE
  STORE --> CMD_IFACE
  IFACE --> FS
  IFACE --> MANUAL
  IFACE --> CLOUD
  CMD_IFACE --> SRV
```

- **`LocalFileHandleBackend`:** Uses Chromium's `FileSystemFileHandle` (persisted in IndexedDB `'file-handles'`) for direct `Cmd/Ctrl+S` writes back to a local `.kmy` file on disk, checking `hasPermission('read')` passively on focus and verifying `mtime`/`size` `expectedRevision` before writing so concurrent edits in desktop KMyMoney are never overwritten silently.
- **`ManualFileBackend`:** Provides explicit `.kmy` / `.xml` Import and Export (or upgrades via `showSaveFilePicker` when supported) while tracking unexported changes in `<te-topbar>` and warning on `beforeunload`.
