// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * High-density virtualized double-entry account register (`<te-virtual-ledger>`).
 *
 * Renders 50,000+ rows at 60fps using fixed-height row windowing with `ResizeObserver`
 * viewport measurement, `${transactionId}:${splitId}` composite row selection, automatic
 * keyboard scroll-into-view, and `@container` responsive column adaptation.
 */

import {
  absRational,
  formatMoney,
  isNegativeRational,
  isPositiveRational,
  isRegisterDataRow,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  type CurrencyFormatSpec,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterScheduledRow,
  type Tag,
} from '@twinentry/core';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { teVirtualLedgerCss } from './te-virtual-ledger.css.js';
import { teTokensCss } from './tokens.css.js';

const ROW_HEIGHT_PX = 31;
const HEADER_HEIGHT_PX = 30;
const OVERSCAN_ROWS = 18;

@customElement('te-virtual-ledger')
export class TeVirtualLedger extends LitElement {
  static styles = [teTokensCss, teVirtualLedgerCss];

  @property({ attribute: false })
  public rows: readonly RegisterDisplayItem[] = [];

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

  private resizeObserver?: ResizeObserver;

  private computeStartIdxForScrollTop(scrollTop: number): number {
    return Math.max(0, Math.floor(scrollTop / ROW_HEIGHT_PX) - OVERSCAN_ROWS);
  }

  private syncWindowFromScrollTop(scrollTop: number): void {
    const clampedTop = Math.max(0, scrollTop);
    this.lastScrollTop = clampedTop;
    const nextStart = this.computeStartIdxForScrollTop(clampedTop);
    if (nextStart !== this.windowStartIdx) {
      this.windowStartIdx = nextStart;
    }
  }

