// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-DOM `SnapshotRepository` abstraction, `InMemorySnapshotRepository` for isolated
 * demo/test sessions, and hardened `IdbRepository` with `tx.onabort`, `req.onblocked`,
 * schema migration hooks, and explicit `StoragePersistenceError` propagation.
 */

export interface IdbRequestLike<T = unknown> {
  readonly result: T;
  readonly error: unknown;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}

export interface IdbOpenRequestLike extends IdbRequestLike<IdbDatabaseLike> {
  onupgradeneeded:
    ((event: { readonly oldVersion: number; readonly newVersion: number | null }) => void) | null;
  onblocked: (() => void) | null;
}

export interface IdbObjectStoreLike {
  get(key: string): IdbRequestLike;
  getAll(): IdbRequestLike<unknown[]>;
  put(value: unknown): IdbRequestLike;
  delete(key: string): IdbRequestLike;
  clear(): IdbRequestLike;
}

export interface IdbTransactionLike {
  readonly error: unknown;
  objectStore(name: string): IdbObjectStoreLike;
  commit?(): void;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
}

export interface IdbDatabaseLike {
  readonly objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string, options?: { readonly keyPath?: string }): IdbObjectStoreLike;
  transaction(
    storeName: string,
    mode: 'readonly' | 'readwrite',
    options?: { readonly durability?: 'default' | 'strict' | 'relaxed' },
  ): IdbTransactionLike;
  close(): void;
  onclose: (() => void) | null;
  onversionchange: (() => void) | null;
}

export interface IdbFactoryLike {
  open(name: string, version?: number): IdbOpenRequestLike;
}

/** Error thrown when IndexedDB or storage-backend persistence fails. */
export class StoragePersistenceError extends Error {
  public readonly isQuotaExceeded: boolean;

  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'StoragePersistenceError';
    const causeName =
      cause && typeof cause === 'object' && 'name' in cause
        ? String((cause as { name?: unknown }).name)
        : '';
    this.isQuotaExceeded =
      causeName === 'QuotaExceededError' ||
      causeName === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      /quota/i.test(message);
  }
}

export interface SnapshotRepository {
  readonly isUsingMemoryFallback: boolean;
  get<T>(storeName: string, id: string): Promise<T | undefined>;
  put<T>(storeName: string, record: T): Promise<void>;
  delete(storeName: string, id: string): Promise<void>;
  getAll<T>(storeName: string): Promise<T[]>;
  clear(storeName: string): Promise<void>;
}

/**
 * Pure in-memory `SnapshotRepository` used for isolated `?demoDate` tutorial/screenshot
 * sessions and deterministic unit tests without touching browser `IndexedDB`.
 */
export class InMemorySnapshotRepository implements SnapshotRepository {
  public readonly isUsingMemoryFallback = true;
  private readonly keyPath: string;
  private readonly stores = new Map<string, Map<string, unknown>>();

  constructor(keyPath: string = 'id') {
    this.keyPath = keyPath;
  }

  private storeMap(storeName: string): Map<string, unknown> {
    let map = this.stores.get(storeName);
    if (!map) {
      map = new Map();
      this.stores.set(storeName, map);
    }
    return map;
  }

  public async get<T>(storeName: string, id: string): Promise<T | undefined> {
    return this.storeMap(storeName).get(id) as T | undefined;
  }

  public async put<T>(storeName: string, record: T): Promise<void> {
    const key = String((record as Record<string, unknown>)[this.keyPath] ?? '');
    this.storeMap(storeName).set(key, record);
  }

  public async delete(storeName: string, id: string): Promise<void> {
    this.storeMap(storeName).delete(id);
  }

  public async getAll<T>(storeName: string): Promise<T[]> {
    return Array.from(this.storeMap(storeName).values()) as T[];
  }

  public async clear(storeName: string): Promise<void> {
    this.storeMap(storeName).clear();
  }
}

export interface IdbRepositoryConfig {
  readonly dbName: string;
  readonly dbVersion: number;
  readonly storeNames: readonly string[];
  readonly keyPath?: string;
  readonly fallbackMode?: 'memory' | 'error';
  readonly indexedDbFactory?: IdbFactoryLike | null;
  readonly migrate?: (db: IdbDatabaseLike, oldVersion: number, newVersion: number | null) => void;
  readonly onBlocked?: () => void;
  readonly onError?: (error: StoragePersistenceError) => void;
}

