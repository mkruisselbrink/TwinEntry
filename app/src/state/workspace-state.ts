// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Privacy-safe URL route parsing, deterministic reference clock (`?demoDate=YYYY-MM-DD`),
 * and `localStorage` UI layout persistence (`'twin-entry:workspace:v1'`).
 */

import {
  DEFAULT_REGISTER_SORT,
  isDefaultRegisterSort,
  isValidIsoDate,
  todayIsoDate,
  type IsoDate,
  type ReconcileStatementFilterTarget,
  type RegisterSortCriterion,
  type RegisterSortKey,
} from '@twinentry/core';
import {
  formatQueryString,
  parseSearchParams,
  readStorageJson,
  writeStorageJson,
  type StorageLike,
} from 'stagebus/state';

export type NavSection =
  | 'home'
  | 'ledgers'
  | 'accounts'
  | 'institutions'
  | 'scheduled'
  | 'categories'
  | 'payees'
  | 'tags'
  | 'investments'
  | 'prices'
  | 'budgets'
  | 'reports';

export const VALID_NAV_SECTIONS: ReadonlySet<NavSection> = new Set<NavSection>([
  'home',
  'ledgers',
  'accounts',
  'institutions',
  'scheduled',
  'categories',
  'payees',
  'tags',
  'investments',
  'prices',
  'budgets',
  'reports',
]);

export const WORKSPACE_STORAGE_KEY = 'twin-entry:workspace:v1';

export interface UrlViewState {
  readonly view: NavSection;
  readonly docId?: string;
  readonly accountId?: string;
  readonly demoDate?: IsoDate;
  readonly demo?: boolean;
}

export interface LedgerFilterSpec {
  readonly query?: string;
  readonly categoryId?: string;
  readonly includeSubcategories?: boolean;
  readonly payeeId?: string;
  readonly tagId?: string;
  readonly startDate?: IsoDate;
  readonly endDate?: IsoDate;
  readonly globalAllAccounts?: boolean;
  readonly focusTransactionId?: string;
  readonly focusSplitId?: string;
  readonly reconcileStatementFilter?: ReconcileStatementFilterTarget;
}

export interface PerDocLayoutPrefs {
  readonly openAccountTabs: readonly string[];
  readonly activeAccountId: string;
  readonly splitAccountId: string | null;
  readonly registerSorts?: Readonly<Record<string, readonly RegisterSortCriterion[]>>;
}

export interface WorkspaceLayoutPrefs {
  readonly version: 1;
  readonly navCollapsed: boolean;
  readonly openAccountTabs: readonly string[];
  readonly activeAccountId: string;
  readonly splitAccountId: string | null;
  readonly showReconciliationDividers: boolean;
  readonly registerSorts?: Readonly<Record<string, readonly RegisterSortCriterion[]>>;
  readonly perDoc?: Readonly<Record<string, PerDocLayoutPrefs>>;
}

export const DEFAULT_WORKSPACE_PREFS: WorkspaceLayoutPrefs = Object.freeze({
  version: 1,
  navCollapsed: false,
  openAccountTabs: ['A000001', 'A000008', 'A000003'],
  activeAccountId: 'A000001',
  splitAccountId: null,
  showReconciliationDividers: true,
});

export function parseUrlViewState(search: string): UrlViewState {
  const params = parseSearchParams(search);
  const rawView = (params.get('view') ?? 'home') as NavSection;
  const view: NavSection = VALID_NAV_SECTIONS.has(rawView) ? rawView : 'home';
  const rawDoc = params.get('doc') ?? '';
  const docId = /^[A-Za-z0-9:_-]+$/.test(rawDoc) ? rawDoc : undefined;
  const rawAcct = params.get('acct') ?? '';
  const accountId = /^[A-Za-z0-9:_-]+$/.test(rawAcct) ? rawAcct : undefined;
  const rawDemoDate = params.get('demoDate') ?? '';
  const demoDate = isValidIsoDate(rawDemoDate) ? rawDemoDate : undefined;
  const rawDemo = params.get('demo') ?? '';
  const demo = rawDemo === '1' || rawDemo === 'true' ? true : undefined;

  return { view, docId, accountId, demoDate, demo };
}

