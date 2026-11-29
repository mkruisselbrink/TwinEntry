// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Bank Statement Import modal (`<te-statement-import-dialog>`) supporting client-side
 * OFX/QFX (SGML v1 & XML v2) and configurable CSV files with saved per-account mapping
 * profiles, `Split.bankId` deduplication, ±4-day/check-# uncleared split matching,
 * Payee `<MATCH>` categorization, opposite-sign transfer linking, and atomic Undo.
 */

import {
  buildStatementImportBatchCommand,
  currencySpecForCommodity,
  evaluateStatementImport,
  formatMoney,
  inferCsvImportProfile,
  isCategoryAccountType,
  isLikelyOfxContent,
  isStandardRootAccountId,
  parseBankCsvStatement,
  parseOfxStatement,
  smallestFractionForCommodity,
  type Account,
  type CsvDelimiter,
  type CsvImportProfile,
  type LedgerState,
  type ParsedStatementResult,
  type StatementFormat,
  type StatementImportRowOverride,
} from '@twinentry/core';
import '@twinentry/ui';
import { buildAccountPickerOptions, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../state/command-event.js';
import {
  clearSavedCsvImportProfile,
  loadSavedCsvImportProfile,
  saveCsvImportProfile,
} from '../state/csv-import-profiles.js';
import './te-statement-import-csv-mapper.js';
import { teStatementImportDialogCss } from './te-statement-import-dialog.css.js';
import './te-statement-import-preview-table.js';
import type { RowOverrideChangeDetail } from './te-statement-import-preview-table.js';

function matchesStatementAccountNumber(acct: Account, rawStmtAccountNumber: string): boolean {
  if (!acct.number || !rawStmtAccountNumber.trim()) return false;
  const acctDigits = acct.number.replace(/\D/g, '');
  const stmtDigits = rawStmtAccountNumber.replace(/\D/g, '');
  if (acctDigits.length >= 4 && stmtDigits.length >= 4) {
    return (
      acctDigits === stmtDigits ||
      acctDigits.endsWith(stmtDigits) ||
      stmtDigits.endsWith(acctDigits)
    );
  }
  return acct.number.trim().toLowerCase() === rawStmtAccountNumber.trim().toLowerCase();
}

@customElement('te-statement-import-dialog')
export class TeStatementImportDialog extends LitElement {
  static styles = [teTokensCss, teSurfaceCss, teStatementImportDialogCss];

  @property({ type: Boolean })
  public open = false;

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public initialAccountId = '';

  @state()
  private targetAccountId = '';

  @state()
  private loadedFilename = '';

  @state()
  private rawText = '';

  @state()
  private format: StatementFormat | null = null;

  @state()
  private csvHeaders: readonly string[] = [];

  @state()
  private csvProfile: CsvImportProfile | null = null;

  @state()
  private hasSavedProfile = false;

  @state()
  private matchDayWindow = 4;

  @state()
  private rowOverrides = new Map<number, StatementImportRowOverride>();

  @state()
  private pasteDraft = '';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open && this.ledgerState) {
      this.targetAccountId = this.resolveValidTargetAccountId(this.initialAccountId);
      if (!this.rawText) {
        this.rowOverrides = new Map();
      }
    }
  }

  private resolveValidTargetAccountId(preferredId: string): string {
    const preferred = this.ledgerState?.accounts[preferredId];
    if (
      preferred &&
      !isStandardRootAccountId(preferred.id) &&
      !preferred.closed &&
      !isCategoryAccountType(preferred.type) &&
      preferred.type !== 'investment' &&
      preferred.type !== 'stock'
    ) {
      return preferred.id;
    }
    const first = Object.values(this.ledgerState?.accounts ?? {}).find(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        !a.closed &&
        !isCategoryAccountType(a.type) &&
        a.type !== 'investment' &&
        a.type !== 'stock',
    );
    return first?.id ?? '';
  }

  public loadStatementText(filename: string, text: string, targetAccountId?: string): void {
    if (targetAccountId) {
      this.targetAccountId = this.resolveValidTargetAccountId(targetAccountId);
    } else if (!this.targetAccountId && this.ledgerState) {
      this.targetAccountId = this.resolveValidTargetAccountId(this.initialAccountId);
    }

    this.loadedFilename = filename;
    this.rawText = text;
    this.rowOverrides = new Map();

    if (isLikelyOfxContent(filename, text)) {
      this.format = 'ofx';
      this.csvProfile = null;
      this.csvHeaders = [];
      this.hasSavedProfile = false;
      const parsed = parseOfxStatement(text);
      if (!targetAccountId && parsed.accountNumber && this.ledgerState) {
        const matchedAcct = Object.values(this.ledgerState.accounts).find(
          (a) =>
            !a.closed &&
            !isCategoryAccountType(a.type) &&
            a.type !== 'investment' &&
            a.type !== 'stock' &&
            matchesStatementAccountNumber(a, parsed.accountNumber!),
        );
        if (matchedAcct) {
          this.targetAccountId = matchedAcct.id;
        }
      }
      return;
    }

    this.format = 'csv';
    this.applyCsvInferenceOrSavedProfile(text, this.targetAccountId);
  }

  private applyCsvInferenceOrSavedProfile(
    text: string,
    accountId: string,
    forcedDelimiter?: CsvDelimiter,
  ): void {
    const saved = !forcedDelimiter ? loadSavedCsvImportProfile(accountId) : null;
    if (saved) {
      const preview = inferCsvImportProfile(text, saved.delimiter);
      const maxCol = preview.headers.length - 1;
      const fitsColumns =
        maxCol >= 0 &&
        saved.dateColumn <= maxCol &&
        (saved.amountMode === 'signed'
          ? saved.signedAmountColumn <= maxCol
          : saved.inflowColumn <= maxCol && saved.outflowColumn <= maxCol);
      if (fitsColumns) {
        this.csvHeaders = preview.headers;
        this.csvProfile = saved;
        this.hasSavedProfile = true;
        return;
      }
    }
    const inferred = inferCsvImportProfile(text, forcedDelimiter);
    this.csvHeaders = inferred.headers;
    this.csvProfile = inferred.profile;
    this.hasSavedProfile = false;
  }

  private close(): void {
    this.rawText = '';
    this.loadedFilename = '';
    this.format = null;
    this.pasteDraft = '';
    this.rowOverrides = new Map();
    this.dispatchEvent(
      new CustomEvent('close-statement-import', { bubbles: true, composed: true }),
    );
  }

  private setRowOverride(rowIndex: number, patch: StatementImportRowOverride): void {
    const next = new Map(this.rowOverrides);
    const prev = next.get(rowIndex) ?? {};
    next.set(rowIndex, { ...prev, ...patch });
    this.rowOverrides = next;
  }

  private parseCurrentStatement(): ParsedStatementResult | null {
    if (!this.rawText.trim() || !this.format) return null;
    if (this.format === 'ofx') {
      return parseOfxStatement(this.rawText);
    }
    return this.csvProfile ? parseBankCsvStatement(this.rawText, this.csvProfile) : null;
  }

  protected render() {
    if (!this.open || !this.ledgerState) {
      return html`<te-modal
        .open=${false}
        modalTitle="Import Bank Statement (OFX / QFX / CSV)"
        maxWidth="920px"
        dialogTestId="statement-import-modal"
        docRegion="statement-import-modal"
      ></te-modal>`;
    }

    const eligibleAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type !== 'investment' && a.type !== 'stock',
    );
    const targetAcct = this.ledgerState.accounts[this.targetAccountId];
    const targetCcy = targetAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, targetCcy);
    const sf = smallestFractionForCommodity(this.ledgerState, targetCcy);

    const parsed = this.parseCurrentStatement();
    const plan =
      parsed && this.targetAccountId
        ? evaluateStatementImport(this.ledgerState, {
            targetAccountId: this.targetAccountId,
            candidates: parsed.candidates,
            matchDayWindow: this.matchDayWindow,
            overrides: this.rowOverrides,
          })
        : null;
    const built = plan ? buildStatementImportBatchCommand(this.ledgerState, plan) : null;
    const activeCount = built
      ? built.newTransactionCount + built.matchedExistingCount + built.linkedTransferCount
      : 0;

    const counterpartOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'categories-and-transfers',
      accounts: eligibleAccounts,
      excludeAccountId: this.targetAccountId,
      primaryCurrencyId: targetCcy,
    });

    return html`
      <te-modal
        .open=${true}
        modalTitle="Import Bank Statement (OFX / QFX / CSV)"
        maxWidth="920px"
        closedBy="any"
        dialogTestId="statement-import-modal"
        docRegion="statement-import-modal"
        @close-modal=${() => this.close()}
      >
        <div class="top-grid">
          <div class="field">
            <span class="field-label">Target Account</span>
            <te-account-picker
              ariaLabel="Target bank or card account"
              inputTestId="import-target-account-picker"
              .options=${buildAccountPickerOptions(this.ledgerState, {
                mode: 'payment-accounts',
                accounts: eligibleAccounts,
                selectedAccountId: this.targetAccountId,
              })}
              .value=${this.targetAccountId}
              @account-pick=${(e: CustomEvent<{ value: string }>) => {
                if (!e.detail.value) return;
                this.targetAccountId = e.detail.value;
                this.rowOverrides = new Map();
                if (this.format === 'csv' && this.rawText) {
                  this.applyCsvInferenceOrSavedProfile(this.rawText, e.detail.value);
                }
              }}
            ></te-account-picker>
          </div>

          <div class="field">
            <label for="statement-file-input">Statement File (.ofx, .qfx, .csv)</label>
            <input
              id="statement-file-input"
              type="file"
              accept=".ofx,.qfx,.csv,.tsv,.txt"
              data-testid="statement-file-input"
              @change=${async (e: Event) => {
                const input = e.currentTarget as HTMLInputElement;
                const file = input.files?.[0];
                if (!file) return;
                const name = file.name;
                const text = await file.text();
                input.value = '';
                this.loadStatementText(name, text);
              }}
            />
          </div>

          <div class="field" style="max-width:130px">
            <label for="import-match-window-input">Match Window (± days)</label>
            <input
              type="number"
              id="import-match-window-input"
              class="te-input"
              data-testid="import-match-window-input"
              min="0"
              max="30"
              .value=${String(this.matchDayWindow)}
              @change=${(e: Event) => {
                const n = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                this.matchDayWindow = Number.isFinite(n) && n >= 0 ? n : 4;
              }}
            />
          </div>
        </div>

        <details class="paste-box" data-testid="paste-statement-details">
          <summary data-testid="paste-statement-summary">
            Or paste OFX / QFX / CSV statement text
          </summary>
          <div class="paste-controls">
            <label for="statement-raw-textarea" class="sr-only">Raw statement content</label>
            <textarea
              id="statement-raw-textarea"
              class="te-input"
              data-testid="statement-raw-textarea"
              placeholder="Paste OFX/QFX or CSV rows here…"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              .value=${this.pasteDraft}
              @input=${(e: Event) => {
                this.pasteDraft = (e.currentTarget as HTMLTextAreaElement).value;
              }}
            ></textarea>
            <div style="display:flex;justify-content:flex-end">
              <button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="parse-pasted-statement-btn"
                ?disabled=${!this.pasteDraft.trim()}
                @click=${(e: Event) => {
                  const isOfx = isLikelyOfxContent('pasted.txt', this.pasteDraft);
                  this.loadStatementText(
                    isOfx ? 'pasted.ofx' : 'pasted.csv',
                    this.pasteDraft,
                    this.targetAccountId,
                  );
                  const details = (e.currentTarget as HTMLElement).closest('details');
                  if (details) details.open = false;
                }}
              >
                Preview Pasted Statement
              </button>
            </div>
          </div>
        </details>

        ${
          this.format === 'csv' && this.csvProfile
            ? html`
                <te-statement-import-csv-mapper
                  .headers=${this.csvHeaders}
                  .profile=${this.csvProfile}
                  .hasSavedProfile=${this.hasSavedProfile}
                  @csv-profile-change=${(e: CustomEvent<{ profile: CsvImportProfile }>) => {
                    this.csvProfile = e.detail.profile;
                    this.rowOverrides = new Map();
                  }}
                  @csv-delimiter-change=${(e: CustomEvent<{ delimiter: CsvDelimiter }>) => {
                    this.applyCsvInferenceOrSavedProfile(
                      this.rawText,
                      this.targetAccountId,
                      e.detail.delimiter,
                    );
                    this.rowOverrides = new Map();
                  }}
                  @reset-csv-profile=${() => {
                    clearSavedCsvImportProfile(this.targetAccountId);
                    this.applyCsvInferenceOrSavedProfile(this.rawText, this.targetAccountId);
                    this.rowOverrides = new Map();
                  }}
                ></te-statement-import-csv-mapper>
              `
            : nothing
        }
        ${
          !plan
            ? html`
                <div class="empty-box" data-testid="statement-import-empty">
                  Choose an <strong>.ofx</strong>, <strong>.qfx</strong>, or
                  <strong>.csv</strong> bank statement file above to preview deduplication,
                  uncleared check matching (<code>· → C</code>), Payee <code>&lt;MATCH&gt;</code>
                  categorization, and cross-account transfer detection before importing.
                </div>
              `
            : html`
                <div class="summary-strip" role="status" data-testid="statement-import-summary">
                  <div class="summary-badges">
                    <span class="te-badge" data-testid="import-format-badge">
                      ${this.loadedFilename} (${this.format?.toUpperCase()})
                    </span>
                    <span class="te-badge te-badge-ok" data-testid="import-new-count">
                      ${plan.newCount} new
                    </span>
                    <span class="te-badge te-badge-ok" data-testid="import-matched-count">
                      ${plan.matchedExistingCount} matched (· → C)
                    </span>
                    ${
                      plan.linkedTransferCount > 0
                        ? html`<span
                            class="te-badge te-badge-ok"
                            data-testid="import-transfer-count"
                          >
                            ${plan.linkedTransferCount} linked
                            transfer${plan.linkedTransferCount === 1 ? '' : 's'}
                          </span>`
                        : nothing
                    }
                    ${
                      plan.duplicateCount > 0
                        ? html`<span class="te-badge" data-testid="import-duplicate-count">
                            ${plan.duplicateCount} duplicate${plan.duplicateCount === 1 ? '' : 's'}
                            skipped
                          </span>`
                        : nothing
                    }
                  </div>
                  ${
                    parsed?.ledgerBalance !== undefined
                      ? html`<span>
                          Statement balance:
                          <strong>${formatMoney(parsed.ledgerBalance, ccySpec, sf)}</strong>
                          ${parsed.balanceAsOfDate ? `(${parsed.balanceAsOfDate})` : ''}
                        </span>`
                      : nothing
                  }
                </div>

                ${
                  parsed && parsed.warnings.length > 0
                    ? html`<div class="warn-box">${parsed.warnings.slice(0, 3).join(' ')}</div>`
                    : nothing
                }
                ${
                  built && built.missingFxRowIndices.length > 0
                    ? html`<div class="alert-box" role="alert" data-testid="import-fx-error">
                        Missing exchange rate on ${built.missingFxRowIndices.length} cross-currency
                        row(s). Choose a ${targetCcy} category or add a quote in Prices / FX first.
                      </div>`
                    : built && built.unmappedRowIndices.length > 0
                      ? html`<div
                          class="alert-box"
                          role="alert"
                          data-testid="import-unmapped-error"
                        >
                          Assign a valid Category or Transfer Account to all "Import New" rows
                          before importing.
                        </div>`
                      : nothing
                }

                <te-statement-import-preview-table
                  .ledgerState=${this.ledgerState}
                  .targetCurrencyId=${targetCcy}
                  .rows=${plan.rows}
                  .counterpartOptions=${counterpartOptions}
                  @row-override-change=${(e: CustomEvent<RowOverrideChangeDetail>) =>
                    this.setRowOverride(e.detail.rowIndex, e.detail.patch)}
                ></te-statement-import-preview-table>

                <div class="footer-bar">
                  <button type="button" class="te-btn" @click=${() => this.close()}>Cancel</button>
                  <button
                    type="button"
                    class="te-btn te-btn-primary"
                    data-testid="confirm-statement-import-btn"
                    ?disabled=${!built?.command}
                    @click=${() => {
                      if (!built?.command) return;
                      if (this.format === 'csv' && this.csvProfile && this.targetAccountId) {
                        saveCsvImportProfile(this.targetAccountId, this.csvProfile);
                      }
                      const out = emitLedgerCommand(this, built.command);
                      if (out.ok) {
                        this.dispatchEvent(
                          new CustomEvent<{ count: number; accountId: string }>(
                            'statement-imported',
                            {
                              detail: { count: activeCount, accountId: this.targetAccountId },
                              bubbles: true,
                              composed: true,
                            },
                          ),
                        );
                        this.close();
                      }
                    }}
                  >
                    Import ${activeCount} Transaction${activeCount === 1 ? '' : 's'}
                  </button>
                </div>
              `
        }
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-statement-import-dialog': TeStatementImportDialog;
  }
}
