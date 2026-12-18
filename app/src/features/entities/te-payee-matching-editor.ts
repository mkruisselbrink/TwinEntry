// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney `<PAYEE>` import-matching rule editor (`<te-payee-matching-editor>`) with
 * live bank-description test preview for `<te-payees-view>`.
 */

import {
  matchPayeeForImportedText,
  resolvePayeeMatchConfig,
  sanitizePayeeMatchKeys,
  type LedgerState,
  type Payee,
  type PayeeMatchType,
} from '@twinentry/core';
import { teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

const MATCH_MODE_OPTIONS: ReadonlyArray<{
  readonly value: PayeeMatchType;
  readonly label: string;
}> = [
  { value: 'disabled', label: 'No auto-matching' },
  { value: 'name', label: 'Payee name (substring)' },
  { value: 'name-exact', label: 'Payee name (exact)' },
  { value: 'keys', label: 'Match patterns' },
];

/** Editor (`<te-payee-matching-editor>`) for KMyMoney `<PAYEE>` bank-import matching rules with live sample testing. */
@customElement('te-payee-matching-editor')
export class TePayeeMatchingEditor extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    css`
      :host {
        display: block;
        border-bottom: 1px solid var(--_te-border);
        background: var(--_te-bg-subtle);
      }

      fieldset.match-fieldset {
        margin: 0;
        padding: 10px 14px 12px;
        border: none;
        min-inline-size: 0;
      }

      legend.match-legend {
        padding: 0;
        margin-block-end: 8px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--_te-text-muted);
      }

      .mode-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        font-size: 12px;
      }

      .choice-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .choice-item input {
        margin: 0;
        accent-color: var(--_te-accent-strong);
      }

      .choice-item label {
        cursor: pointer;
      }

      .keys-form {
        margin-block-start: 10px;
        display: grid;
        grid-template-columns: minmax(220px, 1fr) auto;
        gap: 8px;
        align-items: start;
      }

      .stacked-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .stacked-field label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .hint {
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      textarea.keys-textarea {
        font: inherit;
        color: inherit;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        line-height: 1.45;
        min-height: 58px;
        resize: vertical;
      }

      .test-row {
        margin-block-start: 10px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        font-size: 12px;
      }

      .test-row label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .test-input {
        width: 240px;
        max-width: 100%;
      }

      .choice-item-gap {
        margin-inline-start: 8px;
      }

      .save-patterns-btn {
        margin-block-start: 38px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public payee!: Payee;

  @state()
  private keysDraft = '';

  @state()
  private sampleBankText = '';

  private syncedPayeeKey = '';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('payee') && this.payee) {
      const cfg = resolvePayeeMatchConfig(this.payee);
      const sig = `${this.payee.id}:${cfg.matchType}:${cfg.matchKeys.join('\n')}`;
      if (sig !== this.syncedPayeeKey) {
        this.syncedPayeeKey = sig;
        this.keysDraft = cfg.matchKeys.join('\n');
      }
    }
  }

  private updateMode(nextType: PayeeMatchType): void {
    const cfg = resolvePayeeMatchConfig(this.payee);
    const seedKeys =
      nextType === 'keys'
        ? sanitizePayeeMatchKeys(
            this.keysDraft.trim() ? this.keysDraft.split('\n') : [this.payee.name.toUpperCase()],
          )
        : undefined;
    if (nextType === 'keys' && seedKeys) {
      this.keysDraft = seedKeys.join('\n');
    }
    emitLedgerCommand(this, {
      type: 'upsert-payee',
      payee: {
        ...this.payee,
        matchType: nextType,
        matchIgnoreCase: cfg.matchIgnoreCase,
        matchKeys: seedKeys,
      },
    });
  }

  private toggleIgnoreCase(checked: boolean): void {
    const cfg = resolvePayeeMatchConfig(this.payee);
    emitLedgerCommand(this, {
      type: 'upsert-payee',
      payee: {
        ...this.payee,
        matchType: cfg.matchType,
        matchIgnoreCase: checked,
        matchKeys: cfg.matchType === 'keys' ? cfg.matchKeys : undefined,
      },
    });
  }

  private saveKeys(ev: Event): void {
    ev.preventDefault();
    const cfg = resolvePayeeMatchConfig(this.payee);
    const parsedKeys = sanitizePayeeMatchKeys(this.keysDraft.split('\n'));
    emitLedgerCommand(this, {
      type: 'upsert-payee',
      payee: {
        ...this.payee,
        matchType: 'keys',
        matchIgnoreCase: cfg.matchIgnoreCase,
        matchKeys: parsedKeys,
      },
    });
  }

  protected render() {
    if (!this.payee || !this.ledgerState) return nothing;
    const cfg = resolvePayeeMatchConfig(this.payee);
    const previewState: LedgerState =
      cfg.matchType === 'keys'
        ? {
            ...this.ledgerState,
            payees: {
              ...this.ledgerState.payees,
              [this.payee.id]: {
                ...this.payee,
                matchType: 'keys',
                matchKeys: sanitizePayeeMatchKeys(this.keysDraft.split('\n')),
              },
            },
          }
        : this.ledgerState;
    const testHit = this.sampleBankText.trim()
      ? matchPayeeForImportedText(previewState, this.sampleBankText)
      : null;

    return html`
      <fieldset
        class="match-fieldset"
        data-testid="payee-matching-editor"
        data-doc-region="payee-matching-editor"
      >
        <legend class="match-legend">Bank Import Matching Rules (&lt;PAYEE&gt;)</legend>

        <div class="mode-row">
          ${MATCH_MODE_OPTIONS.map((opt) => {
            const radioId = `payee-match-mode-${opt.value}`;
            return html`
              <span class="choice-item">
                <input
                  type="radio"
                  id=${radioId}
                  name="payee-match-mode"
                  data-testid="payee-match-mode-${opt.value}"
                  .value=${opt.value}
                  .checked=${cfg.matchType === opt.value}
                  @change=${() => this.updateMode(opt.value)}
                />
                <label for=${radioId}>${opt.label}</label>
              </span>
            `;
          })}
          ${
            cfg.matchType !== 'disabled'
              ? html`
                  <span class="choice-item choice-item-gap">
                    <input
                      type="checkbox"
                      id="payee-match-ignore-case"
                      data-testid="payee-match-ignore-case"
                      .checked=${cfg.matchIgnoreCase}
                      @change=${(e: Event) =>
                        this.toggleIgnoreCase((e.currentTarget as HTMLInputElement).checked)}
                    />
                    <label for="payee-match-ignore-case">Ignore case</label>
                  </span>
                `
              : nothing
          }
        </div>

        ${
          cfg.matchType === 'keys'
            ? html`
                <form class="keys-form" @submit=${(e: Event) => this.saveKeys(e)}>
                  <div class="stacked-field">
                    <label for="payee-match-keys-input">
                      Match patterns (one substring or regular expression per line):
                    </label>
                    <span id="payee-match-keys-hint" class="hint">
                      Stored losslessly in KMyMoney <code>matchkey</code>; longest match wins during
                      OFX/QFX &amp; CSV import.
                    </span>
                    <textarea
                      id="payee-match-keys-input"
                      name="matchKeys"
                      class="te-input keys-textarea"
                      data-testid="payee-match-keys-textarea"
                      aria-describedby="payee-match-keys-hint"
                      autocorrect="off"
                      autocapitalize="none"
                      spellcheck="false"
                      rows="3"
                      .value=${this.keysDraft}
                      @input=${(e: Event) => {
                        this.keysDraft = (e.currentTarget as HTMLTextAreaElement).value;
                      }}
                    ></textarea>
                  </div>
                  <button
                    type="submit"
                    class="te-btn te-btn-primary te-btn-sm save-patterns-btn"
                    data-testid="save-payee-match-keys-btn"
                  >
                    Save Patterns
                  </button>
                </form>
              `
            : nothing
        }

        <div class="test-row">
          <label for="payee-match-test-input">Test sample bank text:</label>
          <input
            type="text"
            id="payee-match-test-input"
            name="sampleBankText"
            class="te-input test-input"
            data-testid="payee-match-test-input"
            placeholder="e.g. POS BALLARD MKT #04"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            .value=${this.sampleBankText}
            @input=${(e: Event) => {
              this.sampleBankText = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <span role="status" data-testid="payee-match-test-status">
            ${
              !this.sampleBankText.trim()
                ? nothing
                : testHit?.payee.id === this.payee.id
                  ? html`<span class="te-badge te-badge-ok">
                      Matches "${this.payee.name}" (${testHit.matchedBy})
                    </span>`
                  : testHit
                    ? html`<span class="te-badge te-badge-warn">
                        Matches "${testHit.payee.name}" instead
                      </span>`
                    : html`<span class="te-badge">No payee match (would create new)</span>`
            }
          </span>
        </div>
      </fieldset>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-payee-matching-editor': TePayeeMatchingEditor;
  }
}
