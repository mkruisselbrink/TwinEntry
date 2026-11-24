# 03. Command-Sourced Store & Pluggable Sync Backends

While TwinEntry operates 100% locally in the browser with zero required backend server, [`@twinentry/state`](../../packages/state/README.md) separates **domain command history** from **byte-level storage backends** so both single-file cloud sync (Google Drive / WebDAV) and custom multi-client servers remain cleanly open.

---

## 1. Command-Sourced State (`LedgerSessionStore`)

Every user action dispatches a pure, JSON-serializable `LedgerCommand` (`upsert-transaction`, `set-split-reconcile-state`, `finish-reconciliation`, `enter-schedule-occurrence`, `merge-payees`, etc.):

- **60-Deep Undo/Redo (`ReactiveUndoStore`):** Immutable structural sharing keeps 60 undo snapshots over 50k-transaction ledgers lightweight, coalescing rapid interactive edits sharing a `txKey`.
- **Crash-Safe Working Ledger (`IdbRepository`):** Persists the serialized `LedgerState` (`BigInt` rationals encoded losslessly as `"N/D"`) alongside `pendingCommands: LedgerCommand[]` recorded since `lastSyncedRevision`.
- **Deterministic Conflict Replay (`replayPendingOntoRemote`):** If an external tool (desktop KMyMoney or another device via cloud drive) updates the base `.kmy` file while local edits are queued, TwinEntry can load the newer `.kmy` snapshot and replay `pendingCommands` deterministically on top.

---

## 2. Pluggable `StorageBackend` Contract

```mermaid
graph TD
  STORE["LedgerSessionStore (Undo + pendingCommands)"]
  IFACE["StorageBackend Interface (load / save / expectedRevision / acquireLease)"]
  FS["LocalFileHandleBackend (Chromium FileSystemFileHandle)"]
  MANUAL["ManualFileBackend (Import / Download .kmy)"]
  CLOUD["Future: GoogleDriveBackend / WebDavBackend (ETag + Lease)"]
  SRV["Future: CustomSyncServerBackend (LedgerCommand Stream)"]

  STORE --> IFACE
  IFACE --> FS
  IFACE --> MANUAL
  IFACE --> CLOUD
  STORE --> SRV
```

- **`LocalFileHandleBackend`:** Uses Chromium's `FileSystemFileHandle` for direct `Cmd/Ctrl+S` writes back to a local `.kmy` file on disk, checking `mtime`/`size` `expectedRevision` before writing so concurrent edits in desktop KMyMoney are never overwritten silently.
- **`ManualFileBackend`:** Provides explicit `.kmy` / `.xml` Import and Export on Safari and Firefox while tracking unsaved changes in the top workspace bar.
