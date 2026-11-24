# `@twinentry/state`

Headless browser/worker state container providing 60-deep `ReactiveUndoStore` history, strict-durability `IdbRepository`, `LedgerSessionStore` (`pendingCommands` offline mutation journal + conflict replay), and pluggable `StorageBackend` adapters (`LocalFileHandleBackend`, `ManualFileBackend`, and future cloud/server sync backends).
