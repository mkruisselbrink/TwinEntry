// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` managing filter, selection, per-account sort criteria,
 * display-slice caching, `Cmd/Ctrl+D` duplicate shortcut, and feedback toast state
 * for `<te-ledger-pane>`.
 */

import {
  DEFAULT_REGISTER_SORT,
  buildDuplicateTransactionCommand,
  type HolidayCalendarRegion,
  type IsoDate,
  type LedgerState,
  type ReconcileState,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterSortCriterion,
  type RegisterStatusFilter,
} from '@twinentry/core';
import { isEditableShortcutTarget, isOpenModalDialogTarget } from 'stagebus/ui/keyboard';
import type { PropertyValues, ReactiveController, ReactiveControllerHost } from 'lit';
import { emitLedgerCommand } from '../../state/command-event.js';
import {
  loadAppSettings,
  resolveDefaultedAccountRegisterSort,
  subscribeAppSettings,
} from '../../state/app-settings.js';
import type {
  InProgressReconciliation,
  ReconciliationDraftMap,
  ReconciliationDraftStore,
} from '../../state/reconciliation-drafts.js';
import {
  resolveActiveWorkspaceDocId,
  saveAccountRegisterSort,
  type LedgerFilterSpec,
} from '../../state/workspace-state.js';
import { computeLedgerDisplaySlice, countNeedsReviewRows } from './ledger-display-slice.js';

/** Host element contract required by {@link LedgerViewController}. */
export interface LedgerViewHost extends HTMLElement, ReactiveControllerHost {
  readonly ledgerState: LedgerState;
  readonly accountId: string;
  readonly referenceDate: IsoDate;
  readonly externalFilter: LedgerFilterSpec;
  readonly showReconciliationDividers: boolean;
  readonly reconciliationDrafts: ReconciliationDraftStore;
  readonly reconciliationDraftsSnapshot?: ReconciliationDraftMap;
}

/**
 * Manages mutable view state, per-account register sorting, bulk selection pruning,
 * and single-row command actions (`Cmd/Ctrl+D`, accept, unmatch, reconcile toggle)
 * on behalf of `<te-ledger-pane>`.
 */
export class LedgerViewController implements ReactiveController {
  private readonly host: LedgerViewHost;

  public searchQuery = '';
  public statusFilter: RegisterStatusFilter = 'all';
  public searchAllAccounts = false;
  public needsReviewOnly = false;
  public showUpcomingSchedules = false;
  public selectedTransactionId = '';
  public selectedSplitId = '';
  public selectedRowKeys: ReadonlySet<string> = new Set();
  public sortCriteria: readonly RegisterSortCriterion[] = DEFAULT_REGISTER_SORT;
  public toastMessage = '';
  public toastTone: 'info' | 'error' = 'info';
  public toastSeq = 0;

  public cachedRows: RegisterRow[] = [];
  public displayItems: readonly RegisterDisplayItem[] = [];
  public cachedNeedsReviewCount = 0;

  private sliceDirty = true;
  private holidayRegion: HolidayCalendarRegion = loadAppSettings().holidayRegion;
  private unsubDrafts?: () => void;
  private unsubSettings?: () => void;
  private observedDraftStore?: ReconciliationDraftStore;
  private loadedSortAccountKey = '';

  constructor(host: LedgerViewHost) {
    this.host = host;
    this.host.addController(this);
  }

  public get activeReconciliation(): InProgressReconciliation | null {
    return this.host.reconciliationDraftsSnapshot !== undefined
      ? (this.host.reconciliationDraftsSnapshot[this.host.accountId] ?? null)
      : this.host.reconciliationDrafts.get(this.host.accountId);
  }

  public hostConnected(): void {
    this.bindDraftStore();
    this.holidayRegion = loadAppSettings().holidayRegion;
    this.unsubSettings = subscribeAppSettings((next) => {
      const nextSort = resolveDefaultedAccountRegisterSort(
        this.host.accountId,
        resolveActiveWorkspaceDocId(),
      );
      this.sortCriteria = nextSort;
      this.holidayRegion = next.holidayRegion;
      this.sliceDirty = true;
      this.host.requestUpdate();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleWindowKeyDown);
    }
  }

