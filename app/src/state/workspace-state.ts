// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Privacy-safe URL route parsing, deterministic reference clock (`?demoDate=YYYY-MM-DD`),
 * and `localStorage` UI layout persistence (`'twin-entry:workspace:v1'`).
 */

import {
  isValidIsoDate,
  todayIsoDate,
  type IsoDate,
  type ReconcileStatementFilterTarget,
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
}

export interface WorkspaceLayoutPrefs {
  readonly version: 1;
  readonly navCollapsed: boolean;
  readonly openAccountTabs: readonly string[];
  readonly activeAccountId: string;
  readonly splitAccountId: string | null;
  readonly showReconciliationDividers: boolean;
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

export function loadWorkspacePrefs(storage?: Partial<StorageLike> | null): WorkspaceLayoutPrefs {
  const parsed = readStorageJson<Partial<WorkspaceLayoutPrefs>>(
    WORKSPACE_STORAGE_KEY,
    storage as Pick<StorageLike, 'getItem'> | null,
  );
  if (!parsed || parsed.version !== 1) {
    return DEFAULT_WORKSPACE_PREFS;
  }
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
    ...(parsed.perDoc && typeof parsed.perDoc === 'object' ? { perDoc: parsed.perDoc } : {}),
  };
}

export function saveWorkspacePrefs(
  prefs: WorkspaceLayoutPrefs,
  storage?: Pick<StorageLike, 'setItem'> | null,
): void {
  writeStorageJson(WORKSPACE_STORAGE_KEY, prefs, storage);
}
