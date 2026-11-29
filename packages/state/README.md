# `@twinentry/state`

Zero-DOM (`"lib": ["es2022"]`) state container providing encapsulated 60-deep `ReactiveUndoStore` history, strict-durability `IdbRepository` + `InMemorySnapshotRepository`, `LedgerSessionStore` (`pendingCommands: ResolvedLedgerCommand[]` offline mutation journal + undo-coherent conflict replay), `requestPersistentBrowserStorage` / `computeBookDurabilityStatus`, and pluggable `StorageBackend` / `CommandSyncBackend` adapters (`LocalFileHandleBackend` with non-prompting `hasPermission()`, and `ManualFileBackend`).
