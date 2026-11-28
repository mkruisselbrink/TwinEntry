// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Enter Schedule Occurrence Confirmation Dialog (`<te-enter-schedule-dialog>`).
 *
 * Shown automatically when entering a variable (`fixed === false`) schedule or when
 * clicking "Enter & Edit…" on any schedule. Allows adjusting the post date, memo,
 * individual split amounts (for regular schedules), or an optional one-time
 * Extra Principal amount (for `loan-payment` schedules with live dynamic P&I preview).
 */

import {
  ZERO_RATIONAL,
  absRational,
  buildLoanPaymentSplits,
  currencySpecForCommodity,
  formatAccountPath,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  smallestFractionForCommodity,
  sumRationals,
  type IsoDate,
  type LedgerState,
  type SplitInput,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

export interface EnterScheduleDialogTarget {
  readonly scheduleId: string;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
}

interface EditableCounterRow {
  id?: string;
  accountId: string;
  payeeId?: string;
  tagIds: readonly string[];
  amountInput: string;
  direction: 'out' | 'in';
  memo: string;
}

@customElement('te-enter-schedule-dialog')
export class TeEnterScheduleDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .preview-box {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
      }

      .preview-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
      }

      .split-edit-row {
        display: grid;
        grid-template-columns: 1.5fr 0.7fr 1.1fr;
        gap: 8px;
        align-items: center;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @state()
  private open = false;

  @state()
  private scheduleId = '';

  @state()
  private rawDueDate: IsoDate = '';

  @state()
  private postDate: IsoDate = '';

  @state()
  private memo = '';

  @state()
  private extraPrincipalInput = '';

  @state()
  private primaryAccountId = '';

  @state()
  private primarySplitId = 'S0001';

  @state()
  private primaryPayeeId = '';

  @state()
  private counterRows: EditableCounterRow[] = [];

  @state()
  private formError = '';

  public openForOccurrence(target: EnterScheduleDialogTarget): void {
    const sch = this.ledgerState?.schedules[target.scheduleId];
    if (!sch) return;

    this.scheduleId = sch.id;
    this.rawDueDate = target.rawDueDate;
    this.postDate = target.adjustedDueDate;
    this.memo = sch.templateTransaction.memo ?? '';
    this.extraPrincipalInput = '';
    this.formError = '';

    const splits = sch.templateTransaction.splits;
    const primarySplit =
      splits.find((sp) => {
        const acct = this.ledgerState.accounts[sp.accountId];
        return acct ? !isCategoryAccountType(acct.type) : true;
      }) ?? splits[0];

    this.primaryAccountId = primarySplit?.accountId ?? '';
    this.primarySplitId = primarySplit?.id ?? 'S0001';
    this.primaryPayeeId = primarySplit?.payeeId ?? '';
    this.counterRows = splits
      .filter((sp) => sp.id !== primarySplit?.id)
      .map((sp) => ({
        id: sp.id,
        accountId: sp.accountId,
        payeeId: sp.payeeId,
        tagIds: sp.tagIds,
        amountInput: isKmyAutoCalcSentinel(sp.value)
          ? ''
          : formatDecimal(absRational(sp.value), 2),
        direction: sp.value.num >= 0n ? 'out' : 'in',
        memo: sp.memo ?? '',
      }));

    this.open = true;
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const sch = this.ledgerState?.schedules[this.scheduleId];
    if (!sch) return;
    if (!isValidIsoDate(this.postDate)) {
      this.formError = 'Enter a valid post date.';
      return;
    }

    if (sch.type === 'loan-payment') {
      const extra = this.extraPrincipalInput.trim()
        ? parseAmountExpression(this.extraPrincipalInput)
        : null;
      if (this.extraPrincipalInput.trim() && (!extra || extra.num < 0n)) {
        this.formError = 'Extra principal must be a non-negative amount.';
        return;
      }
      const outcome = emitLedgerCommand(this, {
        type: 'enter-schedule-occurrence',
        scheduleId: sch.id,
        rawDueDate: this.rawDueDate,
        postDate: this.postDate,
        overrideMemo: this.memo.trim() || undefined,
        extraPrincipal: extra && extra.num > 0n ? extra : undefined,
      });
      if (!outcome.ok) {
        this.formError = outcome.error;
        return;
      }
      this.open = false;
      return;
    }

    const builtCounters: SplitInput[] = [];
    for (const row of this.counterRows) {
      const parsed = parseAmountExpression(row.amountInput);
      if (!parsed || parsed.num === 0n) continue;
      const abs = absRational(parsed);
      const signed = row.direction === 'out' ? abs : negRational(abs);
      builtCounters.push({
        id: row.id,
        accountId: row.accountId,
        payeeId: row.payeeId,
        tagIds: row.tagIds,
        reconcileState: 'not-reconciled',
        value: signed,
        shares: signed,
        memo: row.memo.trim() || undefined,
      });
    }

    if (builtCounters.length === 0) {
      this.formError = 'At least one split must have a non-zero amount.';
      return;
    }

    const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));
    const overrideSplits: SplitInput[] = [
      {
        id: this.primarySplitId,
        accountId: this.primaryAccountId,
        payeeId: this.primaryPayeeId || undefined,
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: primarySigned,
        shares: primarySigned,
      },
      ...builtCounters,
    ];

    const outcome = emitLedgerCommand(this, {
      type: 'enter-schedule-occurrence',
      scheduleId: sch.id,
      rawDueDate: this.rawDueDate,
      postDate: this.postDate,
      overrideSplits,
      overrideMemo: this.memo.trim() || undefined,
    });
    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }
    this.open = false;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const sch = this.ledgerState.schedules[this.scheduleId];
    if (!sch && !this.open) return nothing;

    const ccy = sch?.templateTransaction.commodity ?? this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const extra = parseAmountExpression(this.extraPrincipalInput) ?? undefined;
    const loanPreviewSplits =
      sch && sch.type === 'loan-payment' && isValidIsoDate(this.postDate)
        ? buildLoanPaymentSplits(
            this.ledgerState,
            sch,
            this.postDate,
            extra && extra.num > 0n ? extra : undefined
          )
        : null;

    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Enter Scheduled Transaction"
        maxWidth="620px"
        dialogTestId="enter-schedule-dialog"
      ></te-modal>`;
    }

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${sch ? `Enter Scheduled Transaction — ${sch.name}` : 'Enter Schedule'}
        maxWidth="620px"
        dialogTestId="enter-schedule-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form
          id="enter-schedule-form"
          class="dlg-form"
          @submit=${this.handleSubmit}
        >
          <div class="grid-2">
            <div class="field">
              <label class="field-label" for="es-post-date">Post Date</label>
              <input
                id="es-post-date"
                type="date"
                class="te-input"
                data-testid="es-post-date-input"
                required
                .value=${this.postDate}
                @input=${(e: Event) => {
                  this.postDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
            <div class="field">
              <label class="field-label" for="es-memo">Memo</label>
              <input
                id="es-memo"
                class="te-input"
                data-testid="es-memo-input"
                .value=${this.memo}
                @input=${(e: Event) => {
                  this.memo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
          </div>

          ${sch?.type === 'loan-payment'
            ? html`
                <div class="field">
                  <label class="field-label" for="es-extra-principal">
                    One-Time Extra Principal (Optional)
                  </label>
                  <input
                    id="es-extra-principal"
                    class="te-input te-num"
                    data-testid="es-extra-principal-input"
                    placeholder="0.00"
                    .value=${this.extraPrincipalInput}
                    @input=${(e: Event) => {
                      this.extraPrincipalInput = (
                        e.currentTarget as HTMLInputElement
                      ).value;
                    }}
                  />
                </div>

                ${loanPreviewSplits
                  ? html`
                      <div class="preview-box" data-testid="es-loan-preview">
                        <strong>Calculated Payment Splits</strong>
                        ${loanPreviewSplits.map(
                          (sp) => html`
                            <div class="preview-row">
                              <span>
                                ${formatAccountPath(
                                  this.ledgerState.accounts,
                                  sp.accountId
                                )}
                                ${sp.memo ? ` — ${sp.memo}` : ''}
                              </span>
                              <strong class="te-num">
                                ${formatMoney(sp.value, ccySpec, sf)}
                              </strong>
                            </div>
                          `
                        )}
                      </div>
                    `
                  : nothing}
              `
            : html`
                <div class="preview-box">
                  <strong>Adjust Amounts for This Occurrence</strong>
                  ${this.counterRows.map(
                    (row, idx) => html`
                      <div class="split-edit-row">
                        <span>
                          ${formatAccountPath(this.ledgerState.accounts, row.accountId)}
                        </span>
                        <input
                          class="te-input te-num"
                          data-testid="es-split-amount-${idx}"
                          aria-label="Occurrence split amount"
                          .value=${row.amountInput}
                          @input=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              amountInput: (e.currentTarget as HTMLInputElement).value,
                            };
                            this.counterRows = next;
                          }}
                        />
                        <input
                          class="te-input"
                          placeholder="Memo"
                          aria-label="Occurrence split memo"
                          .value=${row.memo}
                          @input=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              memo: (e.currentTarget as HTMLInputElement).value,
                            };
                            this.counterRows = next;
                          }}
                        />
                      </div>
                    `
                  )}
                </div>
              `}

          ${this.formError
            ? html`<div class="te-neg" style="font-size:12px">${this.formError}</div>`
            : nothing}

          <div class="modal-footer">
            <button
              type="button"
              class="te-btn"
              @click=${() => {
                this.open = false;
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="es-confirm-btn"
            >
              Enter Transaction
            </button>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-enter-schedule-dialog': TeEnterScheduleDialog;
  }
}
