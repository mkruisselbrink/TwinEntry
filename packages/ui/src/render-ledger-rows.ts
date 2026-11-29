// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit row renderers for `<te-virtual-ledger>` (reconciliation divider rows,
 * scheduled due rows, and standard transaction register rows).
 */

import {
  absRational,
  formatMoney,
  isNegativeRational,
  isPositiveRational,
  type CurrencyFormatSpec,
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

export function renderReconciliationDividerRow(
  item: RegisterReconciliationDivider,
  colSpan: number,
  ccyTarget: CurrencyFormatSpec | string,
  smallestFraction: number,
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
  return html`
    <tr class="rec-divider-row" data-testid="reconcile-divider-${item.statementDate}">
      <td colspan=${colSpan} class="rec-divider-cell">
        <span class="rec-divider-inner">
          <span class="rec-divider-badge">✓ Reconciled ${item.statementDate}</span>
          <span class="rec-divider-right">
            <span class="te-num">
              Statement Balance:
              <strong>${formatMoney(item.endingBalance, ccyTarget, smallestFraction)}</strong>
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
  callbacks: LedgerRowRenderCallbacks,
): TemplateResult {
  const decreaseStr = isNegativeRational(item.amount)
    ? formatMoney(absRational(item.amount), ccyTarget, smallestFraction)
    : '';
  const increaseStr = isPositiveRational(item.amount)
    ? formatMoney(item.amount, ccyTarget, smallestFraction)
    : '';
  const projBalStr = formatMoney(item.projectedBalance, ccyTarget, smallestFraction);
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
      <td class="col-bal te-num ${isNegativeRational(item.projectedBalance) ? 'te-neg' : ''}">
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
  const balStr = formatMoney(row.runningBalance, ccyTarget, smallestFraction);

  return html`
    <tr
      class="data-row ${isEven ? 'even' : ''} ${isSelected ? 'selected' : ''}"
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
      <td class="col-bal te-num ${isNegativeRational(row.runningBalance) ? 'te-neg' : ''}">
        ${balStr}
      </td>
    </tr>
  `;
}
