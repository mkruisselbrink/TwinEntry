// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * High-density virtualized double-entry account register (`<te-virtual-ledger>`).
 *
 * Renders 50,000+ rows at 60fps using fixed-height row windowing with `ResizeObserver`
 * viewport measurement, `${transactionId}:${splitId}` composite row selection, viewport
 * scroll-anchor preservation across filter/reconciliation transitions, and `@container`
 * responsive column adaptation.
 */

import {
  isRegisterDataRow,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  registerColumnLabelsForAccount,
  type AccountType,
  type CurrencyFormatSpec,
  type IsoDate,
  type Payee,
  type RegisterDisplayItem,
  type RegisterRow,
  type Tag,
} from '@twinentry/core';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import {
  computeBulkSelectionStats,
  computeBulkSelectionUpdate,
  extractDataRowKeys,
  registerRowCompositeKey,
  renderReconciliationDividerRow,
  renderScheduledDueRow,
  renderRegisterTransactionRow,
  type LedgerRowRenderCallbacks,
} from './render-ledger-rows.js';
import {
  captureVirtualScrollAnchor,
  findAdjacentRegisterDataRowIndex,
  findSelectedRegisterRowIndex,
  getDisplayItemAnchorKey,
  isRegisterRowSelected,
  resolveAnchoredScrollTop,
  type CapturedScrollAnchor,
} from './virtual-ledger-scroll.js';
import { teVirtualLedgerCss } from './te-virtual-ledger.css.js';
import { teTokensCss } from './tokens.css.js';

const ROW_HEIGHT_PX = 31;
const HEADER_HEIGHT_PX = 30;
const OVERSCAN_ROWS = 18;

/** Virtualized high-volume account register grid (`<te-virtual-ledger>`) with keyboard navigation and inline dividers. */
export class TeVirtualLedger extends LitElement {
  static styles = [teTokensCss, teVirtualLedgerCss];

  @property({ attribute: false })
  public rows: readonly RegisterDisplayItem[] = [];

  @property({ type: String })
  public accountType?: AccountType;

  @property({ type: String })
  public activeReconcileStatementDate: IsoDate = '';

  @property({ type: String })
  public currencyId = 'USD';

  @property({ attribute: false })
  public currencySpec?: CurrencyFormatSpec;

  @property({ type: Number })
  public smallestFraction = 100;

  @property({ type: String })
  public selectedTransactionId = '';

  @property({ type: String })
  public selectedSplitId = '';

  @property({ attribute: false })
  public tagsById: Readonly<Record<string, Tag>> = {};

  @property({ attribute: false })
  public payeesById: Readonly<Record<string, Payee>> = {};

  @property({ attribute: false })
  public selectedRowKeys: ReadonlySet<string> = new Set();

  @property({ type: Boolean })
  public showSelectionColumn = true;

  @property({ type: String })
  public ariaLabel = 'Account transaction register';

  @state()
  private windowStartIdx = 0;

  @state()
  private viewportHeight = 520;

  @state()
  private isNarrow = false;

  private lastScrollTop = 0;
  private pinnedToBottom = true;
  private pendingScrollAnchor: CapturedScrollAnchor | null = null;
  private suppressNextAnchorRestore = false;
  private scrollJobSeq = 0;
  private resizeObserver?: ResizeObserver;
  private selectionAnchorKey = '';
  private cachedDataRowKeys: string[] = [];
  private cachedSelectionStats = { allSelected: false, someSelected: false };

