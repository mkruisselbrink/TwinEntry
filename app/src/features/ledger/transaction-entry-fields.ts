// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit form-fields renderer for `<te-transaction-entry-form>`.
 */

import {
  decimalsForSmallestFraction,
  findExchangeRate,
  formatCommodityMoney,
  formatDecimal,
  mulRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  type Account,
  type DraftSplitRow,
  type IsoDate,
  type LedgerState,
  type Rational,
  type SplitFlowDirection,
} from '@twinentry/core';
import {
  buildAccountPickerOptions,
  buildPayeePickerOptions,
  buildTagPickerOptions,
  type EditableSplitRow,
} from '@twinentry/ui';
import { html, nothing, type TemplateResult } from 'lit';

type EntryDirection = 'decrease' | 'increase';

export function computePrefilledFxInputs(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly counterAccountId: string;
  readonly effectiveDate: IsoDate;
  readonly primaryMagnitude: Rational | null;
}): { readonly fxRateInput: string; readonly fxTargetAmountInput: string } {
  const counterAcct = params.ledgerState.accounts[params.counterAccountId];
  if (!counterAcct || params.primaryCurrencyId === counterAcct.currencyId) {
    return { fxRateInput: '', fxTargetAmountInput: '' };
  }
  const rate = findExchangeRate(
    params.ledgerState,
    params.primaryCurrencyId,
    counterAcct.currencyId,
    params.effectiveDate,
  );
  if (!rate) {
    return { fxRateInput: '', fxTargetAmountInput: '' };
  }
  const fxRateInput = formatDecimal(rate, 4, { groupThousands: false });
  if (!params.primaryMagnitude) {
    return { fxRateInput, fxTargetAmountInput: '' };
  }
  const counterDec = decimalsForSmallestFraction(
    smallestFractionForCommodity(params.ledgerState, counterAcct.currencyId),
  );
  return {
    fxRateInput,
    fxTargetAmountInput: formatDecimal(mulRational(params.primaryMagnitude, rate), counterDec, {
      groupThousands: false,
    }),
  };
}

export function computeSyncedFxTargetInput(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly counterAccountId: string;
  readonly splitMode: boolean;
  readonly fxRateInput: string;
  readonly primaryMagnitude: Rational | null;
}): string | null {
  const counterAcct = params.counterAccountId
    ? params.ledgerState.accounts[params.counterAccountId]
    : undefined;
  if (
    params.splitMode ||
    !counterAcct ||
    counterAcct.currencyId === params.primaryCurrencyId ||
    !params.fxRateInput.trim()
  ) {
    return null;
  }
  const rate = parseAmountExpression(params.fxRateInput);
  if (params.primaryMagnitude && rate && rate.num > 0n) {
    const counterDec = decimalsForSmallestFraction(
      smallestFractionForCommodity(params.ledgerState, counterAcct.currencyId),
    );
    return formatDecimal(mulRational(params.primaryMagnitude, rate), counterDec, {
      groupThousands: false,
    });
  }
  return null;
}

export interface TransactionEntryFieldsParams {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly ccy: string;
  readonly sf: number;
  readonly referenceDate: IsoDate;
  readonly editingTransactionId: string | null;
  readonly entryDate: IsoDate;
  readonly entryNumber: string;
  readonly entryPayeeName: string;
  readonly entryCounterAccountId: string;
  readonly entryDirection: EntryDirection;
  readonly dirLabels: { readonly decrease: string; readonly increase: string };
  readonly entryAmount: string;
  readonly entryTagIds: readonly string[];
  readonly entryMemo: string;
  readonly splitMode: boolean;
  readonly draftSplits: readonly DraftSplitRow[];
  readonly unassigned: Rational;
  readonly selectableAccounts: readonly Account[];
  readonly isCrossCurrency: boolean;
  readonly counterAcct: Account | undefined;
  readonly fxTargetAmountInput: string;
  readonly fxRateInput: string;
  readonly saveFxToPriceTable: boolean;
  readonly onDateChange: (date: IsoDate) => void;
  readonly onNumberInput: (value: string) => void;
  readonly onPayeeInput: (name: string) => void;
  readonly onPayeePick: (name: string, payeeId: string, relatedTarget?: EventTarget | null) => void;
  readonly onPayeeBlur: (
    name: string,
    payeeId?: string,
    relatedTarget?: EventTarget | null,
  ) => void;
  readonly onToggleSplits: () => void;
  readonly onCounterAccountPick: (accountId: string) => void;
  readonly onDirectionChange: (dir: EntryDirection) => void;
  readonly onAmountInput: (value: string) => void;
  readonly onTagsChange: (tagIds: readonly string[]) => void;
  readonly onMemoInput: (value: string) => void;
  readonly onFxTargetAmountInput: (value: string) => void;
  readonly onFxRateInput: (value: string) => void;
  readonly onSaveFxToggle: (checked: boolean) => void;
  readonly onDraftSplitsChange: (rows: readonly DraftSplitRow[]) => void;
  readonly onFillSplitRemainder: (index: number) => void;
}

