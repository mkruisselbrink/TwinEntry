// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Global on-demand dialog and toast host (`<te-global-dialogs>`) coordinating lazy
 * chunk loading, open/closed state, and shadow-DOM delegation for:
 * - `<te-quick-switcher>`, `<te-find-transactions-dialog>`, `<te-consistency-check-dialog>`,
 *   `<te-statement-import-dialog>`, `<sbus-session-conflict-dialog>`, `<sbus-confirm-dialog>`,
 *   `<te-enter-schedule-dialog>`, and `<te-toast>`.
 */

import type {
  Account,
  ConsistencyNavigationTarget,
  IsoDate,
  LedgerState,
  TransactionFilterSpec,
} from '@twinentry/core';
import type { ConflictPromptState } from '@twinentry/state';
import '@twinentry/ui/define/te-toast';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { SessionConflictResolveDetail } from 'stagebus/ui/session-conflict-dialog';
import type {
  EnterScheduleDialogTarget,
  TeEnterScheduleDialog,
} from '../features/schedules/te-enter-schedule-dialog.js';
import type {
  SettingsModalOptions,
  SettingsTabId,
  TeSettingsDialog,
} from '../shared/te-settings-dialog.js';
import { LazyViewController } from '../routing/lazy-view-controller.js';
import type { AppDialogId } from '../routing/routes.js';
import type { ConfirmActionRequest } from '../state/command-event.js';

/**
 * Global dialog host (`<te-global-dialogs>`) owning lazy dialog loading, open flags,
 * `aria-busy="true"` loading sentinels, and `<te-toast>` presentation.
 *
 * @fires dialog-load-error - Emitted with `{ message }` when a lazy dialog chunk fails to load.
 * @fires quick-select-account - Emitted with `{ account }` when an account is chosen in the quick switcher.
 * @fires jump-to-transaction - Emitted with `{ accountId, transactionId, splitId? }` from Find Transactions.
 * @fires save-filter-as-report - Emitted with `{ filter }` when Find Transactions saves a filter as a report.
 * @fires open-consistency-target - Emitted with `{ target }` to navigate to a consistency audit issue.
 * @fires consistency-repaired - Emitted with `{ count }` after repairing book consistency issues.
 * @fires statement-imported - Emitted with `{ count, accountId }` after importing bank statement transactions.
 * @fires open-start-picker - Emitted when the quick switcher requests returning to the Start / Recent Ledgers picker.
 * @fires session-conflict-resolve - Emitted with `{ action }` from `<sbus-session-conflict-dialog>`.
 * @fires merge-conflict - Emitted when the user chooses to merge local edits onto an updated disk file.
 * @fires dismiss-toast - Emitted when the active toast notification is dismissed.
 */