  private readonly rowCallbacks: LedgerRowRenderCallbacks = {
    onSelectReconcileDivider: (statementDate) =>
      this.emit('select-reconcile-divider', { statementDate }),
    onScheduledAction: (eventName, row) =>
      this.emit(eventName, {
        scheduleId: row.scheduleId,
        name: row.name,
        rawDueDate: row.rawDueDate,
        adjustedDueDate: row.adjustedDueDate,
      }),
    onRowClick: (row, ev) => this.handleRowClick(row, ev),
    onToggleRowSelection: (row, ev) => this.applyBulkSelectionClick(row, ev.shiftKey),
    onEditRow: (row) => this.emit('edit-row', row),
    onNavigatePayee: (row) => {
      if (row.payeeId) {
        this.emit('navigate-payee', { payeeId: row.payeeId, transactionId: row.transactionId });
      }
    },
    onNavigateCounterAccount: (transactionId, accountId, splitId) =>
      this.emit('navigate-counter-account', { accountId, transactionId, splitId }),
    onToggleReconcile: (row) => this.emit('toggle-reconcile', row),
    onAcceptImport: (row) => this.emit('accept-row-import', { transactionId: row.transactionId }),
    onUnmatchImport: (row) =>
      this.emit('unmatch-row-import', {
        transactionId: row.transactionId,
        accountId: row.accountId,
      }),
  };

  private syncWindowFromScrollTop(scrollTop: number): void {
    const clampedTop = Math.max(0, scrollTop);
    this.lastScrollTop = clampedTop;
    const nextStart = Math.max(0, Math.floor(clampedTop / ROW_HEIGHT_PX) - OVERSCAN_ROWS);
    if (nextStart !== this.windowStartIdx) this.windowStartIdx = nextStart;
  }

