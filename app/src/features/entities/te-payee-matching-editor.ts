// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney `<PAYEE>` import-matching and memo-link rule editor (`<te-payee-matching-editor>`)
 * with live bank-description and memo-link previews for `<te-payees-view>`.
 */

import {
  compileSafePayeeRegex,
  extractMemoLinkSegments,
  matchPayeeForImportedText,
  resolvePayeeMatchConfig,
  sanitizeHttpsUrl,
  sanitizePayeeMatchKeys,
  type LedgerState,
  type Payee,
  type PayeeLinkRule,
  type PayeeMatchType,
} from '@twinentry/core';
import { renderMemoWithPayeeLinks, teSurfaceCss, teTokensCss } from '@twinentry/ui';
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

/** Editor (`<te-payee-matching-editor>`) for KMyMoney `<PAYEE>` import-matching and memo-link rules. */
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
      .mode-row,
      .test-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        font-size: 12px;
      }
      .test-row {
        margin-block-start: 10px;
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
      .stacked-field label,
      .test-row label,
      .hint {
        font-size: 11px;
        color: var(--_te-text-muted);
      }
      .stacked-field label,
      .test-row label {
        font-weight: 600;
      }
      textarea.keys-textarea {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        line-height: 1.45;
        min-height: 58px;
        resize: vertical;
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
      .link-grid {
        display: grid;
        grid-template-columns: minmax(180px, 1fr) minmax(240px, 1.5fr) auto;
        gap: 8px;
        align-items: end;
      }
      .link-actions {
        display: inline-flex;
        gap: 6px;
        align-items: center;
      }
      .memo-link {
        color: var(--te-accent, light-dark(#1d4ed8, #60a5fa));
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .memo-link:hover {
        color: var(--te-accent-strong, light-dark(#1e40af, #93c5fd));
      }
      @media (max-width: 780px) {
        .link-grid {
          grid-template-columns: 1fr;
        }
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

  @state()
  private linkPatternDraft = '';

  @state()
  private linkUrlDraft = '';

  @state()
  private linkSampleMemo = '';

  private syncedPayeeKey = '';
  private syncedLinkKey = '';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('payee') && this.payee) {
      const cfg = resolvePayeeMatchConfig(this.payee);
      const sig = `${this.payee.id}:${cfg.matchType}:${cfg.matchKeys.join('\n')}`;
      if (sig !== this.syncedPayeeKey) {
        this.syncedPayeeKey = sig;
        this.keysDraft = cfg.matchKeys.join('\n');
      }
      const linkSig = `${this.payee.id}:${this.payee.linkRule?.pattern ?? ''}:${this.payee.linkRule?.urlTemplate ?? ''}`;
      if (linkSig !== this.syncedLinkKey) {
        this.syncedLinkKey = linkSig;
        this.linkPatternDraft = this.payee.linkRule?.pattern ?? '';
        this.linkUrlDraft = this.payee.linkRule?.urlTemplate ?? '';
      }
    }
  }

  private emitPayeePatch(patch: Partial<Payee>): void {
    emitLedgerCommand(this, { type: 'upsert-payee', payee: { ...this.payee, ...patch } });
  }

  private updateMode(nextType: PayeeMatchType): void {
    const cfg = resolvePayeeMatchConfig(this.payee);
    const seedKeys =
      nextType === 'keys'
        ? sanitizePayeeMatchKeys(
            this.keysDraft.trim() ? this.keysDraft.split('\n') : [this.payee.name.toUpperCase()],
          )
        : undefined;
    if (nextType === 'keys' && seedKeys) this.keysDraft = seedKeys.join('\n');
    this.emitPayeePatch({
      matchType: nextType,
      matchIgnoreCase: cfg.matchIgnoreCase,
      matchKeys: seedKeys,
    });
  }

  private toggleIgnoreCase(checked: boolean): void {
    const cfg = resolvePayeeMatchConfig(this.payee);
    this.emitPayeePatch({
      matchType: cfg.matchType,
      matchIgnoreCase: checked,
      matchKeys: cfg.matchType === 'keys' ? cfg.matchKeys : undefined,
    });
  }

  private saveKeys(ev: Event): void {
    ev.preventDefault();
    const cfg = resolvePayeeMatchConfig(this.payee);
    this.emitPayeePatch({
      matchType: 'keys',
      matchIgnoreCase: cfg.matchIgnoreCase,
      matchKeys: sanitizePayeeMatchKeys(this.keysDraft.split('\n')),
    });
  }

  private evaluateLinkRuleDraft(): {
    readonly error: string | null;
    readonly canSave: boolean;
    readonly rule?: PayeeLinkRule;
  } {
    const pattern = this.linkPatternDraft;
    const urlTemplate = this.linkUrlDraft.trim();
    if (!pattern && !urlTemplate) return { error: null, canSave: true, rule: undefined };
    if (pattern && !compileSafePayeeRegex(pattern))
      return { error: 'Invalid regex', canSave: false };
    if (urlTemplate && !sanitizeHttpsUrl(urlTemplate.replace(/\{[0-9]\}/g, 'sample'))) {
      return { error: 'URL must use https://', canSave: false };
    }
    if (!pattern) return { error: 'Invalid regex', canSave: false };
    if (!urlTemplate) return { error: 'URL must use https://', canSave: false };
    return { error: null, canSave: true, rule: { pattern, urlTemplate } };
  }

  private saveLinkRule(ev: Event): void {
    ev.preventDefault();
    const validation = this.evaluateLinkRuleDraft();
    if (validation.canSave) this.emitPayeePatch({ linkRule: validation.rule });
  }

  private clearLinkRule(): void {
    this.linkPatternDraft = '';
    this.linkUrlDraft = '';
    if (this.payee.linkRule) this.emitPayeePatch({ linkRule: undefined });
  }

  private renderCodeInput(
    id: string,
    testId: string,
    placeholder: string,
    value: string,
    onInput: (val: string) => void,
    extraClass = '',
  ) {
    return html`<input
      type="text"
      id=${id}
      class="te-input ${extraClass}"
      data-testid=${testId}
      placeholder=${placeholder}
      autocorrect="off"
      autocapitalize="none"
      spellcheck="false"
      .value=${value}
      @input=${(e: Event) => onInput((e.currentTarget as HTMLInputElement).value)}
    />`;
  }

  private renderLinkRuleSection() {
    const validation = this.evaluateLinkRuleDraft();
    const previewPayee: Payee = { ...this.payee, linkRule: validation.rule };
    const firstLink =
      validation.rule && this.linkSampleMemo
        ? extractMemoLinkSegments(this.linkSampleMemo, previewPayee).find((s) => s.kind === 'link')
        : undefined;
    const hasLinkData = Boolean(
      this.linkPatternDraft || this.linkUrlDraft.trim() || this.payee.linkRule,
    );

    return html`
      <fieldset
        class="match-fieldset"
        data-testid="payee-link-rule-editor"
        data-doc-region="payee-link-rule-editor"
      >
        <legend class="match-legend">Memo Link Matching</legend>
        <form class="link-grid" @submit=${(e: Event) => this.saveLinkRule(e)}>
          <div class="stacked-field">
            <label for="payee-link-pattern-input">Memo regex pattern:</label>
            ${this.renderCodeInput(
              'payee-link-pattern-input',
              'payee-link-pattern-input',
              'e.g. INV-(\\d+)',
              this.linkPatternDraft,
              (v) => (this.linkPatternDraft = v),
            )}
          </div>
          <div class="stacked-field">
            <label for="payee-link-url-input">HTTPS URL template:</label>
            ${this.renderCodeInput(
              'payee-link-url-input',
              'payee-link-url-input',
              'https://billing.example.com/invoices/{1}',
              this.linkUrlDraft,
              (v) => (this.linkUrlDraft = v),
            )}
          </div>
          <div class="link-actions">
            <button
              type="submit"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="save-payee-link-rule-btn"
              ?disabled=${!validation.canSave}
            >
              Save Link Rule
            </button>
            ${
              hasLinkData
                ? html`<button
                    type="button"
                    class="te-btn te-btn-sm"
                    data-testid="clear-payee-link-rule-btn"
                    @click=${() => this.clearLinkRule()}
                  >
                    Clear
                  </button>`
                : nothing
            }
          </div>
        </form>
        <div class="test-row">
          <label for="payee-link-preview-input">Preview memo:</label>
          ${this.renderCodeInput(
            'payee-link-preview-input',
            'payee-link-preview-input',
            'e.g. Paid INV-1042 online',
            this.linkSampleMemo,
            (v) => (this.linkSampleMemo = v),
            'test-input',
          )}
          <span role="status" data-testid="payee-link-preview-status">
            ${
              validation.error
                ? html`<span
                    class="te-badge te-badge-danger"
                    data-testid="payee-link-validation-error"
                  >
                    ${validation.error}
                  </span>`
                : !validation.rule
                  ? nothing
                  : !this.linkSampleMemo
                    ? html`<span class="te-badge te-badge-ok">Valid HTTPS link rule</span>`
                    : firstLink
                      ? html`<span data-testid="payee-link-preview-result">
                            ${renderMemoWithPayeeLinks(this.linkSampleMemo, previewPayee)}
                          </span>
                          <code class="hint">${firstLink.href}</code>`
                      : html`<span class="te-badge">No regex match in preview memo</span>`
            }
          </span>
        </div>
      </fieldset>
    `;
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
          ${this.renderCodeInput(
            'payee-match-test-input',
            'payee-match-test-input',
            'e.g. POS BALLARD MKT #04',
            this.sampleBankText,
            (v) => (this.sampleBankText = v),
            'test-input',
          )}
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
      ${this.renderLinkRuleSection()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-payee-matching-editor': TePayeeMatchingEditor;
  }
}
