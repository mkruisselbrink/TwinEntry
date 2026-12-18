// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Preview table subcomponent (`<te-statement-import-preview-table>`) rendering evaluated
 * statement import rows with per-row disposition and counterpart category/transfer overrides.
 */

import {
  currencySpecForCommodity,
  formatMoney,
  smallestFractionForCommodity,
  type EvaluatedImportRow,
  type LedgerState,
  type StatementImportRowOverride,
  type StatementMatchDisposition,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import { teDataTableCss, teSurfaceCss, teTokensCss, type AccountPickerOption } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { teStatementImportDialogCss } from './te-statement-import-dialog.css.js';

export interface RowOverrideChangeDetail {
  readonly rowIndex: number;
  readonly patch: StatementImportRowOverride;
}

/** Preview table (`<te-statement-import-preview-table>`) showing parsed statement rows, match status, and categories. */
@customElement('te-statement-import-preview-table')
export class TeStatementImportPreviewTable extends LitElement {
  static styles = [teTokensCss, teSurfaceCss, teDataTableCss, teStatementImportDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public targetCurrencyId = 'USD';

  @property({ attribute: false })
  public rows: readonly EvaluatedImportRow[] = [];

  @property({ attribute: false })
  public counterpartOptions: readonly AccountPickerOption[] = [];

  private emitOverride(rowIndex: number, patch: StatementImportRowOverride): void {
    this.dispatchEvent(
      new CustomEvent<RowOverrideChangeDetail>('row-override-change', {
        detail: { rowIndex, patch },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderPayeeCell(r: EvaluatedImportRow) {
    const pName = r.payeeId ? this.ledgerState.payees[r.payeeId]?.name : undefined;
    return html`
      <div class="payee-primary">
        ${r.candidate.rawPayee || r.candidate.rawMemo || '(No payee)'}
      </div>
      <div class="payee-sub">
        ${
          r.payeeMatchKind === 'match-rule' && pName
            ? html`<span class="te-badge te-badge-ok">Rule → ${pName}</span>`
            : r.payeeMatchKind === 'exact-name' && pName
              ? html`<span class="te-badge">Payee: ${pName}</span>`
              : r.disposition === 'new' && r.newPayeeName
                ? html`<span class="te-badge">+ New: ${r.newPayeeName}</span>`
                : nothing
        }
        ${r.candidate.number ? html` · #${r.candidate.number}` : nothing}
        ${
          r.candidate.rawMemo && r.candidate.rawMemo !== r.candidate.rawPayee
            ? html` · ${r.candidate.rawMemo}`
            : nothing
        }
      </div>
    `;
  }

  protected updated(): void {
    for (const sel of this.renderRoot.querySelectorAll<HTMLSelectElement>(
      'select[data-expected-value]',
    )) {
      const expected = sel.dataset.expectedValue;
      if (expected !== undefined && sel.value !== expected) {
        sel.value = expected;
      }
    }
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const ccySpec = currencySpecForCommodity(this.ledgerState, this.targetCurrencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.targetCurrencyId);

    return html`
      <div
        class="table-wrap"
        tabindex="0"
        role="region"
        aria-labelledby="statement-preview-caption"
      >
        <table data-testid="statement-preview-table">
          <caption id="statement-preview-caption" class="sr-only">
            Statement import preview rows
          </caption>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Date</th>
              <th scope="col">Payee &amp; Bank Details</th>
              <th scope="col">Category / Match Target</th>
              <th scope="col" class="num-col">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${this.rows.map((r) => {
              const idx = r.candidate.index;
              const muted = r.disposition === 'duplicate' || r.disposition === 'skip';
              const canMatchExisting =
                r.defaultDisposition === 'match-existing' || r.disposition === 'match-existing';
              const canLinkTransfer =
                r.defaultDisposition === 'link-transfer' || r.disposition === 'link-transfer';
              return html`
                <tr class=${muted ? 'row-muted' : ''} data-testid="import-row-${idx}">
                  <td class="disposition-col">
                    <select
                      class="te-select"
                      aria-label="Import action for row ${idx + 1}"
                      data-testid="import-disposition-${idx}"
                      data-expected-value=${r.disposition}
                      .value=${live(r.disposition)}
                      @change=${(e: Event) =>
                        this.emitOverride(idx, {
                          disposition: (e.currentTarget as HTMLSelectElement)
                            .value as StatementMatchDisposition,
                        })}
                    >
                      <option value="new" ?selected=${r.disposition === 'new'}>Import New</option>
                      ${
                        canMatchExisting
                          ? html`<option
                              value="match-existing"
                              ?selected=${r.disposition === 'match-existing'}
                            >
                              Match Existing (· → C)
                            </option>`
                          : nothing
                      }
                      ${
                        canLinkTransfer
                          ? html`<option
                              value="link-transfer"
                              ?selected=${r.disposition === 'link-transfer'}
                            >
                              Link Transfer
                            </option>`
                          : nothing
                      }
                      ${
                        r.defaultDisposition === 'duplicate'
                          ? html`<option
                              value="duplicate"
                              ?selected=${r.disposition === 'duplicate'}
                            >
                              Duplicate (Skip)
                            </option>`
                          : nothing
                      }
                      <option value="skip" ?selected=${r.disposition === 'skip'}>Skip Row</option>
                    </select>
                  </td>
                  <td class="date-col">${r.candidate.postDate}</td>
                  <td>${this.renderPayeeCell(r)}</td>
                  <td class="counter-col">
                    ${
                      r.disposition === 'new'
                        ? html`
                            <te-account-picker
                              ariaLabel="Category or transfer account for row ${idx + 1}"
                              inputTestId="import-counter-account-${idx}"
                              .options=${this.counterpartOptions}
                              .value=${r.counterAccountId}
                              @account-pick=${(e: CustomEvent<{ value: string }>) =>
                                this.emitOverride(idx, {
                                  counterAccountId: e.detail.value,
                                })}
                            ></te-account-picker>
                          `
                        : html`<span class="payee-sub">${r.matchedSummary ?? 'Skipped'}</span>`
                    }
                  </td>
                  <td class="num-col">${formatMoney(r.candidate.amount, ccySpec, sf)}</td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-statement-import-preview-table': TeStatementImportPreviewTable;
  }
}