export function serializeUrlViewState(state: UrlViewState): string {
  const params = new URLSearchParams();
  if (state.docId) {
    params.set('doc', state.docId);
  }
  if (state.view !== 'home') {
    params.set('view', state.view);
  }
  if (state.accountId) {
    params.set('acct', state.accountId);
  }
  if (state.demoDate) {
    params.set('demoDate', state.demoDate);
  } else if (state.demo) {
    params.set('demo', '1');
  }
  return formatQueryString(params);
}

export function resolveReferenceDate(urlState: UrlViewState, fallbackDate?: IsoDate): IsoDate {
  if (urlState.demoDate && isValidIsoDate(urlState.demoDate)) {
    return urlState.demoDate;
  }
  return fallbackDate ?? todayIsoDate();
}

const VALID_SORT_KEYS: ReadonlySet<RegisterSortKey> = new Set<RegisterSortKey>([
  'postDate',
  'entryDate',
  'number',
  'payee',
  'amount',
  'reconcileState',
]);

function sanitizeSortCriteria(raw: unknown): readonly RegisterSortCriterion[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: RegisterSortCriterion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<RegisterSortCriterion>;
    if (
      typeof rec.key === 'string' &&
      VALID_SORT_KEYS.has(rec.key as RegisterSortKey) &&
      (rec.direction === 'asc' || rec.direction === 'desc')
    ) {
      out.push({ key: rec.key as RegisterSortKey, direction: rec.direction });
    }
  }
  return out.length > 0 ? out : null;
}

