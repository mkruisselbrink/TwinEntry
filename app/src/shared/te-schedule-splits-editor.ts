// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Schedule Splits Editor custom element (`<te-schedule-splits-editor>`)
 * combining `<te-split-total-bar>` and `<te-splits-editor>` for
 * `<te-schedule-editor-dialog>` and `<te-enter-schedule-dialog>`.
 */

import {
  computeScheduleMultiSplitBalance,
  computeSplitRowRemainderFill,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  directionLabelsForAccount,
  formatMoney,
  smallestFractionForCommodity,
  suggestTransactionMemos,
  type Account,
  type LedgerState,
  type PrimaryFlowDirection,
  type ScheduleType,
} from '@twinentry/core';
import '@twinentry/ui/define/te-split-total-bar';
import '@twinentry/ui/define/te-splits-editor';
import {
  buildMemoSuggestionOptions,
  teTokensCss,
  type AccountPickerOption,
  type EditableSplitRow,
  type TeSplitTotalBar,
} from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  buildExpectedNetFromSplitsSum,
  syncExpectedNetOnRowCountChange,
  type ExpectedNetDraft,
} from './schedule-splits.js';

/**
 * Multi-split template/occurrence editor (`<te-schedule-splits-editor>`) with live
 * expected-net verification and Remainder fill.
 *
 * @fires expected-change - Dispatched with `{ expected }` when expected net direction, amount, or `= Splits Sum` changes.
 * @fires splits-change - Dispatched with `{ rows, expected }` when split rows are added, removed, edited, or filled via Remainder.
 * @fires memo-submit - Bubbled from nested `<te-splits-editor>` / `<te-memo-input>` when `Enter` is pressed without an active suggestion.
 */
