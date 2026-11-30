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
  quantizeRational,
  subRational,
  toDisplayAccountBalance,
  type AccountType,
  type CurrencyFormatSpec,
  type IsoDate,
  type RegisterReconciliationDivider,
  type RegisterRow,
  type RegisterScheduledRow,
  type Tag,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';

export interface LedgerRowRenderCallbacks {
  readonly onSelectReconcileDivider: (statementDate: string) => void;
  readonly onScheduledAction: (
    eventName: 'enter-schedule' | 'enter-schedule-edit' | 'skip-schedule',
    row: RegisterScheduledRow,
  ) => void;
  readonly onSelectRow: (row: RegisterRow) => void;
  readonly onEditRow: (row: RegisterRow) => void;
  readonly onNavigatePayee: (row: RegisterRow) => void;
  readonly onNavigateCounterAccount: (
    transactionId: string,
    accountId: string,
    splitId: string,
  ) => void;
  readonly onToggleReconcile: (row: RegisterRow) => void;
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
              @click=${(e: Event) => {
                e.stopPropagation();
                callbacks.onSelectReconcileDivider(item.statementDate);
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

export function renderScheduledDueRow(
  item: RegisterScheduledRow,
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  accountType: AccountType | undefined,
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
            @click=${(e: Event) => {
              e.stopPropagation();
              callbacks.onScheduledAction('enter-schedule', item);
            }}
          >
            ${item.fixed ? 'Post' : 'Review…'}
          </button>
          ${
            item.fixed
              ? html`<button
                  type="button"
                  class="sched-act-btn"
                  title="Adjust date, accounts, or amounts before posting"
                  @click=${(e: Event) => {
                    e.stopPropagation();
                    callbacks.onScheduledAction('enter-schedule-edit', item);
                  }}
                >
                  Adj…
                </button>`
              : nothing
          }
          <button
            type="button"
            class="sched-act-btn"
            @click=${(e: Event) => {
              e.stopPropagation();
              callbacks.onScheduledAction('skip-schedule', item);
            }}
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
            @click=${(e: Event) => {
              e.stopPropagation();
              callbacks.onScheduledAction('enter-schedule', item);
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
                      callbacks.onScheduledAction('enter-schedule-edit', item);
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
              callbacks.onScheduledAction('skip-schedule', item);
            }}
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
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  accountType: AccountType | undefined,
  activeReconcileStatementDate: IsoDate,
  tagsById: Readonly<Record<string, Tag>>,
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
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

  return html`
    <tr
      class="data-row ${isEven ? 'even' : ''} ${isIncludedInActiveReconcile ? 'reconcile-included' : ''} ${isSelected ? 'selected' : ''}"
      data-tx-id=${row.transactionId}
      data-split-id=${row.splitId}
      aria-selected=${isSelected ? 'true' : 'false'}
      @click=${() => callbacks.onSelectRow(row)}
      @dblclick=${() => callbacks.onEditRow(row)}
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
                  callbacks.onNavigatePayee(row);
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
                  callbacks.onNavigateCounterAccount(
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
                    html`${csIdx > 0 ? html`<span class="split-sep"> · </span>` : nothing}<button
                        type="button"
                        class="cell-link"
                        data-testid="ledger-counter-link-${row.transactionId}-${cs.accountId}"
                        title="Open ${cs.label} ledger at this transaction"
                        @click=${(e: Event) => {
                          e.stopPropagation();
                          callbacks.onNavigateCounterAccount(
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
          const tag = tagsById[tid];
          return tag ? html`<span class="tag-chip">${tag.name}</span>` : nothing;
        })}
      </td>
      <td class="col-rec">
        <button
          type="button"
          class="rec-pill ${row.reconcileState}"
          ?disabled=${row.reconcileState === 'frozen' || row.reconcileState === 'reconciled'}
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
            if (row.reconcileState !== 'frozen' && row.reconcileState !== 'reconciled') {
              callbacks.onToggleReconcile(row);
            }
          }}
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
