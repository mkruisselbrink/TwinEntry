// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive transaction entry fields (`<te-transaction-entry-fields>`) rendering
 * date, ref, payee autofill, category/transfer, flow direction, amount, tags, memo,
 * cross-currency FX bar, and inline multi-split editor inside `<te-transaction-entry-form>`.
 */

import {
  directionLabelsForAccount,
  findPayeeByName,
  formatCommodityMoney,
  isStandardRootAccountId,
  quantizeRational,
  smallestFractionForCommodity,
  suggestTransactionMemos,
  type Account,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-memo-input';
import '@twinentry/ui/define/te-payee-input';
import '@twinentry/ui/define/te-splits-editor';
import '@twinentry/ui/define/te-tag-picker';
import {
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  buildPayeePickerOptions,
  buildTagPickerOptions,
  teTokensCss,
  type EditableSplitRow,
  type TeDateInput,
  type TePayeeInput,
} from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import '../../shared/te-fx-conversion-bar.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { teTransactionEntryFormCss } from './te-transaction-entry-form.css.js';
import { TransactionEntryDraftController } from './transaction-entry-draft-controller.js';
import {
  buildSplitsEditorBindings,
  mapEditableRowsToDraftSplits,
  type TransactionEntryDraftValues,
  type TransactionEntrySessionDraft,
} from './transaction-entry-draft.js';

/**
 * Labeled form-fields child element (`<te-transaction-entry-fields>`) for
 * date, ref, payee autofill, category/transfer, direction, amount, tags, memo,
 * cross-currency FX bar, and inline multi-split editor.
 *
 * @fires submit-form - Emitted when Enter is pressed in a text input field to submit the parent form.
 */
@customElement('te-transaction-entry-fields')
export class TeTransactionEntryFields extends LitElement {
  static styles = [teTokensCss, teModalFormCss, teTransactionEntryFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public defaultDate: IsoDate = '';

  @property({ type: Boolean })
  public isEditing = false;

  @property({ attribute: false })
  public sessionDraft: TransactionEntrySessionDraft | null = null;

  private readonly draft = new TransactionEntryDraftController(this);

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('sessionDraft') && this.sessionDraft) {
      this.draft.applySessionDraft(this.sessionDraft);
    }
    this.draft.ensureFallbackDate(this.defaultDate || this.referenceDate);
  }

  /** Returns a snapshot of the current field values for submission or delete confirmation. */
  public readDraft(): TransactionEntryDraftValues {
    return this.draft.readDraft();
  }

  /** Focuses the transaction date input once rendered. */
  public async focusDateField(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<TeDateInput>('te-date-input')?.focusInput();
  }

  /** Focuses the payee input once rendered. */
  public async focusPrimaryField(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<TePayeeInput>('te-payee-input')?.focusInput();
  }

  private handleInputKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      this.dispatchEvent(new CustomEvent('submit-form', { bubbles: true, composed: false }));
    }
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    const d = this.draft;
    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const dirLabels = directionLabelsForAccount(this.account);
    const unassigned = d.computeUnassigned();
    const isBalanced = quantizeRational(unassigned, sf).num === 0n;
    const counterAcct = d.entryCounterAccountId
      ? this.ledgerState.accounts[d.entryCounterAccountId]
      : undefined;
    const isCrossCurrency = !d.splitMode && Boolean(counterAcct && counterAcct.currencyId !== ccy);
    const resolvedPayeeId = d.entryPayeeName.trim()
      ? findPayeeByName(this.ledgerState, d.entryPayeeName)?.id
      : undefined;
    const memoSuggestions = buildMemoSuggestionOptions(
      suggestTransactionMemos(this.ledgerState, {
        payeeId: resolvedPayeeId,
        categoryOrAccountId: d.splitMode ? undefined : d.entryCounterAccountId || undefined,
      }),
    );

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
            .value=${d.entryDate}
            .referenceDate=${this.referenceDate}
            @date-change=${(e: CustomEvent<{ date: IsoDate }>) => d.setDate(e.detail.date)}
          ></te-date-input>
        </div>

        <label class="field">
          <span class="field-label">Number / Ref</span>
          <input
            type="text"
            class="te-input"
            placeholder="Optional #"
            aria-label="Check or reference number"
            .value=${d.entryNumber}
            @input=${(e: Event) => d.setNumber((e.currentTarget as HTMLInputElement).value)}
            @keydown=${(e: KeyboardEvent) => this.handleInputKeydown(e)}
          />
        </label>

        <div class="field">
          <span class="field-head">
            <label class="field-label">Payee</label>
            ${
              !this.isEditing
                ? html`<span class="field-hint">Autofills last category & amount</span>`
                : nothing
            }
          </span>
          <te-payee-input
            .options=${buildPayeePickerOptions(this.ledgerState)}
            .value=${d.entryPayeeName}
            placeholder="Merchant, employer, or counterparty…"
            ariaLabel="Payee"
            inputTestId="entry-payee-input"
            @payee-input=${(e: CustomEvent<{ name: string }>) => d.setPayeeName(e.detail.name)}
            @payee-pick=${(
              e: CustomEvent<{
                payeeId: string;
                name: string;
                relatedTarget?: EventTarget | null;
              }>,
            ) =>
              d.applyPayeeAutofill(e.detail.name, e.detail.payeeId, e.detail.relatedTarget ?? null)}
            @payee-blur=${(
              e: CustomEvent<{ name: string; payeeId?: string; relatedTarget: EventTarget | null }>,
            ) => d.applyPayeeAutofill(e.detail.name, e.detail.payeeId, e.detail.relatedTarget)}
          ></te-payee-input>
        </div>
      </div>

      <div class="row-grid-mid">
        <div class="field">
          <span class="field-head">
            <label class="field-label" for="entry-cat-field">Category or Transfer Account</label>
            <button
              type="button"
              class="te-btn te-btn-sm ${d.splitMode ? 'te-btn-primary' : ''}"
              title="Toggle multi-category split lines"
              data-testid="toggle-splits-btn"
              @click=${() => d.toggleSplitEditor()}
            >
              ${d.splitMode ? 'Single Category' : 'Split Lines…'}
            </button>
          </span>
          <te-account-picker
            .options=${buildAccountPickerOptions(this.ledgerState, {
              mode: 'categories-and-transfers',
              excludeAccountId: this.account.id,
              selectedAccountId: d.entryCounterAccountId,
              primaryCurrencyId: ccy,
            })}
            .value=${d.splitMode ? '' : d.entryCounterAccountId}
            .placeholder=${
              d.splitMode
                ? `Split across ${d.draftSplits.length} lines below`
                : 'Type to search category or account…'
            }
            ariaLabel="Category or transfer account"
            inputTestId="entry-category-select"
            ?disabled=${d.splitMode}
            @account-pick=${(e: CustomEvent<{ value: string }>) =>
              d.pickCounterAccount(e.detail.value)}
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
                .checked=${d.entryDirection === 'decrease'}
                @change=${() => d.setDirection('decrease')}
              />
              ${dirLabels.decrease}
            </label>
            <label class="seg-opt" data-testid="entry-direction-increase">
              <input
                type="radio"
                name="entry-direction"
                value="increase"
                .checked=${d.entryDirection === 'increase'}
                @change=${() => d.setDirection('increase')}
              />
              ${dirLabels.increase}
            </label>
          </div>
        </fieldset>

        <label class="field">
          <span class="field-label">Amount (${ccy})</span>
          <input
            type="text"
            class="te-input te-num"
            placeholder="0.00 or 40+9.75"
            aria-label="Transaction amount"
            data-testid="entry-amount-input"
            .value=${d.entryAmount}
            @input=${(e: Event) => d.updateAmount((e.currentTarget as HTMLInputElement).value)}
            @keydown=${(e: KeyboardEvent) => this.handleInputKeydown(e)}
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
            .options=${buildTagPickerOptions(this.ledgerState)}
            .selectedIds=${d.entryTagIds}
            @tags-change=${(e: CustomEvent<{ tagIds: readonly string[] }>) =>
              d.setTagIds(e.detail.tagIds)}
          ></te-tag-picker>
        </div>

        <div class="field">
          <span class="field-label">Memo</span>
          <te-memo-input
            placeholder="Notes or description…"
            ariaLabel="Memo"
            inputTestId="entry-memo-input"
            .value=${d.entryMemo}
            .suggestions=${memoSuggestions}
            @memo-input=${(e: CustomEvent<{ value: string }>) => {
              e.stopPropagation();
              d.setMemo(e.detail.value);
            }}
            @memo-submit=${(e: Event) => {
              e.stopPropagation();
              this.dispatchEvent(
                new CustomEvent('submit-form', { bubbles: true, composed: false }),
              );
            }}
          ></te-memo-input>
        </div>
      </div>

      ${
        isCrossCurrency && counterAcct
          ? html`
              <te-fx-conversion-bar
                .fromCurrency=${ccy}
                .toCurrency=${counterAcct.currencyId}
                .targetAmountInput=${d.fxTargetAmountInput}
                .rateInput=${d.fxRateInput}
                .saveToPriceTable=${d.saveFxToPriceTable}
                @target-amount-input=${(e: CustomEvent<{ value: string }>) =>
                  d.updateFxTargetAmount(e.detail.value)}
                @rate-input=${(e: CustomEvent<{ value: string }>) => d.updateFxRate(e.detail.value)}
                @save-rate-toggle=${(e: CustomEvent<{ checked: boolean }>) =>
                  d.setSaveFxToPriceTable(e.detail.checked)}
              ></te-fx-conversion-bar>
            `
          : nothing
      }
      ${d.splitMode ? this.renderSplitsEditor(ccy, unassigned, isBalanced) : nothing}
    `;
  }

  private renderSplitsEditor(ccy: string, unassigned: Rational, isBalanced: boolean) {
    const selectableAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !isStandardRootAccountId(a.id) && a.id !== this.account.id && !a.closed,
    );
    const resolvedPayeeId = this.draft.entryPayeeName.trim()
      ? findPayeeByName(this.ledgerState, this.draft.entryPayeeName)?.id
      : undefined;
    const { options, rows } = buildSplitsEditorBindings({
      ledgerState: this.ledgerState,
      primaryCurrencyId: ccy,
      selectableAccounts,
      draftSplits: this.draft.draftSplits,
      payeeId: resolvedPayeeId,
    });
    return html`
      <te-splits-editor
        docRegion="split-editor"
        directionStyle="segmented"
        amountCurrencyLabel=${ccy}
        addButtonLabel="+ Add Split Line"
        accountTestIdPrefix="split-account-"
        amountTestIdPrefix="split-amount-"
        .showColumnHeaders=${true}
        .showRemainderButton=${true}
        .allowEmpty=${true}
        .defaultDirection=${this.draft.entryDirection === 'increase' ? 'in' : 'out'}
        .options=${options}
        .rows=${rows}
        @rows-change=${(e: CustomEvent<{ rows: readonly EditableSplitRow[] }>) => {
          this.draft.setDraftSplits(
            mapEditableRowsToDraftSplits(this.ledgerState, e.detail.rows, this.draft.draftSplits),
          );
        }}
        @fill-split-remainder=${(e: CustomEvent<{ index: number }>) =>
          this.draft.fillRemainderIntoSplit(e.detail.index)}
        @memo-submit=${(e: Event) => {
          e.stopPropagation();
          this.dispatchEvent(new CustomEvent('submit-form', { bubbles: true, composed: false }));
        }}
      >
        <span slot="header">Split Lines (in ${ccy})</span>
        <span
          slot="header-status"
          data-testid="split-unassigned-badge"
          class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}"
        >
          Unassigned: ${formatCommodityMoney(this.ledgerState, ccy, unassigned)}
        </span>
      </te-splits-editor>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-entry-fields': TeTransactionEntryFields;
  }
}