  private bodyHeight(vp: HTMLElement | null): number {
    return Math.max(
      ROW_HEIGHT_PX,
      (vp && vp.clientHeight > 0 ? vp.clientHeight : this.viewportHeight) - HEADER_HEIGHT_PX,
    );
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('rows')) {
      this.cachedDataRowKeys = extractDataRowKeys(this.rows);
      const prevRows = changed.get('rows') as readonly RegisterDisplayItem[] | undefined;
      if (this.suppressNextAnchorRestore) {
        this.pendingScrollAnchor = null;
      } else if (prevRows && prevRows.length > 0) {
        const vp = this.renderRoot?.querySelector<HTMLElement>('.viewport');
        const effectiveClientHeight =
          vp && vp.clientHeight > 0 ? vp.clientHeight : this.viewportHeight;
        this.pendingScrollAnchor = captureVirtualScrollAnchor({
          prevRows,
          prevScrollTop: this.lastScrollTop,
          viewportClientHeight: effectiveClientHeight,
          prevPinnedToBottom: this.pinnedToBottom,
          rowHeightPx: ROW_HEIGHT_PX,
          headerHeightPx: HEADER_HEIGHT_PX,
        });
      } else {
        this.pendingScrollAnchor = null;
      }
    }
    if (changed.has('rows') || changed.has('selectedRowKeys')) {
      this.cachedSelectionStats = computeBulkSelectionStats(
        this.cachedDataRowKeys,
        this.selectedRowKeys,
      );
      if (this.selectedRowKeys.size === 0 && !this.selectedTransactionId) {
        this.selectionAnchorKey = '';
      }
    }
  }

  protected firstUpdated(): void {
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    if (!vp) return;
    if (vp.clientHeight > 0) this.viewportHeight = vp.clientHeight;
    if (vp.clientWidth > 0) this.isNarrow = vp.clientWidth < 760;
    if (this.selectedTransactionId) this.scrollToSelectedRow();
    else if (this.pinnedToBottom) this.applyScrollToBottom();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        const width = Math.round(rect?.width ?? this.clientWidth);
        const height = Math.round(vp.clientHeight || rect?.height || 0);
        if (width > 0) this.isNarrow = width < 760;
        if (height > 0 && height !== this.viewportHeight) {
          this.viewportHeight = height;
          if (this.pinnedToBottom) this.applyScrollToBottom();
        }
      });
      this.resizeObserver.observe(this);
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const wasSuppressed = this.suppressNextAnchorRestore;
    this.suppressNextAnchorRestore = false;
    if (!changed.has('rows')) return;

    if (wasSuppressed) {
      this.pendingScrollAnchor = null;
      if (this.pinnedToBottom) this.applyScrollToBottom();
      return;
    }

    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    const effectiveHeight = vp && vp.clientHeight > 0 ? vp.clientHeight : this.viewportHeight;
    const action = resolveAnchoredScrollTop({
      anchor: this.pendingScrollAnchor,
      newRows: this.rows,
      viewportClientHeight: effectiveHeight,
      currentPinnedToBottom: this.pinnedToBottom,
      rowHeightPx: ROW_HEIGHT_PX,
      headerHeightPx: HEADER_HEIGHT_PX,
    });
    this.pendingScrollAnchor = null;

    if (action.mode === 'pin-bottom' || (action.mode === 'scroll-top' && action.pinnedToBottom)) {
      this.pinnedToBottom = true;
      this.applyScrollToBottom();
    } else if (action.mode === 'scroll-top') {
      this.pinnedToBottom = false;
      this.applyScrollPosition(action.scrollTop, false);
    }
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
  }

  private applyScrollPosition(targetScrollTop: number, pinBottom: boolean): void {
    const seq = ++this.scrollJobSeq;
    const clamped = Math.max(0, targetScrollTop);
    this.syncWindowFromScrollTop(clamped);
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    if (vp) {
      vp.scrollTop = pinBottom ? Math.max(clamped, vp.scrollHeight) : clamped;
      this.lastScrollTop = vp.scrollTop;
    }
    void this.updateComplete.then(() => {
      if (seq !== this.scrollJobSeq || (pinBottom && !this.pinnedToBottom)) return;
      const latestVp = this.renderRoot.querySelector<HTMLElement>('.viewport');
      if (latestVp) {
        latestVp.scrollTop = pinBottom ? latestVp.scrollHeight : clamped;
        this.syncWindowFromScrollTop(latestVp.scrollTop);
      }
    });
  }

  private applyScrollToBottom(): void {
    const bodyHeight = this.bodyHeight(this.renderRoot.querySelector<HTMLElement>('.viewport'));
    this.applyScrollPosition(Math.max(0, this.rows.length * ROW_HEIGHT_PX - bodyHeight), true);
  }

  private ensureRowIndexVisible(index: number): void {
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    if (!vp || index < 0) return;
    const rowTop = index * ROW_HEIGHT_PX;
    const rowBottom = rowTop + ROW_HEIGHT_PX;
    const visibleTop = vp.scrollTop;
    const visibleBottom =
      vp.scrollTop + Math.max(ROW_HEIGHT_PX, vp.clientHeight - HEADER_HEIGHT_PX);

    if (rowTop < visibleTop) {
      this.pinnedToBottom = false;
      vp.scrollTop = rowTop;
      this.syncWindowFromScrollTop(vp.scrollTop);
    } else if (rowBottom > visibleBottom) {
      vp.scrollTop = rowBottom - (visibleBottom - visibleTop);
      this.syncWindowFromScrollTop(vp.scrollTop);
    }
  }

  private handleScroll = (ev: Event): void => {
    const el = ev.currentTarget as HTMLElement;
    const currentTop = el.scrollTop;
    const prevTop = this.lastScrollTop;

    if (el.clientHeight > 0 && el.clientHeight !== this.viewportHeight) {
      this.viewportHeight = el.clientHeight;
    }

    if (currentTop < prevTop - 1) {
      this.pinnedToBottom = false;
    } else if (el.scrollHeight > 0 && el.clientHeight > 0) {
      const distanceFromBottom = el.scrollHeight - (currentTop + el.clientHeight);
      this.pinnedToBottom = distanceFromBottom <= 2;
    }

    this.syncWindowFromScrollTop(currentTop);
  };

  private handleKeyDown = (ev: KeyboardEvent): void => {
    if (this.rows.length === 0) return;
    const target = ev.target as HTMLElement | null;
    const isInteractiveTarget = Boolean(target?.closest('button, a, input, select, textarea'));
    const idx = findSelectedRegisterRowIndex(
      this.rows,
      this.selectedTransactionId,
      this.selectedSplitId,
    );
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const adjIdx = findAdjacentRegisterDataRowIndex(
        this.rows,
        idx,
        ev.key === 'ArrowDown' ? 1 : -1,
      );
      if (adjIdx >= 0 && isRegisterDataRow(this.rows[adjIdx])) {
        this.ensureRowIndexVisible(adjIdx);
        this.emit('select-row', this.rows[adjIdx]);
      }
    } else if (!isInteractiveTarget && idx >= 0 && isRegisterDataRow(this.rows[idx])) {
      const item = this.rows[idx];
      if (
        (ev.key === 'c' || ev.key === 'C' || ev.key === ' ') &&
        item.reconcileState !== 'frozen' &&
        item.reconcileState !== 'reconciled'
      ) {
        ev.preventDefault();
        this.emit('toggle-reconcile', item);
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        this.emit('edit-row', item);
      }
    }
  };

  private emit<T>(eventName: string, detail: T): void {
    this.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true, composed: true }));
  }

  private resolveEffectiveAnchorKey(): string {
    if (this.selectionAnchorKey && this.cachedDataRowKeys.includes(this.selectionAnchorKey)) {
      return this.selectionAnchorKey;
    }
    if (!this.selectedTransactionId) return '';
    const exact = this.selectedSplitId
      ? `${this.selectedTransactionId}:${this.selectedSplitId}`
      : '';
    if (exact && this.cachedDataRowKeys.includes(exact)) return exact;
    return this.cachedDataRowKeys.find((k) => k.startsWith(`${this.selectedTransactionId}:`)) ?? '';
  }

  private applyBulkSelectionClick(row: RegisterRow, shiftKey: boolean): void {
    const res = computeBulkSelectionUpdate({
      dataRowKeys: this.cachedDataRowKeys,
      selectedRowKeys: this.selectedRowKeys,
      anchorKey: shiftKey ? this.resolveEffectiveAnchorKey() : this.selectionAnchorKey,
      clickedKey: registerRowCompositeKey(row),
      shiftKey,
    });
    this.selectionAnchorKey = res.nextAnchorKey;
    this.emit('bulk-selection-change', { selectedKeys: res.nextKeys });
  }

  private handleRowClick(row: RegisterRow, ev: MouseEvent): void {
    if (this.showSelectionColumn && (ev.shiftKey || ev.metaKey || ev.ctrlKey)) {
      this.applyBulkSelectionClick(row, ev.shiftKey);
      return;
    }
    this.selectionAnchorKey = registerRowCompositeKey(row);
    this.emit('select-row', row);
  }

  private handleToggleSelectAll(ev: MouseEvent): void {
    ev.stopPropagation();
    this.emit('bulk-selection-change', {
      selectedKeys: this.cachedSelectionStats.allSelected ? [] : [...this.cachedDataRowKeys],
    });
  }

  public scrollToBottom(): void {
    this.suppressNextAnchorRestore = this.isUpdatePending;
    this.pendingScrollAnchor = null;
    this.pinnedToBottom = true;
    this.applyScrollToBottom();
  }

  public scrollToSelectedRow(): void {
    const idx = findSelectedRegisterRowIndex(
      this.rows,
      this.selectedTransactionId,
      this.selectedSplitId,
    );
    if (idx < 0) return;
    this.suppressNextAnchorRestore = this.isUpdatePending;
    this.pendingScrollAnchor = null;
    this.pinnedToBottom = false;
    const bodyHeight = this.bodyHeight(this.renderRoot.querySelector<HTMLElement>('.viewport'));
    this.applyScrollPosition(
      Math.max(0, idx * ROW_HEIGHT_PX - Math.floor((bodyHeight - ROW_HEIGHT_PX) / 2)),
      false,
    );
  }

  private renderSpacer(heightPx: number, colSpan: number) {
    return heightPx > 0
      ? html`<tr aria-hidden="true">
          <td colspan=${colSpan} class="spacer-cell" style="height:${heightPx}px"></td>
        </tr>`
      : nothing;
  }

  private renderDisplayRow(
    item: RegisterDisplayItem,
    absIdx: number,
    colSpan: number,
    ccy: CurrencyFormatSpec | string,
  ) {
    if (isRegisterReconciliationDivider(item)) {
      return renderReconciliationDividerRow(
        item,
        colSpan,
        ccy,
        this.smallestFraction,
        this.accountType,
        this.rowCallbacks,
      );
    }
    if (isRegisterScheduledRow(item)) {
      return renderScheduledDueRow(
        item,
        ccy,
        this.smallestFraction,
        this.accountType,
        this.showSelectionColumn,
        this.rowCallbacks,
      );
    }
    const sel = isRegisterRowSelected(item, this.selectedTransactionId, this.selectedSplitId);
    const bulkSel = this.selectedRowKeys.has(registerRowCompositeKey(item));
    return renderRegisterTransactionRow(
      item,
      absIdx % 2 === 1,
      sel,
      bulkSel,
      this.showSelectionColumn,
      ccy,
      this.smallestFraction,
      this.accountType,
      this.activeReconcileStatementDate,
      this.tagsById,
      this.payeesById,
      this.rowCallbacks,
    );
  }

  protected render() {
    const totalRows = this.rows.length;
    const visibleCount = Math.ceil(this.viewportHeight / ROW_HEIGHT_PX) + OVERSCAN_ROWS * 2;
    const startIdx = Math.min(this.windowStartIdx, Math.max(0, totalRows - visibleCount));
    const endIdx = Math.min(totalRows, startIdx + visibleCount);
    const topSpacerPx = startIdx * ROW_HEIGHT_PX;
    const bottomSpacerPx = Math.max(0, (totalRows - endIdx) * ROW_HEIGHT_PX);
    const slice = this.rows.slice(startIdx, endIdx);
    const ccyTarget = this.currencySpec ?? this.currencyId;
    const colSpan = (this.isNarrow ? 7 : 9) + (this.showSelectionColumn ? 1 : 0);
    const colLabels = registerColumnLabelsForAccount(this.accountType);
    const { allSelected, someSelected } = this.cachedSelectionStats;

    return html`
      <div
        class="viewport"
        tabindex="0"
        role="region"
        aria-label=${this.ariaLabel}
        @scroll=${this.handleScroll}
        @keydown=${this.handleKeyDown}
      >
        <table>
          <thead>
            <tr>
              ${
                this.showSelectionColumn
                  ? html`<th scope="col" class="col-sel">
                      <input
                        type="checkbox"
                        class="sel-checkbox"
                        data-testid="ledger-select-all-checkbox"
                        aria-label="Select all visible rows"
                        ?disabled=${this.cachedDataRowKeys.length === 0}
                        .checked=${live(allSelected)}
                        .indeterminate=${live(someSelected && !allSelected)}
                        @click=${(e: MouseEvent) => this.handleToggleSelectAll(e)}
                      />
                    </th>`
                  : nothing
              }
              <th scope="col" class="col-date">Date</th>
              <th scope="col" class="col-num">No.</th>
              <th scope="col" class="col-payee">Payee</th>
              <th scope="col" class="col-cat">Category / Transfer</th>
              <th scope="col" class="col-memo">Memo / Tags</th>
              <th
                scope="col"
                class="col-rec"
                title="Reconcile status (Not reconciled, Cleared, Reconciled, Frozen)"
              >
                C/R
              </th>
              <th scope="col" class="col-amt te-num">${colLabels.decreaseLabel}</th>
              <th scope="col" class="col-amt te-num">${colLabels.increaseLabel}</th>
              <th scope="col" class="col-bal te-num">${colLabels.balanceLabel}</th>
            </tr>
          </thead>
          <tbody>
            ${
              totalRows === 0
                ? html`<tr class="empty-row">
                    <td colspan=${colSpan}>No matching transactions in this register.</td>
                  </tr>`
                : html`
                    ${this.renderSpacer(topSpacerPx, colSpan)}
                    ${repeat(slice, getDisplayItemAnchorKey, (item, i) =>
                      this.renderDisplayRow(item, startIdx + i, colSpan, ccyTarget),
                    )}
                    ${this.renderSpacer(bottomSpacerPx, colSpan)}
                  `
            }
          </tbody>
        </table>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-virtual-ledger': TeVirtualLedger;
  }
}