function sanitizeRegisterSortsMap(
  raw: unknown,
): Readonly<Record<string, readonly RegisterSortCriterion[]>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, readonly RegisterSortCriterion[]> = {};
  let hasAny = false;
  for (const [acctId, list] of Object.entries(raw as Record<string, unknown>)) {
    const clean = sanitizeSortCriteria(list);
    if (clean && !isDefaultRegisterSort(clean)) {
      out[acctId] = clean;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function sanitizePerDocMap(raw: unknown): Readonly<Record<string, PerDocLayoutPrefs>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, PerDocLayoutPrefs> = {};
  let hasAny = false;
  for (const [docId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Partial<PerDocLayoutPrefs>;
    const registerSorts = sanitizeRegisterSortsMap(rec.registerSorts);
    out[docId] = {
      openAccountTabs:
        Array.isArray(rec.openAccountTabs) && rec.openAccountTabs.length > 0
          ? rec.openAccountTabs.filter((id): id is string => typeof id === 'string')
          : DEFAULT_WORKSPACE_PREFS.openAccountTabs,
      activeAccountId:
        typeof rec.activeAccountId === 'string' && rec.activeAccountId
          ? rec.activeAccountId
          : DEFAULT_WORKSPACE_PREFS.activeAccountId,
      splitAccountId:
        typeof rec.splitAccountId === 'string' && rec.splitAccountId ? rec.splitAccountId : null,
      ...(registerSorts ? { registerSorts } : {}),
    };
    hasAny = true;
  }
  return hasAny ? out : undefined;
}

export function loadWorkspacePrefs(storage?: Partial<StorageLike> | null): WorkspaceLayoutPrefs {
  const parsed = readStorageJson<Partial<WorkspaceLayoutPrefs>>(
    WORKSPACE_STORAGE_KEY,
    storage as Pick<StorageLike, 'getItem'> | null,
  );
  if (!parsed || parsed.version !== 1) {
    return DEFAULT_WORKSPACE_PREFS;
  }
  const registerSorts = sanitizeRegisterSortsMap(parsed.registerSorts);
  const perDoc = sanitizePerDocMap(parsed.perDoc);
  return {
    version: 1,
    navCollapsed: Boolean(parsed.navCollapsed),
    openAccountTabs:
      Array.isArray(parsed.openAccountTabs) && parsed.openAccountTabs.length > 0
        ? parsed.openAccountTabs.filter((id): id is string => typeof id === 'string')
        : DEFAULT_WORKSPACE_PREFS.openAccountTabs,
    activeAccountId:
      typeof parsed.activeAccountId === 'string' && parsed.activeAccountId
        ? parsed.activeAccountId
        : DEFAULT_WORKSPACE_PREFS.activeAccountId,
    splitAccountId:
      typeof parsed.splitAccountId === 'string' && parsed.splitAccountId
        ? parsed.splitAccountId
        : null,
    showReconciliationDividers:
      parsed.showReconciliationDividers === undefined
        ? true
        : Boolean(parsed.showReconciliationDividers),
    ...(registerSorts ? { registerSorts } : {}),
    ...(perDoc ? { perDoc } : {}),
  };
}

export function saveWorkspacePrefs(
  prefs: WorkspaceLayoutPrefs,
  storage?: Pick<StorageLike, 'setItem'> | null,
): void {
  writeStorageJson(WORKSPACE_STORAGE_KEY, prefs, storage);
}

/** Resolves the active non-demo `docId` from the current browser URL query string. */
export function resolveActiveWorkspaceDocId(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): string | null {
  const url = parseUrlViewState(search);
  if (url.demo || url.demoDate) return null;
  return url.docId ?? null;
}

/** Loads persisted multi-key register sort criteria for `accountId` (scoped to `docId` when present). */
export function loadAccountRegisterSort(
  accountId: string,
  docId: string | null = resolveActiveWorkspaceDocId(),
  storage?: Partial<StorageLike> | null,
): readonly RegisterSortCriterion[] {
  const prefs = loadWorkspacePrefs(storage);
  const map = docId ? prefs.perDoc?.[docId]?.registerSorts : prefs.registerSorts;
  const saved = map?.[accountId];
  return saved && saved.length > 0 ? saved : DEFAULT_REGISTER_SORT;
}

/** Persists or resets per-account multi-key register sort criteria without clobbering sibling layout prefs. */
export function saveAccountRegisterSort(
  accountId: string,
  criteria: readonly RegisterSortCriterion[],
  docId: string | null = resolveActiveWorkspaceDocId(),
  storage?: Pick<StorageLike, 'getItem' | 'setItem'> | null,
): void {
  const prefs = loadWorkspacePrefs(storage);
  const nextForMap = (
    cur: Readonly<Record<string, readonly RegisterSortCriterion[]>> | undefined,
  ): Readonly<Record<string, readonly RegisterSortCriterion[]>> | undefined => {
    const next: Record<string, readonly RegisterSortCriterion[]> = { ...cur };
    if (isDefaultRegisterSort(criteria)) {
      delete next[accountId];
    } else {
      next[accountId] = criteria;
    }
    return Object.keys(next).length > 0 ? next : undefined;
  };

  if (docId) {
    const existingDoc = prefs.perDoc?.[docId];
    const nextSorts = nextForMap(existingDoc?.registerSorts);
    const nextDoc: PerDocLayoutPrefs = {
      openAccountTabs: existingDoc?.openAccountTabs ?? prefs.openAccountTabs,
      activeAccountId: existingDoc?.activeAccountId ?? prefs.activeAccountId,
      splitAccountId: existingDoc?.splitAccountId ?? prefs.splitAccountId,
      ...(nextSorts ? { registerSorts: nextSorts } : {}),
    };
    saveWorkspacePrefs(
      {
        ...prefs,
        perDoc: {
          ...prefs.perDoc,
          [docId]: nextDoc,
        },
      },
      storage,
    );
    return;
  }

  const nextSorts = nextForMap(prefs.registerSorts);
  const { registerSorts: _removed, ...rest } = prefs;
  saveWorkspacePrefs(nextSorts ? { ...rest, registerSorts: nextSorts } : rest, storage);
}