  protected firstUpdated(): void {
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    if (!vp) return;
    if (vp.clientHeight > 0) {
      this.viewportHeight = vp.clientHeight;
    }
    if (vp.clientWidth > 0) {
      this.isNarrow = vp.clientWidth < 760;
    }
    if (this.selectedTransactionId) {
      this.scrollToSelectedRow();
    } else if (this.pinnedToBottom) {
      this.applyScrollToBottom();
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        const height = Math.round(rect?.height ?? vp.clientHeight);
        const width = Math.round(rect?.width ?? vp.clientWidth);
        if (width > 0) {
          const narrow = width < 760;
          if (narrow !== this.isNarrow) {
            this.isNarrow = narrow;
          }
        }
        if (height > 0 && height !== this.viewportHeight) {
          this.viewportHeight = height;
          if (this.pinnedToBottom) {
            this.applyScrollToBottom();
          }
        }
      });
      this.resizeObserver.observe(vp);
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has('rows') && this.pinnedToBottom) {
      this.applyScrollToBottom();
    }
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
  }

  private isRowSelected(row: RegisterRow): boolean {
    if (!this.selectedTransactionId) return false;
    if (this.selectedSplitId) {
      return (
        row.transactionId === this.selectedTransactionId && row.splitId === this.selectedSplitId
      );
    }
    return row.transactionId === this.selectedTransactionId;
  }

  private findSelectedRowIndex(): number {
    if (!this.selectedTransactionId) return -1;
    if (this.selectedSplitId) {
      const exact = this.rows.findIndex(
        (r) =>
          isRegisterDataRow(r) &&
          r.transactionId === this.selectedTransactionId &&
          r.splitId === this.selectedSplitId,
      );
      if (exact >= 0) return exact;
    }
    return this.rows.findIndex(
      (r) => isRegisterDataRow(r) && r.transactionId === this.selectedTransactionId,
    );
  }

  private findAdjacentDataRowIndex(fromIdx: number, delta: 1 | -1): number {
    if (this.rows.length === 0) return -1;
    let cursor = fromIdx < 0 ? (delta > 0 ? 0 : this.rows.length - 1) : fromIdx + delta;
    while (cursor >= 0 && cursor < this.rows.length) {
      if (isRegisterDataRow(this.rows[cursor])) {
        return cursor;
      }
      cursor += delta;
    }
    return fromIdx;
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
    const idx = this.findSelectedRowIndex();

    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      const nextIdx = this.findAdjacentDataRowIndex(idx, 1);
      if (nextIdx >= 0 && isRegisterDataRow(this.rows[nextIdx])) {
        this.ensureRowIndexVisible(nextIdx);
        this.emitSelect(this.rows[nextIdx]);
      }
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      const prevIdx = this.findAdjacentDataRowIndex(idx, -1);
      if (prevIdx >= 0 && isRegisterDataRow(this.rows[prevIdx])) {
        this.ensureRowIndexVisible(prevIdx);
        this.emitSelect(this.rows[prevIdx]);
      }
    } else if (
      !isInteractiveTarget &&
      (ev.key === 'c' || ev.key === 'C' || ev.key === ' ') &&
      idx >= 0
    ) {
      ev.preventDefault();
      const item = this.rows[idx];
      if (
        isRegisterDataRow(item) &&
        item.reconcileState !== 'frozen' &&
        item.reconcileState !== 'reconciled'
      ) {
        this.emitToggleReconcile(item);
      }
    } else if (!isInteractiveTarget && ev.key === 'Enter' && idx >= 0) {
      ev.preventDefault();
      const item = this.rows[idx];
      if (isRegisterDataRow(item)) {
        this.emitEdit(item);
      }
    }
  };

  private emitScheduledAction(
    eventName: 'enter-schedule' | 'enter-schedule-edit' | 'skip-schedule',
    row: RegisterScheduledRow,
  ): void {
    this.dispatchEvent(
      new CustomEvent(eventName, {
        detail: {
          scheduleId: row.scheduleId,
          name: row.name,
          rawDueDate: row.rawDueDate,
          adjustedDueDate: row.adjustedDueDate,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitSelect(row: RegisterRow): void {
    this.dispatchEvent(
      new CustomEvent('select-row', { detail: row, bubbles: true, composed: true }),
    );
  }

  private emitEdit(row: RegisterRow): void {
    this.dispatchEvent(new CustomEvent('edit-row', { detail: row, bubbles: true, composed: true }));
  }

  private emitToggleReconcile(row: RegisterRow): void {
    this.dispatchEvent(
      new CustomEvent('toggle-reconcile', { detail: row, bubbles: true, composed: true }),
    );
  }

  private emitNavigatePayee(row: RegisterRow): void {
    if (!row.payeeId) return;
    this.dispatchEvent(
      new CustomEvent('navigate-payee', {
        detail: { payeeId: row.payeeId, transactionId: row.transactionId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitNavigateCounterAccount(
    transactionId: string,
    accountId: string,
    splitId: string,
  ): void {
    this.dispatchEvent(
      new CustomEvent('navigate-counter-account', {
        detail: { accountId, transactionId, splitId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private applyScrollToBottom(): void {
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    const bodyHeight = Math.max(
      ROW_HEIGHT_PX,
      (vp && vp.clientHeight > 0 ? vp.clientHeight : this.viewportHeight) - HEADER_HEIGHT_PX,
    );
    const targetScrollTop = Math.max(0, this.rows.length * ROW_HEIGHT_PX - bodyHeight);
    this.syncWindowFromScrollTop(targetScrollTop);
    if (vp) {
      vp.scrollTop = Math.max(targetScrollTop, vp.scrollHeight);
      this.lastScrollTop = vp.scrollTop;
    }
    void this.updateComplete.then(() => {
      if (!this.pinnedToBottom) return;
      const latestVp = this.renderRoot.querySelector<HTMLElement>('.viewport');
      if (latestVp) {
        latestVp.scrollTop = latestVp.scrollHeight;
        this.syncWindowFromScrollTop(latestVp.scrollTop);
      }
    });
  }

  public scrollToBottom(): void {
    this.pinnedToBottom = true;
    this.applyScrollToBottom();
  }

  public scrollToSelectedRow(): void {
    const idx = this.findSelectedRowIndex();
    if (idx < 0) return;
    this.pinnedToBottom = false;
    const vp = this.renderRoot.querySelector<HTMLElement>('.viewport');
    const bodyHeight = Math.max(
      ROW_HEIGHT_PX,
      (vp && vp.clientHeight > 0 ? vp.clientHeight : this.viewportHeight) - HEADER_HEIGHT_PX,
    );
    const centeredTop = Math.max(
      0,
      idx * ROW_HEIGHT_PX - Math.floor((bodyHeight - ROW_HEIGHT_PX) / 2),
    );
    this.syncWindowFromScrollTop(centeredTop);
    if (vp) {
      vp.scrollTop = centeredTop;
    }
    void this.updateComplete.then(() => {
      const latestVp = this.renderRoot.querySelector<HTMLElement>('.viewport');
      if (latestVp) {
        latestVp.scrollTop = centeredTop;
        this.lastScrollTop = latestVp.scrollTop;
      }
    });
  }

  protected render() {
    const totalRows = this.rows.length;
    const visibleCount = Math.ceil(this.viewportHeight / ROW_HEIGHT_PX) + OVERSCAN_ROWS * 2;
    const maxStartIdx = Math.max(0, totalRows - visibleCount);
    const startIdx = Math.min(this.windowStartIdx, maxStartIdx);
    const endIdx = Math.min(totalRows, startIdx + visibleCount);

    const topSpacerPx = startIdx * ROW_HEIGHT_PX;
    const bottomSpacerPx = Math.max(0, (totalRows - endIdx) * ROW_HEIGHT_PX);
    const slice = this.rows.slice(startIdx, endIdx);
    const ccyTarget = this.currencySpec ?? this.currencyId;
    const colSpan = this.isNarrow ? 7 : 9;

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
              <th scope="col" class="col-amt te-num">Decrease</th>
              <th scope="col" class="col-amt te-num">Increase</th>
              <th scope="col" class="col-bal te-num">Balance</th>
            </tr>
          </thead>
          <tbody>
            ${
              totalRows === 0
                ? html`<tr class="empty-row">
                    <td colspan=${colSpan}>No matching transactions in this register.</td>
                  </tr>`
                : html`
                    ${
                      topSpacerPx > 0
                        ? html`<tr aria-hidden="true">
                            <td
                              colspan=${colSpan}
                              style="height:${topSpacerPx}px;padding:0;border:none"
                            ></td>
                          </tr>`
                        : nothing
                    }
                    ${repeat(
                      slice,
                      (item) =>
                        isRegisterReconciliationDivider(item) || isRegisterScheduledRow(item)
                          ? item.key
                          : `${item.transactionId}:${item.splitId}`,
                      (item, sliceIdx) => {
                        if (isRegisterReconciliationDivider(item)) {
                          return html`
                            <tr
                              class="rec-divider-row"
                              data-testid="reconcile-divider-${item.statementDate}"
                            >
                              <td colspan=${colSpan} class="rec-divider-cell">
                                <span class="rec-divider-inner">
                                  <span class="rec-divider-badge">
                                    ✓ Reconciled ${item.statementDate}
                                  </span>
                                  <span class="rec-divider-right">
                                    <span class="te-num">
                                      Statement Balance:
                                      <strong>
                                        ${formatMoney(
                                          item.endingBalance,
                                          ccyTarget,
                                          this.smallestFraction,
                                        )}
                                      </strong>
                                    </span>
                                    <button
                                      type="button"
                                      class="rec-divider-link"
                                      data-testid="reconcile-divider-report-btn-${item.statementDate}"
                                      title="Open reconciliation report for ${item.statementDate}"
                                      @click=${(e: Event) => {
                                        e.stopPropagation();
                                        this.dispatchEvent(
                                          new CustomEvent('select-reconcile-divider', {
                                            detail: { statementDate: item.statementDate },
                                            bubbles: true,
                                            composed: true,
                                          }),
                                        );
                                      }}
                                    >
                                      Report →
                                    </button>
                                  </span>
                                </span>
                              </td>
                            </tr>
                          `;
                        }
                        if (isRegisterScheduledRow(item)) {
                          const decreaseStr = isNegativeRational(item.amount)
                            ? formatMoney(
                                absRational(item.amount),
                                ccyTarget,
                                this.smallestFraction,
                              )
                            : '';
                          const increaseStr = isPositiveRational(item.amount)
                            ? formatMoney(item.amount, ccyTarget, this.smallestFraction)
                            : '';
                          const projBalStr = formatMoney(
                            item.projectedBalance,
                            ccyTarget,
                            this.smallestFraction,
                          );
                          const statusLabel = item.isOverdue
                            ? `Overdue ${Math.abs(item.daysFromReference)}d`
                            : 'Due today';

                          return html`
                            <tr
                              class="sched-due-row ${item.isOverdue ? 'overdue' : ''}"
                              data-testid="ledger-sched-row-${item.scheduleId}"
                              title="Scheduled transaction (${statusLabel}) — double-click to review & post"
                              @dblclick=${() =>
                                this.emitScheduledAction('enter-schedule-edit', item)}
                            >
                              <td class="col-date">${item.adjustedDueDate}</td>
                              <td class="col-num">
                                <span class="sched-pill ${item.isOverdue ? 'overdue' : 'today'}">
                                  ${item.isOverdue ? 'Overdue' : 'Due'}
                                </span>
                              </td>
                              <td class="col-payee" title=${item.name}>
                                <span
                                  class="sched-narrow-only sched-pill ${item.isOverdue ? 'overdue' : 'today'}"
                                >
                                  ${item.isOverdue ? 'Overdue' : 'Due'}
                                </span>
                                <strong>${item.name}</strong>
                                ${
                                  item.payeeName && item.payeeName !== item.name
                                    ? html` · ${item.payeeName}`
                                    : nothing
                                }
                                ${
                                  item.overdueCount > 1
                                    ? html` <span class="sched-pill">×${item.overdueCount}</span>`
                                    : nothing
                                }
                                <span class="sched-narrow-only sched-inline-actions">
                                  <button
                                    type="button"
                                    class="sched-act-btn primary"
                                    @click=${(e: Event) => {
                                      e.stopPropagation();
                                      this.emitScheduledAction('enter-schedule', item);
                                    }}
                                  >
                                    ${item.fixed ? 'Post' : 'Review…'}
                                  </button>
                                  <button
                                    type="button"
                                    class="sched-act-btn"
                                    @click=${(e: Event) => {
                                      e.stopPropagation();
                                      this.emitScheduledAction('skip-schedule', item);
                                    }}
                                  >
                                    Skip
                                  </button>
                                </span>
                              </td>
                              <td class="col-cat" title=${item.counterAccountLabel}>
                                ${item.counterAccountLabel}
                              </td>
                              <td class="col-memo">
                                <span class="sched-inline-actions">
                                  <button
                                    type="button"
                                    class="sched-act-btn primary"
                                    data-testid="ledger-inline-post-${item.scheduleId}"
                                    title=${
                                      item.fixed
                                        ? 'Post this scheduled transaction immediately'
                                        : 'Review and post this variable scheduled transaction'
                                    }
                                    @click=${(e: Event) => {
                                      e.stopPropagation();
                                      this.emitScheduledAction('enter-schedule', item);
                                    }}
                                  >
                                    ${item.fixed ? 'Post' : 'Review & Post…'}
                                  </button>
                                  ${
                                    item.fixed
                                      ? html`
                                          <button
                                            type="button"
                                            class="sched-act-btn"
                                            data-testid="ledger-inline-adjust-${item.scheduleId}"
                                            title="Adjust date, accounts, or amounts before posting"
                                            @click=${(e: Event) => {
                                              e.stopPropagation();
                                              this.emitScheduledAction('enter-schedule-edit', item);
                                            }}
                                          >
                                            Adjust…
                                          </button>
                                        `
                                      : nothing
                                  }
                                  <button
                                    type="button"
                                    class="sched-act-btn"
                                    data-testid="ledger-inline-skip-${item.scheduleId}"
                                    title="Skip this occurrence"
                                    @click=${(e: Event) => {
                                      e.stopPropagation();
                                      this.emitScheduledAction('skip-schedule', item);
                                    }}
                                  >
                                    Skip
                                  </button>
                                </span>
                              </td>
                              <td class="col-rec">
                                <span class="rec-pill scheduled" title="Scheduled (not yet posted)">
                                  S
                                </span>
                              </td>
                              <td class="col-amt te-num te-neg">${decreaseStr}</td>
                              <td class="col-amt te-num te-pos">${increaseStr}</td>
                              <td
                                class="col-bal te-num ${
                                  isNegativeRational(item.projectedBalance) ? 'te-neg' : ''
                                }"
                              >
                                ${projBalStr}
                              </td>
                            </tr>
                          `;
                        }
                        const row = item;
                        const isSelected = this.isRowSelected(row);
                        const isEven = (startIdx + sliceIdx) % 2 === 1;
                        const counterSplits = row.counterSplits ?? [];
                        const recChar =
                          row.reconcileState === 'frozen'
                            ? 'F'
                            : row.reconcileState === 'reconciled'
                              ? 'R'
                              : row.reconcileState === 'cleared'
                                ? 'C'
                                : '·';
                        const decreaseStr = isNegativeRational(row.amount)
                          ? formatMoney(absRational(row.amount), ccyTarget, this.smallestFraction)
                          : '';
                        const increaseStr = isPositiveRational(row.amount)
                          ? formatMoney(row.amount, ccyTarget, this.smallestFraction)
                          : '';
                        const balStr = formatMoney(
                          row.runningBalance,
                          ccyTarget,
                          this.smallestFraction,
                        );

                        return html`
                          <tr
                            class="data-row ${isEven ? 'even' : ''} ${isSelected ? 'selected' : ''}"
                            data-tx-id=${row.transactionId}
                            data-split-id=${row.splitId}
                            aria-selected=${isSelected ? 'true' : 'false'}
                            @click=${() => this.emitSelect(row)}
                            @dblclick=${() => this.emitEdit(row)}
                          >
                            <td class="col-date">${row.postDate}</td>
                            <td class="col-num">${row.number}</td>
                            <td class="col-payee" title=${row.payeeName}>
                              ${
                                row.payeeId && row.payeeName
                                  ? html`<button
                                      type="button"
                                      class="cell-link"
                                      data-testid="ledger-payee-link-${row.transactionId}"
                                      title="View payee ${row.payeeName}"
                                      @click=${(e: Event) => {
                                        e.stopPropagation();
                                        this.emitNavigatePayee(row);
                                      }}
                                    >
                                      ${row.payeeName}
                                    </button>`
                                  : row.payeeName || '—'
                              }
                            </td>
                            <td class="col-cat" title=${row.counterAccountLabel}>
                              ${
                                counterSplits.length === 1
                                  ? html`<button
                                      type="button"
                                      class="cell-link"
                                      data-testid="ledger-counter-link-${row.transactionId}-${counterSplits[0].accountId}"
                                      title="Open ${counterSplits[0].label} ledger at this transaction"
                                      @click=${(e: Event) => {
                                        e.stopPropagation();
                                        this.emitNavigateCounterAccount(
                                          row.transactionId,
                                          counterSplits[0].accountId,
                                          counterSplits[0].splitId,
                                        );
                                      }}
                                    >
                                      ${counterSplits[0].label}
                                    </button>`
                                  : counterSplits.length > 1
                                    ? html`${counterSplits.map(
                                        (cs, csIdx) =>
                                          html`${
                                              csIdx > 0
                                                ? html`<span class="split-sep"> · </span>`
                                                : nothing
                                            }<button
                                              type="button"
                                              class="cell-link"
                                              data-testid="ledger-counter-link-${row.transactionId}-${cs.accountId}"
                                              title="Open ${cs.label} ledger at this transaction"
                                              @click=${(e: Event) => {
                                                e.stopPropagation();
                                                this.emitNavigateCounterAccount(
                                                  row.transactionId,
                                                  cs.accountId,
                                                  cs.splitId,
                                                );
                                              }}
                                            >
                                              ${cs.label}
                                            </button>`,
                                      )}`
                                    : row.counterAccountLabel
                              }
                            </td>
                            <td class="col-memo" title=${row.memo}>
                              ${row.memo}
                              ${row.tagIds.map((tid) => {
                                const tag = this.tagsById[tid];
                                return tag
                                  ? html`<span class="tag-chip">${tag.name}</span>`
                                  : nothing;
                              })}
                            </td>
                            <td class="col-rec">
                              <button
                                type="button"
                                class="rec-pill ${row.reconcileState}"
                                ?disabled=${
                                  row.reconcileState === 'frozen' ||
                                  row.reconcileState === 'reconciled'
                                }
                                title="${
                                  row.reconcileState === 'frozen'
                                    ? 'Frozen split'
                                    : row.reconcileState === 'reconciled'
                                      ? 'Reconciled via statement (open Reconciliations to revert)'
                                      : 'Toggle cleared (C) status'
                                }"
                                aria-label="${
                                  row.reconcileState === 'frozen'
                                    ? 'Frozen split'
                                    : row.reconcileState === 'reconciled'
                                      ? 'Reconciled split'
                                      : `Toggle cleared status for ${row.payeeName || row.postDate}`
                                }"
                                @click=${(e: Event) => {
                                  e.stopPropagation();
                                  if (
                                    row.reconcileState !== 'frozen' &&
                                    row.reconcileState !== 'reconciled'
                                  ) {
                                    this.emitToggleReconcile(row);
                                  }
                                }}
                              >
                                ${recChar}
                              </button>
                            </td>
                            <td class="col-amt te-num te-neg">${decreaseStr}</td>
                            <td class="col-amt te-num te-pos">${increaseStr}</td>
                            <td
                              class="col-bal te-num ${
                                isNegativeRational(row.runningBalance) ? 'te-neg' : ''
                              }"
                            >
                              ${balStr}
                            </td>
                          </tr>
                        `;
                      },
                    )}
                    ${
                      bottomSpacerPx > 0
                        ? html`<tr aria-hidden="true">
                            <td
                              colspan=${colSpan}
                              style="height:${bottomSpacerPx}px;padding:0;border:none"
                            ></td>
                          </tr>`
                        : nothing
                    }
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
