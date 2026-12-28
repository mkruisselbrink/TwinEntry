// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit row renderers for `<te-virtual-ledger>` (completed & in-progress reconciliation
 * divider rows, scheduled due rows, and standard transaction register rows).
 */

import {
  ZERO_RATIONAL,
  absRational,
  formatMoney,
  isLiabilityAccountType,
  isNegativeRational,
  isPositiveRational,
  isRegisterDataRow,
  quantizeRational,
  subRational,
  toDisplayAccountBalance,
  type AccountType,
  type CurrencyFormatSpec,
  type IsoDate,
  type Payee,
  type RegisterDisplayItem,
  type RegisterReconciliationDivider,
  type RegisterRow,
  type RegisterScheduledRow,
  type Tag,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { renderMemoWithPayeeLinks } from './render-memo-links.js';

export interface LedgerRowRenderCallbacks {
  readonly onSelectReconcileDivider: (statementDate: string) => void;
  readonly onScheduledAction: (
    eventName: 'enter-schedule' | 'enter-schedule-edit' | 'skip-schedule',
    row: RegisterScheduledRow,
  ) => void;
  readonly onRowClick: (row: RegisterRow, ev: MouseEvent) => void;
  readonly onToggleRowSelection: (row: RegisterRow, ev: MouseEvent) => void;
  readonly onEditRow: (row: RegisterRow) => void;
  readonly onNavigatePayee: (row: RegisterRow) => void;
  readonly onNavigateCounterAccount: (
    transactionId: string,
    accountId: string,
    splitId: string,
  ) => void;
  readonly onToggleReconcile: (row: RegisterRow) => void;
  readonly onAcceptImport: (row: RegisterRow) => void;
  readonly onUnmatchImport: (row: RegisterRow) => void;
}

/** Builds the canonical `${transactionId}:${splitId}` key for a register data row. */
export function registerRowCompositeKey(
  row: Pick<RegisterRow, 'transactionId' | 'splitId'>,
): string {
  return `${row.transactionId}:${row.splitId}`;
}

/** Extracts composite keys for all data rows in `rows`, skipping dividers and scheduled rows. */
export function extractDataRowKeys(rows: readonly RegisterDisplayItem[]): string[] {
  const keys: string[] = [];
  for (const item of rows) {
    if (isRegisterDataRow(item)) keys.push(registerRowCompositeKey(item));
  }
  return keys;
}

/** Computes header checkbox state (`allSelected` and `someSelected`) in a single short-circuiting pass. */
export function computeBulkSelectionStats(
  dataRowKeys: readonly string[],
  selectedRowKeys: ReadonlySet<string>,
): { readonly allSelected: boolean; readonly someSelected: boolean } {
  if (dataRowKeys.length === 0 || selectedRowKeys.size === 0) {
    return { allSelected: false, someSelected: false };
  }
  let hasSel = false;
  let hasUnsel = false;
  for (const key of dataRowKeys) {
    if (selectedRowKeys.has(key)) hasSel = true;
    else hasUnsel = true;
    if (hasSel && hasUnsel) break;
  }
  return { allSelected: hasSel && !hasUnsel, someSelected: hasSel };
}

/** Computes updated `selectedRowKeys` and next anchor for checkbox/Cmd/Ctrl/Shift selection clicks. */
export function computeBulkSelectionUpdate(params: {
  readonly dataRowKeys: readonly string[];
  readonly selectedRowKeys: ReadonlySet<string>;
  readonly anchorKey: string;
  readonly clickedKey: string;
  readonly shiftKey: boolean;
}): { readonly nextKeys: string[]; readonly nextAnchorKey: string } {
  const next = new Set(params.selectedRowKeys);
  if (params.shiftKey && params.anchorKey) {
    const aIdx = params.dataRowKeys.indexOf(params.anchorKey);
    const bIdx = params.dataRowKeys.indexOf(params.clickedKey);
    if (aIdx >= 0 && bIdx >= 0) {
      const lo = Math.min(aIdx, bIdx);
      const hi = Math.max(aIdx, bIdx);
      for (let i = lo; i <= hi; i++) next.add(params.dataRowKeys[i]);
      return { nextKeys: Array.from(next), nextAnchorKey: params.anchorKey };
    }
  }
  if (next.has(params.clickedKey)) next.delete(params.clickedKey);
  else next.add(params.clickedKey);
  return { nextKeys: Array.from(next), nextAnchorKey: params.clickedKey };
}

function stopClick(fn: () => void) {
  return (e: Event) => {
    e.stopPropagation();
    fn();
  };
}

function preventShiftTextSelect(e: MouseEvent): void {
  if (e.shiftKey) e.preventDefault();
}

function balanceColorClass(
  accountType: AccountType | undefined,
  displayBal: { num: bigint },
): string {
  if (isLiabilityAccountType(accountType)) {
    // Normal owed balance (> 0) uses neutral text; overpayment (< 0) highlights green
    return displayBal.num < 0n ? 'te-pos' : '';
  }
  return displayBal.num < 0n ? 'te-neg' : '';
}

export function renderReconciliationDividerRow(
  item: RegisterReconciliationDivider,
  colSpan: number,
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  accountType: AccountType | undefined,
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
  const isLiability = isLiabilityAccountType(accountType);
  const displayEnding = toDisplayAccountBalance(accountType, item.endingBalance);

  if (item.status === 'in-progress') {
    const displayCleared = toDisplayAccountBalance(
      accountType,
      item.clearedBalance ?? ZERO_RATIONAL,
    );
    const diff = quantizeRational(subRational(displayEnding, displayCleared), smallestFraction);
    const isBalanced = diff.num === 0n;
    const stmtLabel = isLiability ? 'Target Owed' : 'Statement';

    return html`
      <tr
        class="rec-divider-row in-progress ${isBalanced ? 'balanced' : ''}"
        data-testid="reconcile-divider-in-progress"
      >
        <td colspan=${colSpan} class="rec-divider-cell">
          <span class="rec-divider-inner">
            <span class="rec-divider-badge">
              ${isBalanced ? '✓' : '⧗'} Reconciling through ${item.statementDate}
              <span class="rec-divider-sub">· Statement cutoff</span>
            </span>
            <span class="rec-divider-right te-num">
              <span>
                Cleared:
                <strong>${formatMoney(displayCleared, ccyTarget, smallestFraction)}</strong>
              </span>
              <span>
                ${stmtLabel}:
                <strong>${formatMoney(displayEnding, ccyTarget, smallestFraction)}</strong>
              </span>
              <span>
                Diff:
                <strong>${formatMoney(diff, ccyTarget, smallestFraction)}</strong>
              </span>
            </span>
          </span>
        </td>
      </tr>
    `;
  }

  return html`
    <tr class="rec-divider-row" data-testid="reconcile-divider-${item.statementDate}">
      <td colspan=${colSpan} class="rec-divider-cell">
        <span class="rec-divider-inner">
          <span class="rec-divider-badge">✓ Reconciled ${item.statementDate}</span>
          <span class="rec-divider-right">
            <span class="te-num">
              ${isLiability ? 'Statement Balance Owed:' : 'Statement Balance:'}
              <strong>${formatMoney(displayEnding, ccyTarget, smallestFraction)}</strong>
            </span>
            <button
              type="button"
              class="rec-divider-link"
              data-testid="reconcile-divider-report-btn-${item.statementDate}"
              title="Open reconciliation report for ${item.statementDate}"
              @click=${stopClick(() => callbacks.onSelectReconcileDivider(item.statementDate))}
            >
              Report →
            </button>
          </span>
        </span>
      </td>
    </tr>
  `;
}

export function renderScheduledDueRow(
  item: RegisterScheduledRow,
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  accountType: AccountType | undefined,
  showSelectionColumn: boolean,
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
  const decreaseStr = isNegativeRational(item.amount)
    ? formatMoney(absRational(item.amount), ccyTarget, smallestFraction)
    : '';
  const increaseStr = isPositiveRational(item.amount)
    ? formatMoney(item.amount, ccyTarget, smallestFraction)
    : '';
  const displayProjBal = toDisplayAccountBalance(accountType, item.projectedBalance);
  const projBalStr = formatMoney(displayProjBal, ccyTarget, smallestFraction);
  const statusLabel = item.isOverdue ? `Overdue ${Math.abs(item.daysFromReference)}d` : 'Due today';

  return html`
    <tr
      class="sched-due-row ${item.isOverdue ? 'overdue' : ''}"
      data-testid="ledger-sched-row-${item.scheduleId}"
      title="Scheduled transaction (${statusLabel}) — double-click to review & post"
      @dblclick=${() => callbacks.onScheduledAction('enter-schedule-edit', item)}
    >
      ${showSelectionColumn ? html`<td class="col-sel"></td>` : nothing}
      <td class="col-date">${item.adjustedDueDate}</td>
      <td class="col-num">
        <span class="sched-pill ${item.isOverdue ? 'overdue' : 'today'}">
          ${item.isOverdue ? 'Overdue' : 'Due'}
        </span>
      </td>
      <td class="col-payee" title="${item.name} (${statusLabel})">
        <strong>${item.name}</strong>
        ${item.payeeName && item.payeeName !== item.name ? html` · ${item.payeeName}` : nothing}
        ${item.overdueCount > 1 ? html` <span class="sched-pill">×${item.overdueCount}</span>` : nothing}
      </td>
      <td class="col-cat" title=${item.counterAccountLabel}>
        <span class="sched-wide-only">${item.counterAccountLabel}</span>
        <span class="sched-narrow-only sched-inline-actions">
          <button
            type="button"
            class="sched-act-btn primary"
            @click=${stopClick(() => callbacks.onScheduledAction('enter-schedule', item))}
          >
            ${item.fixed ? 'Post' : 'Review…'}
          </button>
          ${
            item.fixed
              ? html`<button
                  type="button"
                  class="sched-act-btn"
                  title="Adjust date, accounts, or amounts before posting"
                  @click=${stopClick(() => callbacks.onScheduledAction('enter-schedule-edit', item))}
                >
                  Adj…
                </button>`
              : nothing
          }
          <button
            type="button"
            class="sched-act-btn"
            @click=${stopClick(() => callbacks.onScheduledAction('skip-schedule', item))}
          >
            Skip
          </button>
        </span>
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
            @click=${stopClick(() => callbacks.onScheduledAction('enter-schedule', item))}
          >
            ${item.fixed ? 'Post' : 'Review & Post…'}
          </button>
          ${
            item.fixed
              ? html`<button
                  type="button"
                  class="sched-act-btn"
                  data-testid="ledger-inline-adjust-${item.scheduleId}"
                  title="Adjust date, accounts, or amounts before posting"
                  @click=${stopClick(() => callbacks.onScheduledAction('enter-schedule-edit', item))}
                >
                  Adjust…
                </button>`
              : nothing
          }
          <button
            type="button"
            class="sched-act-btn"
            data-testid="ledger-inline-skip-${item.scheduleId}"
            title="Skip this occurrence"
            @click=${stopClick(() => callbacks.onScheduledAction('skip-schedule', item))}
          >
            Skip
          </button>
        </span>
      </td>
      <td class="col-rec">
        <span class="rec-pill scheduled" title="Scheduled (not yet posted)">S</span>
      </td>
      <td class="col-amt te-num te-neg">${decreaseStr}</td>
      <td class="col-amt te-num te-pos">${increaseStr}</td>
      <td class="col-bal te-num ${balanceColorClass(accountType, displayProjBal)}">
        ${projBalStr}
      </td>
    </tr>
  `;
}

export function renderRegisterTransactionRow(
  row: RegisterRow,
  isEven: boolean,
  isSelected: boolean,
  isBulkSelected: boolean,
  showSelectionColumn: boolean,
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  accountType: AccountType | undefined,
  activeReconcileStatementDate: IsoDate,
  tagsById: Readonly<Record<string, Tag>>,
  payeesById: Readonly<Record<string, Payee>>,
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
  const counterSplits = row.counterSplits ?? [];
  const recChar = { frozen: 'F', reconciled: 'R', cleared: 'C', 'not-reconciled': '·' }[
    row.reconcileState
  ];
  const decreaseStr = isNegativeRational(row.amount)
    ? formatMoney(absRational(row.amount), ccyTarget, smallestFraction)
    : '';
  const increaseStr = isPositiveRational(row.amount)
    ? formatMoney(row.amount, ccyTarget, smallestFraction)
    : '';
  const displayBal = toDisplayAccountBalance(accountType, row.runningBalance);
  const balStr = formatMoney(displayBal, ccyTarget, smallestFraction);
  const isIncludedInActiveReconcile = Boolean(
    activeReconcileStatementDate &&
    row.reconcileState === 'cleared' &&
    row.postDate <= activeReconcileStatementDate,
  );
  const isLocked = row.reconcileState === 'frozen' || row.reconcileState === 'reconciled';

  return html`
    <tr
      class="data-row ${isEven ? 'even' : ''} ${isIncludedInActiveReconcile ? 'reconcile-included' : ''} ${isSelected ? 'selected' : ''} ${isBulkSelected ? 'bulk-selected' : ''} ${row.isVoided ? 'voided-row' : ''} ${row.isVoidReversal ? 'void-reversal-row' : ''}"
      data-tx-id=${row.transactionId}
      data-split-id=${row.splitId}
      aria-selected=${isSelected || isBulkSelected ? 'true' : 'false'}
      @mousedown=${preventShiftTextSelect}
      @click=${(e: MouseEvent) => callbacks.onRowClick(row, e)}
      @dblclick=${() => callbacks.onEditRow(row)}
    >
      ${
        showSelectionColumn
          ? html`<td class="col-sel">
              <input
                type="checkbox"
                class="sel-checkbox"
                data-testid="ledger-row-checkbox-${row.transactionId}-${row.splitId}"
                aria-label="Select ${row.payeeName || row.postDate} (${row.postDate})"
                .checked=${live(isBulkSelected)}
                @mousedown=${preventShiftTextSelect}
                @click=${(e: MouseEvent) => {
                  e.stopPropagation();
                  callbacks.onToggleRowSelection(row, e);
                }}
              />
            </td>`
          : nothing
      }
      <td class="col-date">${row.postDate}</td>
      <td class="col-num">${row.number}</td>
      <td class="col-payee" title=${row.payeeName}>
        <span class="payee-cell-inner">
          ${
            row.payeeId && row.payeeName
              ? html`<button
                  type="button"
                  class="cell-link"
                  data-testid="ledger-payee-link-${row.transactionId}"
                  title="View payee ${row.payeeName}"
                  @click=${stopClick(() => callbacks.onNavigatePayee(row))}
                >
                  ${row.payeeName}
                </button>`
              : html`<span class="payee-text">${row.payeeName || '—'}</span>`
          }
          ${
            row.isVoided
              ? html`<span
                  class="void-pill"
                  data-testid="ledger-void-pill-${row.transactionId}"
                  title="Voided transaction"
                  >VOID</span
                >`
              : row.isVoidReversal
                ? html`<span
                    class="void-reversal-pill"
                    data-testid="ledger-void-reversal-pill-${row.transactionId}"
                    title="Void reversal transaction"
                    >Void Reversal</span
                  >`
                : nothing
          }
          ${
            row.isImportPending
              ? html`<button
                  type="button"
                  class="import-pill"
                  data-testid="ledger-accept-import-${row.transactionId}"
                  title="Imported transaction awaiting review — click to accept"
                  aria-label="Accept imported transaction ${row.payeeName || row.postDate}"
                  @click=${stopClick(() => callbacks.onAcceptImport(row))}
                >
                  Imported
                </button>`
              : nothing
          }
          ${
            row.isMatchedImport
              ? html`<span
                    class="matched-pill"
                    data-testid="ledger-matched-pill-${row.transactionId}"
                    title="Matched to an imported bank transaction"
                  >
                    Matched </span
                  >${
                    !isLocked
                      ? html`<button
                          type="button"
                          class="unmatch-pill"
                          data-testid="ledger-unmatch-${row.transactionId}"
                          title="Unmatch imported entry back into its own transaction"
                          aria-label="Unmatch ${row.payeeName || row.postDate}"
                          @click=${stopClick(() => callbacks.onUnmatchImport(row))}
                        >
                          Unmatch
                        </button>`
                      : nothing
                  }`
              : nothing
          }
        </span>
      </td>
      <td class="col-cat" title=${row.counterAccountLabel}>
        ${
          counterSplits.length > 0
            ? counterSplits.map(
                (cs, csIdx) =>
                  html`${csIdx > 0 ? html`<span class="split-sep"> · </span>` : nothing}<button
                      type="button"
                      class="cell-link"
                      data-testid="ledger-counter-link-${row.transactionId}-${cs.accountId}"
                      title="Open ${cs.label} ledger at this transaction"
                      @click=${stopClick(() =>
                        callbacks.onNavigateCounterAccount(
                          row.transactionId,
                          cs.accountId,
                          cs.splitId,
                        ),
                      )}
                    >
                      ${cs.label}
                    </button>`,
              )
            : row.counterAccountLabel
        }
      </td>
      <td class="col-memo" title=${row.memo}>
        <span class="memo-text"
          >${renderMemoWithPayeeLinks(row.memo, payeesById[row.payeeId])}</span
        >
        ${row.tagIds.map((tid) => {
          const tag = tagsById[tid];
          return tag ? html`<span class="tag-chip">${tag.name}</span>` : nothing;
        })}
      </td>
      <td class="col-rec">
        <button
          type="button"
          class="rec-pill ${row.reconcileState}"
          ?disabled=${isLocked}
          title=${
            row.reconcileState === 'frozen'
              ? 'Frozen split'
              : row.reconcileState === 'reconciled'
                ? 'Reconciled via statement (open Reconciliations to revert)'
                : 'Toggle cleared (C) status'
          }
          aria-label=${
            row.reconcileState === 'frozen'
              ? 'Frozen split'
              : row.reconcileState === 'reconciled'
                ? 'Reconciled split'
                : `Toggle cleared status for ${row.payeeName || row.postDate}`
          }
          @click=${stopClick(() => {
            if (!isLocked) callbacks.onToggleReconcile(row);
          })}
        >
          ${recChar}
        </button>
      </td>
      <td class="col-amt te-num te-neg">${decreaseStr}</td>
      <td class="col-amt te-num te-pos">${increaseStr}</td>
      <td class="col-bal te-num ${balanceColorClass(accountType, displayBal)}">${balStr}</td>
    </tr>
  `;
}