function getGlobalIndexedDb(): IdbFactoryLike | undefined {
  const g = globalThis as { indexedDB?: IdbFactoryLike };
  return g.indexedDB;
}

/** IndexedDB-backed `SnapshotRepository` with an automatic in-memory fallback for non-browser runtimes. */
export class IdbRepository implements SnapshotRepository {
  public readonly dbName: string;
  public readonly dbVersion: number;
  public readonly storeNames: readonly string[];
  private readonly keyPath: string;
  private readonly fallbackMode: 'memory' | 'error';
  private readonly explicitFactory: IdbFactoryLike | null | undefined;
  private readonly migrate?: (
    db: IdbDatabaseLike,
    oldVersion: number,
    newVersion: number | null,
  ) => void;
  private readonly onBlocked?: () => void;
  private readonly onError?: (error: StoragePersistenceError) => void;

  private cachedDbPromise: Promise<IdbDatabaseLike | null> | null = null;
  private resolvedDb: IdbDatabaseLike | null = null;
  private cachedFactoryRef: IdbFactoryLike | undefined = undefined;
  private usingMemoryFallback = false;
  private readonly memoryFallback: InMemorySnapshotRepository;

  constructor(config: IdbRepositoryConfig) {
    this.dbName = config.dbName;
    this.dbVersion = config.dbVersion;
    this.storeNames = [...config.storeNames];
    this.keyPath = config.keyPath ?? 'id';
    this.fallbackMode = config.fallbackMode ?? 'memory';
    this.explicitFactory = config.indexedDbFactory;
    this.migrate = config.migrate;
    this.onBlocked = config.onBlocked;
    this.onError = config.onError;
    this.memoryFallback = new InMemorySnapshotRepository(this.keyPath);
  }

  public get isUsingMemoryFallback(): boolean {
    return this.usingMemoryFallback;
  }

  private resolveFactory(): IdbFactoryLike | undefined {
    if (this.explicitFactory !== undefined) {
      return this.explicitFactory ?? undefined;
    }
    return getGlobalIndexedDb();
  }

  private reportError(message: string, cause?: unknown): StoragePersistenceError {
    const err =
      cause instanceof StoragePersistenceError
        ? cause
        : new StoragePersistenceError(message, cause);
    this.onError?.(err);
    return err;
  }

  private openDatabase(): Promise<IdbDatabaseLike | null> {
    const currentIdb = this.resolveFactory();
    if (!currentIdb) {
      this.cachedDbPromise = null;
      this.resolvedDb = null;
      this.cachedFactoryRef = undefined;
      if (this.fallbackMode === 'error') {
        return Promise.reject(this.reportError(`IndexedDB is unavailable for "${this.dbName}".`));
      }
      this.usingMemoryFallback = true;
      return Promise.resolve(null);
    }

    if (this.cachedDbPromise && this.cachedFactoryRef === currentIdb) {
      return this.cachedDbPromise;
    }

    this.resolvedDb = null;
    this.cachedFactoryRef = currentIdb;
    const promise = new Promise<IdbDatabaseLike | null>((resolve, reject) => {
      try {
        const req = currentIdb.open(this.dbName, this.dbVersion);
        req.onupgradeneeded = (ev) => {
          const db = req.result;
          for (const storeName of this.storeNames) {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName, { keyPath: this.keyPath });
            }
          }
          this.migrate?.(db, ev?.oldVersion ?? 0, ev?.newVersion ?? this.dbVersion);
        };
        req.onblocked = () => {
          this.onBlocked?.();
          if (this.cachedDbPromise === promise) {
            this.cachedDbPromise = null;
            this.resolvedDb = null;
          }
          const err = this.reportError(
            `Database "${this.dbName}" upgrade is blocked by another open tab.`,
          );
          if (this.fallbackMode === 'error') {
            reject(err);
          } else {
            this.usingMemoryFallback = true;
            resolve(null);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          this.resolvedDb = db;
          this.usingMemoryFallback = false;
          db.onclose = () => {
            if (this.cachedDbPromise === promise) {
              this.cachedDbPromise = null;
              this.resolvedDb = null;
            }
          };
          db.onversionchange = () => {
            db.close();
            if (this.cachedDbPromise === promise) {
              this.cachedDbPromise = null;
              this.resolvedDb = null;
            }
          };
          resolve(db);
        };
        req.onerror = () => {
          if (this.cachedDbPromise === promise) {
            this.cachedDbPromise = null;
            this.resolvedDb = null;
          }
          const err = this.reportError(`Failed to open IndexedDB "${this.dbName}".`, req.error);
          if (this.fallbackMode === 'error') {
            reject(err);
          } else {
            this.usingMemoryFallback = true;
            resolve(null);
          }
        };
      } catch (err) {
        const wrapped = this.reportError(`Failed to open IndexedDB "${this.dbName}".`, err);
        if (this.fallbackMode === 'error') {
          reject(wrapped);
        } else {
          this.usingMemoryFallback = true;
          resolve(null);
        }
      }
    });

