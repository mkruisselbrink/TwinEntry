// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Configurable CSV delimiter, date format, sign, and column-mapping fieldset
 * (`<te-statement-import-csv-mapper>`) for `<te-statement-import-dialog>`.
 */

import type { CsvAmountMode, CsvDateFormat, CsvDelimiter, CsvImportProfile } from '@twinentry/core';
import { teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';

/** Interactive CSV column-mapping form (`<te-statement-import-csv-mapper>`) for bank statement imports. */
@customElement('te-statement-import-csv-mapper')
export class TeStatementImportCsvMapper extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    css`
      :host {
        display: block;
        margin-block-start: 10px;
      }

      fieldset.csv-fieldset {
        margin: 0;
        padding: 10px 12px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-subtle);
        min-inline-size: 0;
      }

      legend.csv-legend {
        padding: 0 4px;
        font-size: 11px;
        font-weight: 700;
        color: var(--_te-text-muted);
      }

      .header-strip {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-block-end: 8px;
      }

      .mapper-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 8px;
        align-items: end;
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .field label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .inline-check {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        padding-block-end: 4px;
      }

      .inline-check input {
        margin: 0;
      }

      .header-badges {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
        accent-color: var(--_te-accent-strong);
      }
    `,
  ];

  @property({ attribute: false })
  public headers: readonly string[] = [];

  @property({ attribute: false })
  public profile!: CsvImportProfile;

  @property({ type: Boolean })
  public hasSavedProfile = false;

  private emitPatch(patch: Partial<CsvImportProfile>): void {
    this.dispatchEvent(
      new CustomEvent<{ profile: CsvImportProfile }>('csv-profile-change', {
        detail: { profile: { ...this.profile, ...patch } },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderColumnSelect(
    id: string,
    label: string,
    selectedCol: number,
    allowNone: boolean,
    onSelect: (col: number) => void,
  ) {
    const strVal = String(selectedCol);
    return html`
      <div class="field">
        <label for=${id}>${label}</label>
        <select
          id=${id}
          class="te-select"
          data-testid=${id}
          data-expected-value=${strVal}
          .value=${live(strVal)}
          @change=${(e: Event) =>
            onSelect(Number.parseInt((e.currentTarget as HTMLSelectElement).value, 10))}
        >
          ${
            allowNone
              ? html`<option value="-1" ?selected=${selectedCol === -1}>(None)</option>`
              : nothing
          }
          ${this.headers.map(
            (h, idx) => html`
              <option value=${String(idx)} ?selected=${selectedCol === idx}>
                ${idx + 1}: ${h}
              </option>
            `,
          )}
        </select>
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
    if (!this.profile) return nothing;
    const p = this.profile;

    return html`
      <fieldset class="csv-fieldset" data-testid="csv-column-mapper">
        <legend class="csv-legend">CSV Column &amp; Format Mapping</legend>

        <div class="header-strip">
          <div class="header-badges">
            ${
              this.hasSavedProfile
                ? html`<span class="te-badge te-badge-ok" data-testid="saved-csv-profile-badge">
                    Saved account profile loaded
                  </span>`
                : html`<span class="te-badge">Auto-detected columns</span>`
            }
          </div>
          <div class="header-actions">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="reset-csv-profile-btn"
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('reset-csv-profile', { bubbles: true, composed: true }),
                )}
            >
              Auto-Detect Columns
            </button>
          </div>
        </div>

        <div class="mapper-grid">
          <div class="field">
            <label for="csv-delimiter-select">Delimiter</label>
            <select
              id="csv-delimiter-select"
              class="te-select"
              data-testid="csv-delimiter-select"
              data-expected-value=${p.delimiter}
              .value=${live(p.delimiter)}
              @change=${(e: Event) => {
                const nextDelim = (e.currentTarget as HTMLSelectElement).value as CsvDelimiter;
                this.dispatchEvent(
                  new CustomEvent<{ delimiter: CsvDelimiter }>('csv-delimiter-change', {
                    detail: { delimiter: nextDelim },
                    bubbles: true,
                    composed: true,
                  }),
                );
              }}
            >
              <option value="," ?selected=${p.delimiter === ','}>Comma (,)</option>
              <option value=";" ?selected=${p.delimiter === ';'}>Semicolon (;)</option>
              <option value="	" ?selected=${p.delimiter === '\t'}>Tab</option>
            </select>
          </div>

          <div class="field">
            <label for="csv-date-format-select">Date Format</label>
            <select
              id="csv-date-format-select"
              class="te-select"
              data-testid="csv-date-format-select"
              data-expected-value=${p.dateFormat}
              .value=${live(p.dateFormat)}
              @change=${(e: Event) =>
                this.emitPatch({
                  dateFormat: (e.currentTarget as HTMLSelectElement).value as CsvDateFormat,
                })}
            >
              <option value="auto" ?selected=${p.dateFormat === 'auto'}>Auto</option>
              <option value="YYYY-MM-DD" ?selected=${p.dateFormat === 'YYYY-MM-DD'}>
                YYYY-MM-DD
              </option>
              <option value="MM/DD/YYYY" ?selected=${p.dateFormat === 'MM/DD/YYYY'}>
                MM/DD/YYYY
              </option>
              <option value="DD/MM/YYYY" ?selected=${p.dateFormat === 'DD/MM/YYYY'}>
                DD/MM/YYYY
              </option>
              <option value="DD.MM.YYYY" ?selected=${p.dateFormat === 'DD.MM.YYYY'}>
                DD.MM.YYYY
              </option>
            </select>
          </div>

          <div class="field">
            <label for="csv-skip-headers-input">Skip Header Rows</label>
            <input
              type="number"
              id="csv-skip-headers-input"
              class="te-input"
              data-testid="csv-skip-headers-input"
              min="0"
              max="50"
              .value=${String(p.skipHeaderRows)}
              @change=${(e: Event) => {
                const n = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                this.emitPatch({ skipHeaderRows: Number.isFinite(n) && n >= 0 ? n : 0 });
              }}
            />
          </div>

          <div class="field">
            <label for="csv-amount-mode-select">Amount Columns</label>
            <select
              id="csv-amount-mode-select"
              class="te-select"
              data-testid="csv-amount-mode-select"
              data-expected-value=${p.amountMode}
              .value=${live(p.amountMode)}
              @change=${(e: Event) =>
                this.emitPatch({
                  amountMode: (e.currentTarget as HTMLSelectElement).value as CsvAmountMode,
                })}
            >
              <option value="signed" ?selected=${p.amountMode === 'signed'}>
                Single Signed Amount
              </option>
              <option value="inflow-outflow" ?selected=${p.amountMode === 'inflow-outflow'}>
                Separate Outflow / Inflow
              </option>
            </select>
          </div>

          <div class="inline-check">
            <input
              type="checkbox"
              id="csv-invert-sign-checkbox"
              data-testid="csv-invert-sign-checkbox"
              .checked=${p.invertSign}
              @change=${(e: Event) =>
                this.emitPatch({ invertSign: (e.currentTarget as HTMLInputElement).checked })}
            />
            <label for="csv-invert-sign-checkbox">Invert sign</label>
          </div>

          ${this.renderColumnSelect('csv-col-date', 'Date Column', p.dateColumn, false, (c) =>
            this.emitPatch({ dateColumn: c }),
          )}
          ${this.renderColumnSelect('csv-col-payee', 'Payee / Merchant', p.payeeColumn, true, (c) =>
            this.emitPatch({ payeeColumn: c }),
          )}
          ${this.renderColumnSelect('csv-col-memo', 'Memo / Notes', p.memoColumn, true, (c) =>
            this.emitPatch({ memoColumn: c }),
          )}
          ${
            p.amountMode === 'signed'
              ? this.renderColumnSelect(
                  'csv-col-signed-amount',
                  'Signed Amount',
                  p.signedAmountColumn,
                  false,
                  (c) => this.emitPatch({ signedAmountColumn: c }),
                )
              : html`
                  ${this.renderColumnSelect(
                    'csv-col-outflow',
                    'Outflow / Debit',
                    p.outflowColumn,
                    true,
                    (c) => this.emitPatch({ outflowColumn: c }),
                  )}
                  ${this.renderColumnSelect(
                    'csv-col-inflow',
                    'Inflow / Credit',
                    p.inflowColumn,
                    true,
                    (c) => this.emitPatch({ inflowColumn: c }),
                  )}
                `
          }
          ${this.renderColumnSelect('csv-col-number', 'Check #', p.numberColumn, true, (c) =>
            this.emitPatch({ numberColumn: c }),
          )}
          ${this.renderColumnSelect(
            'csv-col-category',
            'Category Hint',
            p.categoryColumn,
            true,
            (c) => this.emitPatch({ categoryColumn: c }),
          )}
          ${this.renderColumnSelect('csv-col-bankid', 'Bank / Ref ID', p.bankIdColumn, true, (c) =>
            this.emitPatch({ bankIdColumn: c }),
          )}
        </div>
      </fieldset>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-statement-import-csv-mapper': TeStatementImportCsvMapper;
  }
}
