// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Form-field child custom element (`<te-account-opening-fields>`) for
 * `<te-account-dialog>`, owning hierarchy parent, currency, institution,
 * opening date, brokerage link, and opening balance controls.
 */

import {
  STANDARD_ACCOUNT_IDS,
  accountGroupForType,
  buildAccountHierarchyRows,
  hasAccountParentCycle,
  isCategoryAccountType,
  isLiabilityAccountType,
  isStandardRootAccountId,
  type AccountType,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-commodity-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-institution-picker';
import {
  buildCommodityPickerOptions,
  buildInstitutionPickerOptions,
  teTokensCss,
} from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';

/** Discriminated payload emitted by `<te-account-opening-fields>` on `account-field-change`. */
export type AccountOpeningFieldChangeDetail =
  | { readonly field: 'parentId'; readonly value: string }
  | { readonly field: 'currencyId'; readonly value: string }
  | { readonly field: 'institutionId'; readonly value: string }
  | { readonly field: 'accountNumber'; readonly value: string }
  | { readonly field: 'openingDate'; readonly value: IsoDate }
  | { readonly field: 'brokerageAccountId'; readonly value: string }
  | { readonly field: 'createMatchingBrokerage'; readonly value: boolean }
  | { readonly field: 'openingBalanceInput'; readonly value: string };

/**
 * Account hierarchy, currency, institution, brokerage, and opening-balance fields (`<te-account-opening-fields>`).
 *
 * @fires account-field-change - Fired when any account configuration or opening field changes.
 */
@customElement('te-account-opening-fields')
export class TeAccountOpeningFields extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      :host {
        display: block;
      }

      .auto-brokerage-check {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public editingAccountId: string | null = null;

  @property({ type: String })
  public accountType: AccountType = 'checking';

  @property({ type: String })
  public accountName = '';

  @property({ type: String })
  public parentId = '';

  @property({ type: String })
  public currencyId = '';

  @property({ type: Boolean })
  public lockCurrency = false;

  @property({ type: String })
  public institutionId = '';

  @property({ type: String })
  public accountNumber = '';

  @property({ type: String })
  public openingDate: IsoDate = '';

  @property({ type: String })
  public brokerageAccountId = '';

  @property({ type: Boolean })
  public createMatchingBrokerage = true;

  @property({ type: String })
  public openingBalanceInput = '';

  private emitFieldChange(detail: AccountOpeningFieldChangeDetail): void {
    this.dispatchEvent(
      new CustomEvent<AccountOpeningFieldChangeDetail>('account-field-change', {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const existing = this.editingAccountId
      ? this.ledgerState.accounts[this.editingAccountId]
      : undefined;
    const group = accountGroupForType(this.accountType);
    const parentRoot =
      group === 'liability'
        ? STANDARD_ACCOUNT_IDS.liability
        : group === 'equity'
          ? STANDARD_ACCOUNT_IDS.equity
          : STANDARD_ACCOUNT_IDS.asset;

    const eligibleParents = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [parentRoot],
      includeRootNodes: false,
      includeClosed: true,
      filterAccount: (cand) => {
        if (cand.type === 'stock') return false;
        if (!existing) return true;
        return !hasAccountParentCycle(this.ledgerState.accounts, existing.id, cand.id);
      },
    });

    const cashAccountsForBrokerage = Object.values(this.ledgerState.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) &&
          !isCategoryAccountType(a.type) &&
          a.type !== 'investment' &&
          a.type !== 'stock' &&
          a.id !== this.editingAccountId &&
          !a.closed,
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    return html`
      <div class="dlg-form">
        <div class="grid-2">
          <div class="field">
            <span class="field-label">Parent Account</span>
            <te-account-picker
              ariaLabel="Parent account"
              inputTestId="account-modal-parent-select"
              ?disabled=${existing?.type === 'stock'}
              .options=${[
                {
                  id: '',
                  label: `Top-Level (${group.charAt(0).toUpperCase() + group.slice(1)})`,
                  searchText: `top level ${group}`.toLowerCase(),
                },
                ...eligibleParents.map((node) => ({
                  id: node.account.id,
                  label: `${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}`,
                  searchText: `${node.account.name} ${node.account.id}`.toLowerCase(),
                })),
              ]}
              .value=${this.parentId}
              @account-pick=${(e: CustomEvent<{ value: string }>) =>
                this.emitFieldChange({ field: 'parentId', value: e.detail.value })}
            ></te-account-picker>
          </div>

          <div class="field">
            <span class="field-head">
              <span class="field-label">Currency</span>
              ${
                this.lockCurrency
                  ? html`<span class="field-hint">Locked (has activity)</span>`
                  : nothing
              }
            </span>
            ${
              existing?.type === 'stock'
                ? html`<input
                    type="text"
                    class="te-input"
                    aria-label="Currency"
                    disabled
                    .value=${existing.currencyId}
                  />`
                : html`<te-commodity-picker
                    ariaLabel="Currency"
                    ?disabled=${this.lockCurrency}
                    .options=${buildCommodityPickerOptions(this.ledgerState, {
                      kind: 'currency',
                    })}
                    .value=${this.currencyId}
                    @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) =>
                      this.emitFieldChange({ field: 'currencyId', value: e.detail.commodityId })}
                  ></te-commodity-picker>`
            }
          </div>
        </div>

        <div class="grid-3">
          <div class="field">
            <span class="field-label">Institution</span>
            <te-institution-picker
              ariaLabel="Institution"
              inputTestId="account-modal-institution-select"
              .options=${buildInstitutionPickerOptions(this.ledgerState, {
                allowEmpty: true,
                emptyLabel: 'No Institution',
              })}
              .value=${this.institutionId}
              @institution-pick=${(e: CustomEvent<{ institutionId: string }>) =>
                this.emitFieldChange({ field: 'institutionId', value: e.detail.institutionId })}
            ></te-institution-picker>
          </div>

          <label class="field">
            <span class="field-label">Account / Card Number</span>
            <input
              type="text"
              class="te-input"
              placeholder="Optional #"
              .value=${this.accountNumber}
              @input=${(e: Event) =>
                this.emitFieldChange({
                  field: 'accountNumber',
                  value: (e.currentTarget as HTMLInputElement).value,
                })}
            />
          </label>

          <div class="field">
            <span class="field-label">Opening Date</span>
            <te-date-input
              ariaLabel="Opening Date"
              .value=${this.openingDate}
              @date-change=${(e: CustomEvent<{ date: string }>) =>
                this.emitFieldChange({ field: 'openingDate', value: e.detail.date })}
            ></te-date-input>
          </div>
        </div>

        ${
          this.accountType === 'investment'
            ? html`
                <div class="field">
                  <span class="field-label"> Linked Brokerage / Cash Settlement Account </span>
                  <te-account-picker
                    ariaLabel="Linked brokerage or cash settlement account"
                    ?disabled=${!existing && this.createMatchingBrokerage}
                    .options=${[
                      { id: '', label: 'None', searchText: 'none clear' },
                      ...cashAccountsForBrokerage.map((ca) => ({
                        id: ca.id,
                        label: `${ca.name} (${ca.currencyId})`,
                        searchText: `${ca.name} ${ca.currencyId} ${ca.id}`.toLowerCase(),
                      })),
                    ]}
                    .value=${this.brokerageAccountId}
                    @account-pick=${(e: CustomEvent<{ value: string }>) =>
                      this.emitFieldChange({
                        field: 'brokerageAccountId',
                        value: e.detail.value,
                      })}
                  ></te-account-picker>
                </div>
                ${
                  !existing
                    ? html`
                        <label class="auto-brokerage-check">
                          <input
                            type="checkbox"
                            data-testid="account-auto-brokerage-checkbox"
                            .checked=${this.createMatchingBrokerage}
                            @change=${(e: Event) =>
                              this.emitFieldChange({
                                field: 'createMatchingBrokerage',
                                value: (e.currentTarget as HTMLInputElement).checked,
                              })}
                          />
                          Create matching Brokerage account
                          (${
                            this.accountName.trim()
                              ? `${this.accountName.trim()} (Brokerage)`
                              : '<Name> (Brokerage)'
                          })
                        </label>
                      `
                    : nothing
                }
              `
            : !existing
              ? html`
                  <label class="field">
                    <span class="field-head">
                      <span class="field-label">
                        ${
                          isLiabilityAccountType(this.accountType)
                            ? `Opening Balance Owed (${this.currencyId})`
                            : `Opening Balance (${this.currencyId})`
                        }
                      </span>
                      <span class="field-hint">
                        ${
                          isLiabilityAccountType(this.accountType)
                            ? 'Optional — enter positive amount owed'
                            : 'Optional — creates an Opening Balances entry'
                        }
                      </span>
                    </span>
                    <input
                      type="text"
                      class="te-input te-num"
                      data-testid="account-modal-opening-balance"
                      placeholder="0.00"
                      .value=${this.openingBalanceInput}
                      @input=${(e: Event) =>
                        this.emitFieldChange({
                          field: 'openingBalanceInput',
                          value: (e.currentTarget as HTMLInputElement).value,
                        })}
                    />
                  </label>
                `
              : nothing
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-account-opening-fields': TeAccountOpeningFields;
  }
}