export function renderTransactionEntryFields(p: TransactionEntryFieldsParams): TemplateResult {
  const isBalanced = quantizeRational(p.unassigned, p.sf).num === 0n;

  return html`
    <div class="row-grid-top">
      <div class="field">
        <span class="field-head">
          <span class="field-label">Date</span>
          <span class="field-hint">+ / − / T</span>
        </span>
        <te-date-input
          ariaLabel="Transaction date"
          testId="entry-date-input"
          .value=${p.entryDate}
          .referenceDate=${p.referenceDate}
          @date-change=${(e: CustomEvent<{ date: IsoDate }>) => p.onDateChange(e.detail.date)}
        ></te-date-input>
      </div>

      <label class="field">
        <span class="field-label">Number / Ref</span>
        <input
          type="text"
          class="te-input"
          placeholder="Optional #"
          aria-label="Check or reference number"
          .value=${p.entryNumber}
          @input=${(e: Event) => p.onNumberInput((e.currentTarget as HTMLInputElement).value)}
        />
      </label>

      <div class="field">
        <span class="field-head">
          <label class="field-label">Payee</label>
          ${
            !p.editingTransactionId
              ? html`<span class="field-hint">Autofills last category & amount</span>`
              : nothing
          }
        </span>
        <te-payee-input
          .options=${buildPayeePickerOptions(p.ledgerState)}
          .value=${p.entryPayeeName}
          placeholder="Merchant, employer, or counterparty…"
          ariaLabel="Payee"
          inputTestId="entry-payee-input"
          @payee-input=${(e: CustomEvent<{ name: string }>) => p.onPayeeInput(e.detail.name)}
          @payee-pick=${(
            e: CustomEvent<{
              payeeId: string;
              name: string;
              relatedTarget?: EventTarget | null;
            }>,
          ) => p.onPayeePick(e.detail.name, e.detail.payeeId, e.detail.relatedTarget ?? null)}
          @payee-blur=${(
            e: CustomEvent<{ name: string; payeeId?: string; relatedTarget: EventTarget | null }>,
          ) => p.onPayeeBlur(e.detail.name, e.detail.payeeId, e.detail.relatedTarget)}
        ></te-payee-input>
      </div>
    </div>

    <div class="row-grid-mid">
      <div class="field">
        <span class="field-head">
          <label class="field-label" for="entry-cat-field">Category or Transfer Account</label>
          <button
            type="button"
            class="te-btn te-btn-sm ${p.splitMode ? 'te-btn-primary' : ''}"
            title="Toggle multi-category split lines"
            data-testid="toggle-splits-btn"
            @click=${p.onToggleSplits}
          >
            ${p.splitMode ? 'Single Category' : 'Split Lines…'}
          </button>
        </span>
        <te-account-picker
          .options=${buildAccountPickerOptions(p.ledgerState, {
            mode: 'categories-and-transfers',
            excludeAccountId: p.account.id,
            selectedAccountId: p.entryCounterAccountId,
            primaryCurrencyId: p.ccy,
          })}
          .value=${p.splitMode ? '' : p.entryCounterAccountId}
          .placeholder=${
            p.splitMode
              ? `Split across ${p.draftSplits.length} lines below`
              : 'Type to search category or account…'
          }
          ariaLabel="Category or transfer account"
          inputTestId="entry-category-select"
          ?disabled=${p.splitMode}
          @account-pick=${(e: CustomEvent<{ value: string }>) =>
            p.onCounterAccountPick(e.detail.value)}
        ></te-account-picker>
      </div>

      <fieldset class="dir-fieldset">
        <legend class="field-label">Direction</legend>
        <div class="seg-group">
          <label class="seg-opt" data-testid="entry-direction-decrease">
            <input
              type="radio"
              name="entry-direction"
              value="decrease"
              .checked=${p.entryDirection === 'decrease'}
              @change=${() => p.onDirectionChange('decrease')}
            />
            ${p.dirLabels.decrease}
          </label>
          <label class="seg-opt" data-testid="entry-direction-increase">
            <input
              type="radio"
              name="entry-direction"
              value="increase"
              .checked=${p.entryDirection === 'increase'}
              @change=${() => p.onDirectionChange('increase')}
            />
            ${p.dirLabels.increase}
          </label>
        </div>
      </fieldset>

      <label class="field">
        <span class="field-label">Amount (${p.ccy})</span>
        <input
          type="text"
          class="te-input te-num"
          placeholder="0.00 or 40+9.75"
          aria-label="Transaction amount"
          data-testid="entry-amount-input"
          .value=${p.entryAmount}
          @input=${(e: Event) => p.onAmountInput((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
    </div>

    <div class="row-grid-bot">
      <div class="field">
        <span class="field-label">Tags</span>
        <te-tag-picker
          ariaLabel="Tags"
          placeholder="Add tag…"
          .multiple=${true}
          .options=${buildTagPickerOptions(p.ledgerState)}
          .selectedIds=${p.entryTagIds}
          @tags-change=${(e: CustomEvent<{ tagIds: readonly string[] }>) =>
            p.onTagsChange(e.detail.tagIds)}
        ></te-tag-picker>
      </div>

      <label class="field">
        <span class="field-label">Memo</span>
        <input
          type="text"
          class="te-input"
          placeholder="Notes or description…"
          aria-label="Memo"
          data-testid="entry-memo-input"
          .value=${p.entryMemo}
          @input=${(e: Event) => p.onMemoInput((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
    </div>

    ${
      p.isCrossCurrency && p.counterAcct
        ? html`
            <te-fx-conversion-bar
              .fromCurrency=${p.ccy}
              .toCurrency=${p.counterAcct.currencyId}
              .targetAmountInput=${p.fxTargetAmountInput}
              .rateInput=${p.fxRateInput}
              .saveToPriceTable=${p.saveFxToPriceTable}
              @target-amount-input=${(e: CustomEvent<{ value: string }>) =>
                p.onFxTargetAmountInput(e.detail.value)}
              @rate-input=${(e: CustomEvent<{ value: string }>) => p.onFxRateInput(e.detail.value)}
              @save-rate-toggle=${(e: CustomEvent<{ checked: boolean }>) =>
                p.onSaveFxToggle(e.detail.checked)}
            ></te-fx-conversion-bar>
          `
        : nothing
    }
    ${
      p.splitMode
        ? (() => {
            const splitPickerOptions = buildAccountPickerOptions(p.ledgerState, {
              mode: 'categories-and-transfers',
              accounts: p.selectableAccounts,
              primaryCurrencyId: p.ccy,
            });
            const editableRows: EditableSplitRow[] = p.draftSplits.map((sp) => {
              const targetAcct = sp.accountId ? p.ledgerState.accounts[sp.accountId] : undefined;
              return {
                id: sp.splitId,
                key: sp.key,
                accountId: sp.accountId,
                memo: sp.memo,
                direction: sp.direction,
                directionTouched: sp.directionTouched,
                amountInput: sp.amountInput,
                fxTargetSharesInput: sp.fxTargetSharesInput,
                fxTargetCurrencyId:
                  targetAcct && targetAcct.currencyId !== p.ccy ? targetAcct.currencyId : undefined,
              };
            });
            return html`
              <te-splits-editor
                docRegion="split-editor"
                directionStyle="segmented"
                amountCurrencyLabel=${p.ccy}
                addButtonLabel="+ Add Split Line"
                accountTestIdPrefix="split-account-"
                amountTestIdPrefix="split-amount-"
                .showColumnHeaders=${true}
                .showRemainderButton=${true}
                .allowEmpty=${true}
                .defaultDirection=${p.entryDirection === 'increase' ? 'in' : 'out'}
                .options=${splitPickerOptions}
                .rows=${editableRows}
                @rows-change=${(e: CustomEvent<{ rows: readonly EditableSplitRow[] }>) => {
                  p.onDraftSplitsChange(
                    e.detail.rows.map((r, i) => {
                      const prev = p.draftSplits[i];
                      let dir: SplitFlowDirection = r.direction;
                      if (!r.directionTouched && r.accountId && r.accountId !== prev?.accountId) {
                        const picked = p.ledgerState.accounts[r.accountId];
                        if (picked?.type === 'income') dir = 'in';
                        else if (picked?.type === 'expense') dir = 'out';
                      }
                      return {
                        key: r.key ?? `sp-${i + 1}`,
                        splitId: r.id,
                        accountId: r.accountId,
                        memo: r.memo,
                        direction: dir,
                        directionTouched: r.directionTouched,
                        amountInput: r.amountInput,
                        fxTargetSharesInput: r.fxTargetSharesInput ?? '',
                      };
                    }),
                  );
                }}
                @fill-split-remainder=${(e: CustomEvent<{ index: number }>) =>
                  p.onFillSplitRemainder(e.detail.index)}
              >
                <span slot="header">Split Lines (in ${p.ccy})</span>
                <span
                  slot="header-status"
                  data-testid="split-unassigned-badge"
                  class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}"
                >
                  Unassigned: ${formatCommodityMoney(p.ledgerState, p.ccy, p.unassigned)}
                </span>
              </te-splits-editor>
            `;
          })()
        : nothing
    }
  `;
}
