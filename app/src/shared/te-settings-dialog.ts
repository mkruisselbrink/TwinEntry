// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified Preferences & Integrations modal (`<te-settings-dialog>`) with
 * `General`, `Quotes`, and `Cloud / Google Drive` tabs backed by `app-settings.ts`.
 */

import {
  DEFAULT_REGISTER_SORT,
  HOLIDAY_CALENDAR_REGIONS,
  isDefaultRegisterSort,
  type HolidayCalendarRegion,
  type RegisterSortCriterion,
  type RegisterSortKey,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, teTokensCss } from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import {
  MAX_SCHEDULE_PREVIEW_DAYS,
  MIN_SCHEDULE_PREVIEW_DAYS,
  REGISTER_SORT_KEY_OPTIONS,
  appendDefaultSortCriterion,
  clampSchedulePreviewDays,
  loadAppSettings,
  saveAppSettings,
  validateCustomQuoteEndpoint,
  type AppSettings,
} from '../state/app-settings.js';
import { teModalFormCss } from './styles/modal-form.css.js';
import { teSettingsDialogCss } from './te-settings-dialog.css.js';

export type SettingsTabId = 'general' | 'quotes' | 'cloud';

export interface SettingsSavedDetail {
  readonly settings: AppSettings;
  readonly fetchQuotesNow: boolean;
}

const SETTINGS_TABS: ReadonlyArray<{ readonly id: SettingsTabId; readonly label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'quotes', label: 'Quotes' },
  { id: 'cloud', label: 'Cloud / Google Drive' },
];
const SETTINGS_TAB_IDS = SETTINGS_TABS.map((t) => t.id);

/**
 * Unified Settings modal (`<te-settings-dialog>`) managing register defaults, schedule
 * preview & holiday calendar region, Finnhub/custom quote endpoints, and Google Drive Client ID.
 *
 * @fires settings-saved - Emitted with `{ settings, fetchQuotesNow }` on save.
 * @fires finnhub-key-saved - Emitted with `{ apiKey, fetchNow }` when Quotes credentials are saved or cleared.
 */