@customElement('te-global-dialogs')
export class TeGlobalDialogs extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: contents;
      }

      @media print {
        te-toast {
          display: none !important;
        }
      }
    `,
  ];

  private readonly lazyDialogs = new LazyViewController(this, undefined, {
    onDialogLoadError: (id, err) => this.handleDialogLoadError(id, err),
  });

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: Boolean })
  public hasActiveBook = false;

  @property({ type: String })
  public activeAccountId = '';

  @property({ type: String })
  public toastMessage = '';

  @property({ type: String })
  public toastTone: 'info' | 'error' = 'info';

  @property({ type: Number })
  public toastSeq = 0;

  @property({ attribute: false })
  public sessionConflict: ConflictPromptState<LedgerState, Uint8Array> | null = null;

  @state() private quickSwitchOpen = false;
  @state() private findTransactionsOpen = false;
  @state() private consistencyCheckOpen = false;
  @state() private statementImportOpen = false;
  @state() private statementImportAccountId = '';
  @state() private confirmRequest: ConfirmActionRequest | null = null;

  /** Toggles the Quick Switcher modal when a book is active. */
  public toggleQuickSwitcher(): void {
    if (this.hasActiveBook) {
      this.quickSwitchOpen = !this.quickSwitchOpen;
    }
  }

  /** Opens the Quick Switcher modal. */
  public openQuickSwitcher(): void {
    this.quickSwitchOpen = true;
  }

  /** Closes the Quick Switcher modal if open, returning `true` if it handled Escape. */
  public closeQuickSwitcherIfOpen(): boolean {
    if (!this.quickSwitchOpen) return false;
    this.quickSwitchOpen = false;
    return true;
  }

  /** Toggles the Find Transactions dialog when a book is active. */
  public toggleFindTransactions(): void {
    if (this.hasActiveBook) {
      this.findTransactionsOpen = !this.findTransactionsOpen;
    }
  }

  /** Opens the Find Transactions dialog when a book is active. */
  public openFindTransactions(): void {
    if (this.hasActiveBook) {
      this.findTransactionsOpen = true;
    }
  }

  /** Opens the Book Consistency Check dialog when a book is active. */
  public openConsistencyCheck(): void {
    if (this.hasActiveBook) {
      this.consistencyCheckOpen = true;
    }
  }

  /** Opens the Statement Import dialog preselected to `accountId` (or `activeAccountId`). */
  public openStatementImport(accountId?: string): void {
    if (this.hasActiveBook) {
      this.statementImportAccountId = accountId ?? this.activeAccountId;
      this.statementImportOpen = true;
    }
  }

  /** Opens the reusable confirmation prompt for `request`. */
  public openConfirm(request: ConfirmActionRequest): void {
    this.confirmRequest = request;
  }

  /** Lazily loads `<te-settings-dialog>` and opens it on `initialTab`. */
  public async openSettings(
    initialTab: SettingsTabId = 'general',
    options?: SettingsModalOptions,
  ): Promise<void> {
    try {
      await this.lazyDialogs.ensureDialogLoaded('settings');
    } catch (err) {
      if (!this.isConnected) return;
      this.emitDialogLoadError(err);
      return;
    }
    await this.updateComplete;
    if (!this.isConnected) return;
    this.renderRoot
      .querySelector<TeSettingsDialog>('te-settings-dialog')
      ?.openModal(initialTab, options);
  }

  /** Lazily loads `<te-enter-schedule-dialog>` and opens it for the given occurrence. */
  public async openEnterScheduleOccurrence(target: EnterScheduleDialogTarget): Promise<void> {
    try {
      await this.lazyDialogs.ensureDialogLoaded('enter-schedule');
    } catch (err) {
      if (!this.isConnected) return;
      this.emitDialogLoadError(err);
      return;
    }
    await this.updateComplete;
    if (!this.isConnected) return;
    this.renderRoot
      .querySelector<TeEnterScheduleDialog>('te-enter-schedule-dialog')
      ?.openForOccurrence(target);
  }

  protected willUpdate(): void {
    const requestedDialogs: AppDialogId[] = [];
    if (this.quickSwitchOpen) requestedDialogs.push('quick-switcher');
    if (this.findTransactionsOpen) requestedDialogs.push('find-transactions');
    if (this.consistencyCheckOpen) requestedDialogs.push('consistency-check');
    if (this.statementImportOpen) requestedDialogs.push('statement-import');
    if (this.sessionConflict !== null) requestedDialogs.push('conflict');
    if (this.confirmRequest !== null) requestedDialogs.push('confirm');
    this.lazyDialogs.syncPendingDialogs(requestedDialogs);
  }

  private emit<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  private emitDialogLoadError(err: unknown): void {
    this.emit('dialog-load-error', {
      message: `Failed to load dialog (${err instanceof Error ? err.message : String(err)}).`,
    });
  }

  private handleDialogLoadError(id: AppDialogId, err: unknown): void {
    if (id === 'quick-switcher') this.quickSwitchOpen = false;
    else if (id === 'find-transactions') this.findTransactionsOpen = false;
    else if (id === 'consistency-check') this.consistencyCheckOpen = false;
    else if (id === 'statement-import') this.statementImportOpen = false;
    else if (id === 'confirm') this.confirmRequest = null;
    this.emitDialogLoadError(err);
  }

  protected render() {
    const dialogBusy = this.lazyDialogs.hasLoadingDialog;
    return html`
      ${dialogBusy ? html`<div class="dialog-loading" aria-busy="true"></div>` : nothing}
      ${
        this.lazyDialogs.isDialogLoaded('quick-switcher')
          ? html`
              <te-quick-switcher
                .open=${this.quickSwitchOpen}
                .accounts=${this.ledgerState.accounts}
                @close-quick-switch=${() => {
                  this.quickSwitchOpen = false;
                }}
                @open-start-picker=${(e: Event) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  this.emit('open-start-picker');
                }}
                @open-find-transactions=${(e: Event) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  this.openFindTransactions();
                }}
                @open-consistency-check=${(e: Event) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  this.openConsistencyCheck();
                }}
                @open-statement-import=${(e: Event) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  this.openStatementImport();
                }}
                @open-settings=${(e: Event) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  void this.openSettings();
                }}
                @quick-select-account=${(e: CustomEvent<{ account: Account }>) => {
                  e.stopPropagation();
                  this.quickSwitchOpen = false;
                  this.emit('quick-select-account', e.detail);
                }}
              ></te-quick-switcher>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('find-transactions')
          ? html`
              <te-find-transactions-dialog
                .open=${this.findTransactionsOpen}
                .ledgerState=${this.ledgerState}
                .referenceDate=${this.referenceDate}
                @close-find-transactions=${() => {
                  this.findTransactionsOpen = false;
                }}
                @jump-to-transaction=${(
                  e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
                ) => {
                  e.stopPropagation();
                  this.emit('jump-to-transaction', e.detail);
                }}
                @save-filter-as-report=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) => {
                  e.stopPropagation();
                  this.emit('save-filter-as-report', e.detail);
                }}
              ></te-find-transactions-dialog>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('consistency-check')
          ? html`
              <te-consistency-check-dialog
                .open=${this.consistencyCheckOpen}
                .ledgerState=${this.ledgerState}
                .referenceDate=${this.referenceDate}
                @close-consistency-check=${() => {
                  this.consistencyCheckOpen = false;
                }}
                @open-consistency-target=${(
                  e: CustomEvent<{ target: ConsistencyNavigationTarget }>,
                ) => {
                  e.stopPropagation();
                  this.emit('open-consistency-target', e.detail);
                }}
                @consistency-repaired=${(e: CustomEvent<{ count: number }>) => {
                  e.stopPropagation();
                  this.emit('consistency-repaired', e.detail);
                }}
              ></te-consistency-check-dialog>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('statement-import')
          ? html`
              <te-statement-import-dialog
                .open=${this.statementImportOpen}
                .ledgerState=${this.ledgerState}
                .initialAccountId=${this.statementImportAccountId || this.activeAccountId}
                @close-statement-import=${() => {
                  this.statementImportOpen = false;
                }}
                @statement-imported=${(e: CustomEvent<{ count: number; accountId: string }>) => {
                  e.stopPropagation();
                  this.emit('statement-imported', e.detail);
                }}
              ></te-statement-import-dialog>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('conflict')
          ? html`
              <sbus-session-conflict-dialog
                .open=${this.sessionConflict !== null}
                .conflict=${this.sessionConflict}
                entity-label="ledger"
                dialogTestId="conflict-modal"
                @sbus-conflict-resolve=${(e: CustomEvent<SessionConflictResolveDetail>) => {
                  e.stopPropagation();
                  this.emit('session-conflict-resolve', e.detail);
                }}
              >
                ${
                  this.sessionConflict?.reason === 'external_disk_change'
                    ? html`<button
                        slot="extra-actions"
                        type="button"
                        class="te-btn te-btn-primary"
                        data-testid="conflict-merge-btn"
                        @click=${() => this.emit('merge-conflict')}
                      >
                        Merge Local Edits onto Disk File
                      </button>`
                    : nothing
                }
              </sbus-session-conflict-dialog>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('confirm')
          ? html`
              <sbus-confirm-dialog
                .open=${this.confirmRequest !== null}
                .modalTitle=${this.confirmRequest?.title ?? 'Confirm Action'}
                .message=${this.confirmRequest?.message ?? ''}
                .confirmLabel=${this.confirmRequest?.confirmLabel ?? 'Confirm'}
                tone="danger"
                maxWidth="440px"
                dialogTestId="confirm-modal"
                @sbus-cancel=${() => {
                  this.confirmRequest = null;
                }}
                @sbus-confirm=${() => {
                  const fn = this.confirmRequest?.onConfirm;
                  this.confirmRequest = null;
                  fn?.();
                }}
              ></sbus-confirm-dialog>
            `
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('enter-schedule')
          ? html`<te-enter-schedule-dialog
              .ledgerState=${this.ledgerState}
            ></te-enter-schedule-dialog>`
          : nothing
      }
      ${
        this.lazyDialogs.isDialogLoaded('settings')
          ? html`<te-settings-dialog
              @settings-saved=${(e: CustomEvent) => {
                e.stopPropagation();
                this.emit('settings-saved', e.detail);
              }}
            ></te-settings-dialog>`
          : nothing
      }

      <te-toast
        .message=${this.toastMessage}
        .tone=${this.toastTone}
        .seq=${this.toastSeq}
        @dismiss-toast=${(e: Event) => {
          e.stopPropagation();
          this.emit('dismiss-toast');
        }}
      ></te-toast>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-global-dialogs': TeGlobalDialogs;
  }
}