@customElement('te-schedule-splits-editor')
export class TeScheduleSplitsEditor extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public primaryAccount?: Account;

  @property({ type: String })
  public currencyId = 'USD';

  @property({ type: String })
  public scheduleType: ScheduleType = 'bill';

  @property({ type: String })
  public payeeId = '';

  @property({ attribute: false })
  public rows: readonly EditableSplitRow[] = [];

  @property({ attribute: false })
  public counterOptions: readonly AccountPickerOption[] = [];

  @property({ attribute: false })
  public expected: ExpectedNetDraft = {
    direction: 'decrease',
    amountInput: '',
    touched: false,
    invalid: false,
  };

  @property({ type: String })
  public defaultCategoryId = '';

  @property({ type: String })
  public headerLabel = 'Splits';

  @property({ type: String })
  public testIdPrefix: 'es-' | 'se-' = 'se-';

  @property({ type: String })
  public addButtonTestId = '';

  @property({ type: String })
  public accountTestIdPrefix = '';

  @property({ type: String })
  public amountTestIdPrefix = '';

  @property({ type: String })
  public memoPlaceholder = 'Split memo';

  /** Focuses the expected net amount input inside `<te-split-total-bar>` when visible. */
  public focusExpectedInput(): void {
    this.renderRoot.querySelector<TeSplitTotalBar>('te-split-total-bar')?.focusExpectedInput();
  }

  private emitExpectedChange(expected: ExpectedNetDraft): void {
    this.dispatchEvent(
      new CustomEvent<{ expected: ExpectedNetDraft }>('expected-change', {
        detail: { expected },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitSplitsChange(rows: readonly EditableSplitRow[], expected: ExpectedNetDraft): void {
    this.dispatchEvent(
      new CustomEvent<{ rows: readonly EditableSplitRow[]; expected: ExpectedNetDraft }>(
        'splits-change',
        {
          detail: { rows, expected },
          bubbles: true,
          composed: true,
        },
      ),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const ccySpec = currencySpecForCommodity(this.ledgerState, this.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.currencyId);
    const decimals = decimalsForSmallestFraction(sf);
    const dirLabels = this.primaryAccount
      ? directionLabelsForAccount(this.primaryAccount)
      : { decrease: 'Payment', increase: 'Deposit' };

    const bal = computeScheduleMultiSplitBalance({
      rows: this.rows,
      expectedDirection: this.expected.direction,
      expectedAmountInput: this.expected.amountInput,
      smallestFraction: sf,
    });
    const formattedSplitsNet = formatMoney(bal.splitsPrimaryNet, ccySpec, sf);
    const formattedUnassigned =
      bal.unassigned !== null ? formatMoney(bal.unassigned, ccySpec, sf) : '';
    const isMultiSplit = this.rows.length > 1;
    const acctLabel = this.primaryAccount?.name ?? 'Primary Account';

    const enrichedRows: EditableSplitRow[] = this.rows.map((r) => ({
      ...r,
      memoSuggestions: buildMemoSuggestionOptions(
        suggestTransactionMemos(this.ledgerState, {
          payeeId: r.payeeId || this.payeeId || undefined,
          categoryOrAccountId: r.accountId || undefined,
        }),
      ),
    }));

    return html`
      ${
        isMultiSplit
          ? html`
              <te-split-total-bar
                currencyId=${this.currencyId}
                .direction=${this.expected.direction}
                decreaseLabel=${dirLabels.decrease}
                increaseLabel=${dirLabels.increase}
                .expectedAmountInput=${this.expected.amountInput}
                formattedSplitsNet=${formattedSplitsNet}
                formattedUnassigned=${formattedUnassigned}
                .isBalanced=${bal.isBalanced}
                .hasInvalidSplitAmount=${bal.invalidRowIndices.length > 0}
                .invalid=${this.expected.invalid}
                testIdPrefix="${this.testIdPrefix}total-"
                @direction-change=${(e: CustomEvent<{ direction: PrimaryFlowDirection }>) => {
                  e.stopPropagation();
                  this.emitExpectedChange({
                    ...this.expected,
                    direction: e.detail.direction,
                    touched: true,
                    invalid: false,
                  });
                }}
                @expected-amount-input=${(e: CustomEvent<{ value: string }>) => {
                  e.stopPropagation();
                  this.emitExpectedChange({
                    ...this.expected,
                    amountInput: e.detail.value,
                    touched: true,
                    invalid: false,
                  });
                }}
                @use-splits-sum=${(e: Event) => {
                  e.stopPropagation();
                  this.emitExpectedChange(
                    buildExpectedNetFromSplitsSum({
                      rows: this.rows,
                      fallbackDirection: this.expected.direction,
                      ledgerState: this.ledgerState,
                      currencyId: this.currencyId,
                    }),
                  );
                }}
              ></te-split-total-bar>
            `
          : nothing
      }

      <te-splits-editor
        .rows=${enrichedRows}
        .options=${this.counterOptions}
        directionStyle="segmented"
        amountCurrencyLabel=${this.currencyId}
        .showColumnHeaders=${true}
        .showRemainderButton=${isMultiSplit && bal.expectedPrimarySigned !== null}
        addButtonTestId=${this.addButtonTestId}
        accountTestIdPrefix=${this.accountTestIdPrefix}
        amountTestIdPrefix=${this.amountTestIdPrefix}
        memoPlaceholder=${this.memoPlaceholder}
        .defaultDirection=${this.scheduleType === 'deposit' ? 'in' : 'out'}
        .defaultAccountId=${this.defaultCategoryId}
        @rows-change=${(e: CustomEvent<{ rows: readonly EditableSplitRow[] }>) => {
          e.stopPropagation();
          const nextRows = e.detail.rows.map((r, i) => {
            const prev = this.rows[i];
            if (!r.directionTouched && r.accountId && r.accountId !== prev?.accountId) {
              const picked = this.ledgerState.accounts[r.accountId];
              if (picked?.type === 'income') return { ...r, direction: 'in' as const };
              if (picked?.type === 'expense') return { ...r, direction: 'out' as const };
            }
            return r;
          });
          const nextExpected = syncExpectedNetOnRowCountChange({
            prevRows: this.rows,
            nextRows,
            currentExpected: this.expected,
            ledgerState: this.ledgerState,
            currencyId: this.currencyId,
          });
          this.emitSplitsChange(nextRows, nextExpected);
        }}
        @fill-split-remainder=${(e: CustomEvent<{ index: number }>) => {
          e.stopPropagation();
          if (!bal.expectedPrimarySigned) return;
          const fill = computeSplitRowRemainderFill({
            rows: this.rows,
            rowIndex: e.detail.index,
            expectedPrimarySigned: bal.expectedPrimarySigned,
            decimals,
            smallestFraction: sf,
          });
          const updated = this.rows.map((r, i) =>
            i === e.detail.index
              ? {
                  ...r,
                  direction: fill.direction,
                  directionTouched: true,
                  amountInput: fill.amountInput,
                }
              : r,
          );
          this.emitSplitsChange(updated, { ...this.expected, invalid: false });
        }}
      >
        <strong slot="header">${this.headerLabel}</strong>
        <span
          slot="header-status"
          class="te-badge"
          data-testid="${this.testIdPrefix}splits-sum-badge"
        >
          Net on ${acctLabel}: <strong class="te-num">${formattedSplitsNet}</strong>
        </span>
      </te-splits-editor>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedule-splits-editor': TeScheduleSplitsEditor;
  }
}