    this.cachedDbPromise = promise;
    return promise;
  }

  private openReadwriteTx(db: IdbDatabaseLike, storeName: string): IdbTransactionLike {
    try {
      return db.transaction(storeName, 'readwrite', { durability: 'strict' });
    } catch {
      return db.transaction(storeName, 'readwrite');
    }
  }

  private getReadyDbSync(): IdbDatabaseLike | null {
    const currentIdb = this.resolveFactory();
    if (currentIdb && this.resolvedDb && this.cachedFactoryRef === currentIdb) {
      return this.resolvedDb;
    }
    return null;
  }

  private awaitWriteTransaction(tx: IdbTransactionLike, actionLabel: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(this.reportError(`IndexedDB ${actionLabel} failed.`, tx.error));
      tx.onabort = () =>
        reject(
          this.reportError(
            `IndexedDB ${actionLabel} transaction aborted.`,
            tx.error ?? new Error('Transaction aborted'),
          ),
        );
    });
  }

  public async get<T>(storeName: string, id: string): Promise<T | undefined> {
    const db = await this.openDatabase();
    if (!db) {
      return this.memoryFallback.get<T>(storeName, id);
    }

    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(id);
    return await new Promise<T | undefined>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () =>
        reject(this.reportError(`IndexedDB get("${storeName}", "${id}") failed.`, req.error));
      tx.onabort = () =>
        reject(
          this.reportError(`IndexedDB get("${storeName}", "${id}") transaction aborted.`, tx.error),
        );
    });
  }

  public async put<T>(storeName: string, record: T): Promise<void> {
    const db = this.getReadyDbSync() ?? (await this.openDatabase());
    if (!db) {
      await this.memoryFallback.put(storeName, record);
      return;
    }

    const tx = this.openReadwriteTx(db, storeName);
    const completion = this.awaitWriteTransaction(tx, `put("${storeName}")`);
    tx.objectStore(storeName).put(record);
    tx.commit?.();
    await completion;
  }

  public async delete(storeName: string, id: string): Promise<void> {
    const db = this.getReadyDbSync() ?? (await this.openDatabase());
    if (!db) {
      await this.memoryFallback.delete(storeName, id);
      return;
    }

    const tx = this.openReadwriteTx(db, storeName);
    const completion = this.awaitWriteTransaction(tx, `delete("${storeName}", "${id}")`);
    tx.objectStore(storeName).delete(id);
    tx.commit?.();
    await completion;
  }

  public async getAll<T>(storeName: string): Promise<T[]> {
    const db = await this.openDatabase();
    if (!db) {
      return this.memoryFallback.getAll<T>(storeName);
    }

    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    return await new Promise<T[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () =>
        reject(this.reportError(`IndexedDB getAll("${storeName}") failed.`, req.error));
      tx.onabort = () =>
        reject(this.reportError(`IndexedDB getAll("${storeName}") transaction aborted.`, tx.error));
    });
  }

  public async clear(storeName: string): Promise<void> {
    const db = this.getReadyDbSync() ?? (await this.openDatabase());
    if (!db) {
      await this.memoryFallback.clear(storeName);
      return;
    }

    const tx = this.openReadwriteTx(db, storeName);
    const completion = this.awaitWriteTransaction(tx, `clear("${storeName}")`);
    tx.objectStore(storeName).clear();
    tx.commit?.();
    await completion;
  }
}