  public hostDisconnected(): void {
    this.unsubDrafts?.();
    this.unsubDrafts = undefined;
    this.unsubSettings?.();
    this.unsubSettings = undefined;
    this.observedDraftStore = undefined;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleWindowKeyDown);
    }
  }

  private bindDraftStore(): void {
    if (this.host.reconciliationDraftsSnapshot !== undefined) {
      this.unsubDrafts?.();
      this.unsubDrafts = undefined;
      this.observedDraftStore = undefined;
      return;
    }
    if (this.observedDraftStore === this.host.reconciliationDrafts) return;
    this.unsubDrafts?.();
    this.observedDraftStore = this.host.reconciliationDrafts;
    this.unsubDrafts = this.host.reconciliationDrafts.subscribe(() => {
      this.sliceDirty = true;
      this.host.requestUpdate();
    });
  }

  /** Synchronizes state and recomputes display rows during `willUpdate`. */
  public syncOnWillUpdate(changed: PropertyValues): void {
    if (changed.has('reconciliationDrafts') || changed.has('reconciliationDraftsSnapshot')) {
      this.bindDraftStore();
    }
    const docId = resolveActiveWorkspaceDocId();
    const sortAccountKey = `${docId ?? ''}:${this.host.accountId}`;
    if (changed.has('accountId') || this.loadedSortAccountKey !== sortAccountKey) {
      this.loadedSortAccountKey = sortAccountKey;
      this.sortCriteria = resolveDefaultedAccountRegisterSort(this.host.accountId, docId);
      if (changed.has('accountId')) {
        this.selectedTransactionId = '';
        this.selectedSplitId = '';
        this.selectedRowKeys = new Set();
        this.needsReviewOnly = false;
      }
      this.sliceDirty = true;
    } else if (
      this.host.ledgerState &&
      this.selectedTransactionId &&
      !this.host.ledgerState.transactions[this.selectedTransactionId]
    ) {
      this.selectedTransactionId = '';
      this.selectedSplitId = '';
    }

    if (changed.has('externalFilter') && this.host.externalFilter) {
      this.applyExternalFilter(this.host.externalFilter);
      this.sliceDirty = true;
    }

    const hostSliceChanged =
      changed.has('ledgerState') ||
      changed.has('accountId') ||
      changed.has('referenceDate') ||
      changed.has('externalFilter') ||
      changed.has('reconciliationDrafts') ||
      changed.has('reconciliationDraftsSnapshot') ||
      changed.has('showReconciliationDividers');

    if (this.host.ledgerState && (this.sliceDirty || hostSliceChanged)) {
      this.recomputeDisplaySlice();
    }
  }

  private recomputeDisplaySlice(): void {
    this.sliceDirty = false;
    const activeRec = this.activeReconciliation;
    const slice = computeLedgerDisplaySlice({
      state: this.host.ledgerState,
      accountId: this.host.accountId,
      referenceDate: this.host.referenceDate,
      searchAllAccounts: this.searchAllAccounts,
      statusFilter: this.statusFilter,
      searchQuery: this.searchQuery,
      externalFilter: this.host.externalFilter,
      isReconciling: Boolean(activeRec),
      activeReconciliation: activeRec,
      hideReconciledDuringReconcile: Boolean(activeRec?.hideReconciled),
      showReconciliationDividers: this.host.showReconciliationDividers,
      needsReviewOnly: this.needsReviewOnly,
      sortCriteria: this.sortCriteria,
      holidayRegion: this.holidayRegion,
    });
    this.cachedRows = slice.rows;
    this.displayItems = slice.displayItems;
    this.cachedNeedsReviewCount = countNeedsReviewRows(
      this.host.ledgerState,
      this.host.accountId,
      this.searchAllAccounts,
    );
    if (this.selectedRowKeys.size > 0) {
      const validKeys = new Set(this.cachedRows.map((r) => `${r.transactionId}:${r.splitId}`));
      const nextSel = new Set<string>();
      let pruned = false;
      for (const k of this.selectedRowKeys) {
        if (validKeys.has(k)) nextSel.add(k);
        else pruned = true;
      }
      if (pruned) this.selectedRowKeys = nextSel;
    }
  }

  private applyExternalFilter(filter: LedgerFilterSpec): void {
    if (filter.query !== undefined) {
      this.searchQuery = filter.query;
    } else if (filter.focusTransactionId || filter.reconcileStatementFilter) {
      this.searchQuery = '';
    }
    if (filter.globalAllAccounts !== undefined) {
      this.searchAllAccounts = filter.globalAllAccounts;
    } else if (filter.focusTransactionId || filter.reconcileStatementFilter) {
      this.searchAllAccounts = false;
      this.statusFilter = 'all';
    }
    if (filter.focusTransactionId) {
      this.selectedTransactionId = filter.focusTransactionId;
      this.selectedSplitId = filter.focusSplitId ?? '';
    }
  }

  public setSearchQuery(query: string): void {
    this.searchQuery = query;
    this.sliceDirty = true;
    this.host.requestUpdate();
  }

  public setStatusFilter(status: RegisterStatusFilter): void {
    this.statusFilter = status;
    this.sliceDirty = true;
    this.host.requestUpdate();
  }

  public setSearchAllAccounts(checked: boolean): void {
    this.searchAllAccounts = checked;
    this.sliceDirty = true;
    this.host.requestUpdate();
  }

  public setNeedsReviewOnly(checked: boolean): void {
    this.needsReviewOnly = checked;
    this.sliceDirty = true;
    this.host.requestUpdate();
  }

  public setShowUpcomingSchedules(checked: boolean): void {
    this.showUpcomingSchedules = checked;
    this.host.requestUpdate();
  }

  public setSelectedRow(transactionId: string, splitId: string): void {
    this.selectedTransactionId = transactionId;
    this.selectedSplitId = splitId;
    this.host.requestUpdate();
  }

  public setSelectedRowKeys(keys: readonly string[]): void {
    this.selectedRowKeys = new Set(keys);
    this.host.requestUpdate();
  }

  public clearBulkSelection(): void {
    this.selectedRowKeys = new Set();
    this.host.requestUpdate();
  }

  public setSortCriteria(criteria: readonly RegisterSortCriterion[]): void {
    this.sortCriteria = criteria;
    saveAccountRegisterSort(this.host.accountId, criteria);
    this.sliceDirty = true;
    this.host.requestUpdate();
  }

  public showFeedback(message: string, tone: 'info' | 'error' = 'info'): void {
    this.toastMessage = message;
    this.toastTone = tone;
    this.toastSeq += 1;
    this.host.requestUpdate();
  }

  public dismissToast(): void {
    this.toastMessage = '';
    this.host.requestUpdate();
  }

  public toggleRowReconcile(row: RegisterRow): void {
    if (row.reconcileState === 'frozen' || row.reconcileState === 'reconciled') return;
    const nextState: ReconcileState =
      row.reconcileState === 'not-reconciled' ? 'cleared' : 'not-reconciled';
    emitLedgerCommand(this.host, {
      type: 'set-split-reconcile-state',
      transactionId: row.transactionId,
      splitId: row.splitId,
      reconcileState: nextState,
    });
  }

  public acceptRowImport(transactionId: string): void {
    const outcome = emitLedgerCommand(this.host, {
      type: 'accept-imported-transactions',
      transactionIds: [transactionId],
    });
    if (outcome.ok) {
      this.showFeedback('Accepted imported transaction (Undo available)');
    } else {
      this.showFeedback(outcome.error ?? 'Could not accept imported transaction.', 'error');
    }
  }

  public unmatchRowImport(transactionId: string, accountId: string): void {
    const outcome = emitLedgerCommand(this.host, {
      type: 'unmatch-transaction',
      transactionId,
      accountId: accountId || this.host.accountId,
    });
    if (outcome.ok) {
      this.showFeedback('Unmatched imported transaction (Undo available)');
    } else {
      this.showFeedback(outcome.error ?? 'Could not unmatch imported transaction.', 'error');
    }
  }

  public duplicateSelectedTransaction(): void {
    const txId = this.selectedTransactionId;
    if (!txId || !this.host.ledgerState?.transactions[txId]) return;
    try {
      const cmd = buildDuplicateTransactionCommand(this.host.ledgerState, txId);
      const outcome = emitLedgerCommand(this.host, cmd);
      if (!outcome.ok) {
        this.showFeedback(outcome.error ?? 'Could not duplicate transaction.', 'error');
        return;
      }
      const createdId = outcome.result.createdIds.transactionId;
      if (createdId) {
        this.selectedTransactionId = createdId;
        this.selectedSplitId =
          outcome.result.state.transactions[createdId]?.splits.find(
            (s) => s.accountId === this.host.accountId,
          )?.id ?? '';
      }
      this.showFeedback('Duplicated transaction (Undo available)');
      this.host.requestUpdate();
    } catch (err) {
      this.showFeedback(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private handleWindowKeyDown = (ev: KeyboardEvent): void => {
    if (ev.defaultPrevented || !this.host.isConnected) return;
    const mod = Boolean(ev.metaKey || ev.ctrlKey);
    if (!mod || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== 'd') return;
    if (isEditableShortcutTarget(ev) || isOpenModalDialogTarget(ev)) return;
    if (
      !this.selectedTransactionId ||
      !this.host.ledgerState?.transactions[this.selectedTransactionId]
    ) {
      return;
    }
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
    const targetInPane = path.includes(this.host);
    const activeIsBody =
      typeof document !== 'undefined' && document.activeElement === document.body;
    if (!targetInPane && !activeIsBody) return;
    ev.preventDefault();
    this.duplicateSelectedTransaction();
  };
}