@customElement('te-settings-dialog')
export class TeSettingsDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss, teSettingsDialogCss];

  @property({ type: String })
  public dialogTestId = 'settings-modal';

  @property({ type: String })
  public modalTitle = 'Settings & Preferences';

  @state() private activeTab: SettingsTabId = 'general';
  @state() private showFetchQuotesAction = false;

  @state() private defaultRegisterSort: readonly RegisterSortCriterion[] = DEFAULT_REGISTER_SORT;
  @state() private defaultHideReconciled = true;
  @state() private schedulePreviewDays = 30;
  @state() private holidayRegion: HolidayCalendarRegion = 'none';
  @state() private finnhubApiKey = '';
  @state() private hadSavedKey = false;
  @state() private revealKey = false;
  @state() private customQuoteEndpoint = '';
  @state() private googleDriveClientId = '';

  /** Opens the unified Settings modal, optionally focusing `'general'`, `'quotes'`, or `'cloud'`. */
  public openModal(
    initialTab: SettingsTabId = 'general',
    options?: { readonly showFetchQuotesAction?: boolean },
  ): void {
    const current = loadAppSettings();
    this.activeTab = initialTab;
    this.showFetchQuotesAction = Boolean(options?.showFetchQuotesAction);
    this.defaultRegisterSort = [...current.defaultRegisterSort];
    this.defaultHideReconciled = current.defaultHideReconciled;
    this.schedulePreviewDays = current.schedulePreviewDays;
    this.holidayRegion = current.holidayRegion;
    this.finnhubApiKey = current.finnhubApiKey;
    this.hadSavedKey = Boolean(current.finnhubApiKey);
    this.revealKey = false;
    this.customQuoteEndpoint = current.customQuoteEndpoint;
    this.googleDriveClientId = current.googleDriveClientId;
    this.formError = '';

    const focusSelector =
      initialTab === 'quotes'
        ? '[data-testid="finnhub-api-key-input"]'
        : initialTab === 'cloud'
          ? '[data-testid="settings-gdrive-client-id-input"]'
          : '[data-testid="settings-schedule-preview-days-input"]';
    this.openWithFocus(focusSelector);
  }

  public override closeModal(): void {
    super.closeModal();
    this.revealKey = false;
    this.formError = '';
  }

  private emitEvent(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private saveAndEmit(fetchQuotesNow: boolean): void {
    this.formError = '';
    const endpointRes = validateCustomQuoteEndpoint(this.customQuoteEndpoint);
    if (!endpointRes.ok) {
      this.activeTab = 'quotes';
      this.formError = endpointRes.error;
      return;
    }

    const saved = saveAppSettings({
      defaultRegisterSort: this.defaultRegisterSort,
      defaultHideReconciled: this.defaultHideReconciled,
      schedulePreviewDays: clampSchedulePreviewDays(this.schedulePreviewDays),
      holidayRegion: this.holidayRegion,
      customQuoteEndpoint: endpointRes.value,
      googleDriveClientId: this.googleDriveClientId.trim(),
      finnhubApiKey: this.finnhubApiKey.trim(),
    });
    const fetchNow = Boolean(fetchQuotesNow && (saved.finnhubApiKey || saved.customQuoteEndpoint));
    this.closeModal();
    this.emitEvent('settings-saved', {
      settings: saved,
      fetchQuotesNow: fetchNow,
    } satisfies SettingsSavedDetail);
    this.emitEvent('finnhub-key-saved', { apiKey: saved.finnhubApiKey, fetchNow });
  }

  private renderSortCriterionRow(crit: RegisterSortCriterion, idx: number) {
    return html`
      <div class="criterion-row" data-testid="settings-sort-row-${idx}">
        <span class="criterion-idx">${idx === 0 ? 'By' : 'Then'}</span>
        <select
          class="te-select"
          aria-label="Default sort field ${idx + 1}"
          data-testid="settings-sort-key-${idx}"
          .value=${crit.key}
          @change=${(e: Event) => {
            const key = (e.currentTarget as HTMLSelectElement).value as RegisterSortKey;
            this.defaultRegisterSort = this.defaultRegisterSort.map((c, i) =>
              i === idx ? { ...c, key } : c,
            );
          }}
        >
          ${REGISTER_SORT_KEY_OPTIONS.map(
            (opt) =>
              html`<option value=${opt.key} ?selected=${opt.key === crit.key}>
                ${opt.label}
              </option>`,
          )}
        </select>
        <select
          class="te-select"
          aria-label="Default sort direction ${idx + 1}"
          data-testid="settings-sort-dir-${idx}"
          .value=${crit.direction}
          @change=${(e: Event) => {
            const direction = (e.currentTarget as HTMLSelectElement).value as 'asc' | 'desc';
            this.defaultRegisterSort = this.defaultRegisterSort.map((c, i) =>
              i === idx ? { ...c, direction } : c,
            );
          }}
        >
          <option value="asc" ?selected=${crit.direction === 'asc'}>Ascending</option>
          <option value="desc" ?selected=${crit.direction === 'desc'}>Descending</option>
        </select>
        <button
          type="button"
          class="te-btn te-btn-sm"
          aria-label="Remove default sort criterion ${idx + 1}"
          data-testid="settings-sort-remove-${idx}"
          ?disabled=${this.defaultRegisterSort.length <= 1}
          @click=${() => {
            if (this.defaultRegisterSort.length > 1) {
              this.defaultRegisterSort = this.defaultRegisterSort.filter((_, i) => i !== idx);
            }
          }}
        >
          ×
        </button>
      </div>
    `;
  }

  private renderTabPanel(tab: SettingsTabId, content: unknown) {
    return html`<div
      id="settings-panel-${tab}"
      role="tabpanel"
      aria-labelledby="settings-tab-${tab}"
      class="tab-panel"
      ?hidden=${this.activeTab !== tab}
      data-testid="settings-panel-${tab}"
    >
      ${content}
    </div>`;
  }

  private renderGeneralPanel() {
    const isDefaultSort = isDefaultRegisterSort(this.defaultRegisterSort);
    return this.renderTabPanel(
      'general',
      html`
        <div class="section-box">
          <div class="section-head">
            <span class="section-title">Default Register Sort</span>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="settings-sort-reset-btn"
              ?disabled=${isDefaultSort}
              @click=${() => {
                this.defaultRegisterSort = [...DEFAULT_REGISTER_SORT];
              }}
            >
              Reset
            </button>
          </div>
          <div class="criteria-list">
            ${this.defaultRegisterSort.map((crit, idx) => this.renderSortCriterionRow(crit, idx))}
          </div>
          <div class="sort-actions">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="settings-sort-add-btn"
              ?disabled=${this.defaultRegisterSort.length >= REGISTER_SORT_KEY_OPTIONS.length}
              @click=${() => {
                this.defaultRegisterSort = appendDefaultSortCriterion(this.defaultRegisterSort);
              }}
            >
              + Add Sort Key
            </button>
            <span class="field-hint">Used when an account has no custom per-account sort.</span>
          </div>
        </div>
        <div class="checks-row">
          <label>
            <input
              type="checkbox"
              data-testid="settings-default-hide-reconciled"
              .checked=${this.defaultHideReconciled}
              @change=${(e: Event) => {
                this.defaultHideReconciled = (e.currentTarget as HTMLInputElement).checked;
              }}
            />
            <span>Hide reconciled transactions by default during reconciliation</span>
          </label>
        </div>
        <div class="grid-2">
          <label class="field">
            <span class="field-head">
              <span class="field-label">Schedule Preview Horizon (Days)</span>
              <span class="field-hint"
                >${MIN_SCHEDULE_PREVIEW_DAYS}–${MAX_SCHEDULE_PREVIEW_DAYS}</span
              >
            </span>
            <input
              type="number"
              class="te-input te-num"
              min=${MIN_SCHEDULE_PREVIEW_DAYS}
              max=${MAX_SCHEDULE_PREVIEW_DAYS}
              data-testid="settings-schedule-preview-days-input"
              .value=${String(this.schedulePreviewDays)}
              @input=${(e: Event) => {
                const raw = Number((e.currentTarget as HTMLInputElement).value);
                if (Number.isFinite(raw)) this.schedulePreviewDays = raw;
              }}
            />
          </label>
          <label class="field">
            <span class="field-head"
              ><span class="field-label">Holiday Weekend-Shift Region</span></span
            >
            <select
              class="te-select"
              data-testid="settings-holiday-region-select"
              .value=${this.holidayRegion}
              @change=${(e: Event) => {
                this.holidayRegion = (e.currentTarget as HTMLSelectElement)
                  .value as HolidayCalendarRegion;
              }}
            >
              ${HOLIDAY_CALENDAR_REGIONS.map((r) => html`<option value=${r.id} ?selected=${r.id === this.holidayRegion}>${r.label}</option>`)}
            </select>
          </label>
        </div>
      `,
    );
  }

  private renderQuotesPanel() {
    return this.renderTabPanel(
      'quotes',
      html`
        <p class="privacy-note">
          Enter a personal API key from
          <a href="https://finnhub.io" target="_blank" rel="noopener noreferrer">finnhub.io</a> or
          configure an <code>https://</code> custom quote endpoint. Values stay strictly in this
          browser's <code>localStorage</code> and are never written into <code>.kmy</code> files.
        </p>
        <div class="field">
          <div class="field-head">
            <label class="field-label" for="settings-finnhub-key">Finnhub API Key</label>
            <button
              type="button"
              class="te-btn te-btn-sm"
              aria-pressed=${this.revealKey ? 'true' : 'false'}
              @click=${() => {
                this.revealKey = !this.revealKey;
              }}
            >
              ${this.revealKey ? 'Hide Key' : 'Show Key'}
            </button>
          </div>
          <div class="key-input-row">
            <input
              id="settings-finnhub-key"
              type=${this.revealKey ? 'text' : 'password'}
              class="te-input"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              placeholder="Paste Finnhub API key…"
              data-testid="finnhub-api-key-input"
              .value=${this.finnhubApiKey}
              @input=${(e: Event) => {
                this.finnhubApiKey = (e.currentTarget as HTMLInputElement).value;
                this.formError = '';
              }}
            />
          </div>
        </div>
        <label class="field">
          <span class="field-head">
            <span class="field-label">Custom Quote Endpoint (Optional, https:// only)</span>
            <span class="field-hint">Supports {symbol} or ?symbol=</span>
          </span>
          <input
            type="url"
            class="te-input"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://quotes.example.com/v1/quote?symbol={symbol}"
            data-testid="settings-custom-quote-endpoint-input"
            .value=${this.customQuoteEndpoint}
            @input=${(e: Event) => {
              this.customQuoteEndpoint = (e.currentTarget as HTMLInputElement).value;
              this.formError = '';
            }}
          />
        </label>
      `,
    );
  }

  private renderCloudPanel() {
    return this.renderTabPanel(
      'cloud',
      html`
        <p class="privacy-note">
          Configure your own Google Cloud OAuth 2.0 Web Client ID for direct
          <code>drive.file</code> synchronization when not using a hosted build default. Stored
          locally in this browser only.
        </p>
        <label class="field">
          <span class="field-head"
            ><span class="field-label">Google Drive OAuth Client ID</span></span
          >
          <input
            type="text"
            class="te-input"
            autocomplete="off"
            spellcheck="false"
            placeholder="1234567890-abcdef.apps.googleusercontent.com"
            data-testid="settings-gdrive-client-id-input"
            .value=${this.googleDriveClientId}
            @input=${(e: Event) => {
              this.googleDriveClientId = (e.currentTarget as HTMLInputElement).value;
              this.formError = '';
            }}
          />
        </label>
      `,
    );
  }

  protected override render() {
    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${this.modalTitle}
        maxWidth="580px"
        .dialogTestId=${this.dialogTestId}
        @close-modal=${() => this.closeModal()}
      >
        ${
          !this.open
            ? nothing
            : html`<form
                class="dlg-form"
                @submit=${(e: Event) => {
                  e.preventDefault();
                  this.saveAndEmit(this.showFetchQuotesAction);
                }}
              >
                <div
                  class="tabs-bar"
                  role="tablist"
                  aria-label="Settings sections"
                  @keydown=${(e: KeyboardEvent) =>
                    handleTablistKeydown(e, {
                      tabs: SETTINGS_TAB_IDS,
                      activeTab: this.activeTab,
                      onSelect: (tab) => {
                        this.activeTab = tab;
                        this.formError = '';
                      },
                      focusTab: (_tab, index) =>
                        this.renderRoot
                          .querySelectorAll<HTMLButtonElement>('.tabs-bar button[role="tab"]')
                          [index]?.focus(),
                    })}
                >
                  ${SETTINGS_TABS.map(
                    (tab) => html`
                      <button
                        type="button"
                        role="tab"
                        id="settings-tab-${tab.id}"
                        class="tab-btn"
                        aria-selected=${this.activeTab === tab.id ? 'true' : 'false'}
                        tabindex=${this.activeTab === tab.id ? '0' : '-1'}
                        data-testid="settings-tab-${tab.id}"
                        @click=${() => {
                          this.activeTab = tab.id;
                          this.formError = '';
                        }}
                      >
                        ${tab.label}
                      </button>
                    `,
                  )}
                </div>

                ${this.renderGeneralPanel()} ${this.renderQuotesPanel()} ${this.renderCloudPanel()}
                ${
                  this.formError
                    ? html`<div class="error-msg" role="alert" data-testid="settings-error">
                        ${this.formError}
                      </div>`
                    : nothing
                }

                <div class="modal-footer">
                  <div class="footer-group">
                    ${
                      this.activeTab === 'quotes' && this.hadSavedKey
                        ? html`<button
                            type="button"
                            class="te-btn te-btn-danger"
                            data-testid="finnhub-clear-btn"
                            @click=${() => {
                              this.finnhubApiKey = '';
                              this.saveAndEmit(false);
                            }}
                          >
                            Remove Saved Key
                          </button>`
                        : html`<span></span>`
                    }
                  </div>
                  <div class="footer-group">
                    <button
                      type="button"
                      class="te-btn"
                      data-testid=${this.showFetchQuotesAction ? 'finnhub-cancel-btn' : 'settings-cancel-btn'}
                      @click=${() => this.closeModal()}
                    >
                      Cancel
                    </button>
                    ${
                      this.showFetchQuotesAction
                        ? html`<button
                              type="button"
                              class="te-btn"
                              data-testid="settings-save-btn"
                              @click=${() => this.saveAndEmit(false)}
                            >
                              Save Only
                            </button>
                            <button
                              type="submit"
                              class="te-btn te-btn-primary"
                              data-testid="finnhub-save-btn"
                              ?disabled=${!this.finnhubApiKey.trim() && !this.customQuoteEndpoint.trim()}
                            >
                              Save &amp; Fetch Quotes
                            </button>`
                        : html`<button
                            type="submit"
                            class="te-btn te-btn-primary"
                            data-testid="settings-save-btn"
                          >
                            Save Settings
                          </button>`
                    }
                  </div>
                </div>
              </form>`
        }
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-settings-dialog': TeSettingsDialog;
  }
}
