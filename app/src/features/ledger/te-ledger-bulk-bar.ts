// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Floating bulk register action bar (`<te-ledger-bulk-bar>`) for multi-selected rows in
 * `<te-virtual-ledger>`, backed by `@twinentry/core` bulk command builders and `@twinentry/ui` pickers.
 */

import {
  buildBulkDeleteTransactionsCommand,
  buildBulkSetCategoryCommand,
  buildBulkSetPayeeCommand,
  buildBulkSetReconcileStateCommand,
  buildBulkTagCommand,
  canManualMatchTransactions,
  isSplitMatchedImport,
  isTransactionImportPending,
  parseBulkRowKey,
  summarizeBulkSelection,
  type Account,
  type BulkCommandBuildResult,
  type BulkSelectionTarget,
  type LedgerCommandInput,
  type LedgerState,
} from '@twinentry/core';
import {
  buildAccountPickerOptions,
  buildPayeePickerOptions,
  buildTagPickerOptions,
  teTokensCss,
} from '@twinentry/ui';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-payee-picker';
import '@twinentry/ui/define/te-tag-picker';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teLedgerBulkBarCss } from './te-ledger-bulk-bar.css.js';

type BulkPickerTool = 'none' | 'category' | 'payee' | 'add-tag' | 'remove-tag';

const TOOL_BUTTONS: ReadonlyArray<{
  readonly tool: Exclude<BulkPickerTool, 'none'>;
  readonly label: string;
  readonly testId: string;
}> = [
  { tool: 'category', label: 'Set Category…', testId: 'bulk-set-category-btn' },
  { tool: 'payee', label: 'Set Payee…', testId: 'bulk-set-payee-btn' },
  { tool: 'add-tag', label: 'Add Tag…', testId: 'bulk-add-tag-btn' },
  { tool: 'remove-tag', label: 'Remove Tag…', testId: 'bulk-remove-tag-btn' },
];

const TOOL_LABELS: Record<Exclude<BulkPickerTool, 'none'>, string> = {
  category: 'Set Category:',
  payee: 'Set Payee:',
  'add-tag': 'Add Tag:',
  'remove-tag': 'Remove Tag:',
};

/**
 * Floating bulk edit bar (`<te-ledger-bulk-bar>`) displayed when 1+ register rows are checked.
 *
 * @fires clear-selection - Emitted when the user clicks Clear or after destructive/match actions clear selection.
 * @fires bulk-feedback - Emitted with `{ message, tone }` to surface informational or error feedback toasts.
 */
@customElement('te-ledger-bulk-bar')
export class TeLedgerBulkBar extends LitElement {
  static styles = [teTokensCss, teLedgerBulkBarCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ attribute: false })
  public selectedRowKeys: ReadonlySet<string> = new Set();

  @state() private activeTool: BulkPickerTool = 'none';
  @state() private pendingValue = '';
  @state() private payeeSelectionReady = false;
  @state() private noticeMessage = '';
  @state() private noticeTone: 'info' | 'error' = 'info';

  private resetTool(clearNotice = false): void {
    this.activeTool = 'none';
    this.pendingValue = '';
    this.payeeSelectionReady = false;
    if (clearNotice) this.noticeMessage = '';
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (
      changed.has('account') ||
      (changed.has('selectedRowKeys') && this.selectedRowKeys.size === 0)
    ) {
      this.resetTool(true);
    }
  }

  private get targets(): BulkSelectionTarget[] {
    if (!this.ledgerState || this.selectedRowKeys.size === 0) return [];
    const out: BulkSelectionTarget[] = [];
    for (const key of this.selectedRowKeys) {
      const parsed = parseBulkRowKey(key);
      if (
        parsed &&
        this.ledgerState.transactions[parsed.transactionId]?.splits.some(
          (s) => s.id === parsed.splitId,
        )
      ) {
        out.push(parsed);
      }
    }
    return out;
  }

  private reportFeedback(message: string, tone: 'info' | 'error'): void {
    this.noticeMessage = message;
    this.noticeTone = tone;
    this.dispatchEvent(
      new CustomEvent('bulk-feedback', {
        detail: { message, tone },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private clearSelection(): void {
    this.resetTool(true);
    this.dispatchEvent(new CustomEvent('clear-selection', { bubbles: true, composed: true }));
  }

  private dispatchWithFeedback(
    cmd: LedgerCommandInput,
    successMsg: string,
    clearAfter = false,
  ): boolean {
    const outcome = emitLedgerCommand(this, cmd);
    if (!outcome.ok) {
      this.noticeMessage = outcome.error;
      this.noticeTone = 'error';
      return false;
    }
    if (clearAfter) this.clearSelection();
    else this.resetTool(false);
    this.reportFeedback(successMsg, 'info');
    return true;
  }

  private openTool(tool: Exclude<BulkPickerTool, 'none'>, hasFrozen: boolean): void {
    if (hasFrozen) {
      this.reportFeedback('Frozen (F) splits cannot be modified.', 'error');
      return;
    }
    const next = this.activeTool === tool ? 'none' : tool;
    this.resetTool(true);
    this.activeTool = next;
  }

  private runBulkBuildResult(
    res: BulkCommandBuildResult,
    opts: {
      readonly confirmTitle: string;
      readonly successMessage: string;
      readonly emptyMessage: string;
    },
  ): void {
    if (res.blockedReason) {
      this.reportFeedback(res.blockedReason, 'error');
      return;
    }
    if (!res.command) {
      this.reportFeedback(opts.emptyMessage, 'info');
      return;
    }
    const execute = () => this.dispatchWithFeedback(res.command!, opts.successMessage, false);
    if (res.hasReconciled) {
      requestActionConfirmation(this, {
        title: opts.confirmTitle,
        message:
          'Your selection includes reconciled (R) splits, which will modify reconciled records. Continue?',
        confirmLabel: 'Apply Changes',
        onConfirm: execute,
      });
      return;
    }
    execute();
  }

  private handleApplyTool(targets: readonly BulkSelectionTarget[]): void {
    if (this.activeTool === 'category') {
      const res = buildBulkSetCategoryCommand(this.ledgerState, targets, this.pendingValue);
      const skipParts: string[] = [];
      if (res.skippedMultiSplitCount > 0)
        skipParts.push(`${res.skippedMultiSplitCount} multi-split`);
      if (res.skippedInvestmentCount > 0)
        skipParts.push(`${res.skippedInvestmentCount} investment`);
      const skip = skipParts.length > 0 ? ` (skipped ${skipParts.join(', ')})` : '';
      this.runBulkBuildResult(res, {
        confirmTitle: 'Change Category on Reconciled Splits',
        successMessage: `Updated category on ${res.affectedCount} transaction(s)${skip} (Undo available)`,
        emptyMessage:
          skipParts.length > 0
            ? `Skipped ${skipParts.join(' and ')} transaction(s); Set Category only updates 2-split non-investment transactions.`
            : 'No selected 2-split transactions needed a category change.',
      });
    } else if (this.activeTool === 'payee') {
      const res = buildBulkSetPayeeCommand(
        this.ledgerState,
        targets,
        this.pendingValue || undefined,
      );
      this.runBulkBuildResult(res, {
        confirmTitle: 'Change Payee on Reconciled Splits',
        successMessage: `Updated payee on ${res.affectedCount} split(s) (Undo available)`,
        emptyMessage: 'Selected splits already have that payee.',
      });
    } else if (this.activeTool === 'add-tag' || this.activeTool === 'remove-tag') {
      const mode = this.activeTool === 'add-tag' ? 'add' : 'remove';
      const res = buildBulkTagCommand(this.ledgerState, targets, {
        mode,
        tagId: this.pendingValue,
      });
      this.runBulkBuildResult(res, {
        confirmTitle:
          mode === 'add' ? 'Add Tag to Reconciled Splits' : 'Remove Tag from Reconciled Splits',
        successMessage: `${mode === 'add' ? 'Added tag to' : 'Removed tag from'} ${res.affectedCount} split(s) (Undo available)`,
        emptyMessage:
          mode === 'add'
            ? 'All selected splits already have that tag.'
            : 'None of the selected splits have that tag.',
      });
    }
  }

  private handleSetStatus(
    targets: readonly BulkSelectionTarget[],
    status: 'not-reconciled' | 'cleared',
  ): void {
    const res = buildBulkSetReconcileStateCommand(this.ledgerState, targets, status);
    if (res.blockedReason) {
      this.reportFeedback(res.blockedReason, 'error');
      return;
    }
    if (!res.command) {
      this.reportFeedback('Selected splits already have that status.', 'info');
      return;
    }
    const skip =
      res.skippedLockedCount > 0 ? ` (skipped ${res.skippedLockedCount} reconciled/frozen)` : '';
    this.dispatchWithFeedback(
      res.command,
      `Updated status on ${res.affectedCount} split(s)${skip} (Undo available)`,
    );
  }

  private handleAcceptSelected(distinctTxIds: readonly string[]): void {
    const pendingIds = distinctTxIds.filter((id) => {
      const tx = this.ledgerState.transactions[id];
      return tx && isTransactionImportPending(tx);
    });
    if (pendingIds.length === 0) return;
    this.dispatchWithFeedback(
      { type: 'accept-imported-transactions', transactionIds: pendingIds },
      `Accepted ${pendingIds.length} imported transaction(s) (Undo available)`,
    );
  }

  private handleMatchSelected(distinctTxIds: readonly string[]): void {
    if (distinctTxIds.length !== 2) return;
    this.dispatchWithFeedback(
      {
        type: 'manual-match-transactions',
        accountId: this.account.id,
        transactionIds: [distinctTxIds[0], distinctTxIds[1]],
      },
      'Matched imported transaction (Undo available)',
      true,
    );
  }

  private handleUnmatchSelected(targets: readonly BulkSelectionTarget[]): void {
    const cmds: LedgerCommandInput[] = [];
    const seen = new Set<string>();
    for (const t of targets) {
      const tx = this.ledgerState.transactions[t.transactionId];
      const sp = tx?.splits.find((s) => s.id === t.splitId);
      if (!tx || !sp || !isSplitMatchedImport(tx, sp.accountId, sp.id)) continue;
      const key = `${tx.id}:${sp.accountId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cmds.push({ type: 'unmatch-transaction', transactionId: tx.id, accountId: sp.accountId });
    }
    if (cmds.length === 0) return;
    const cmd: LedgerCommandInput =
      cmds.length === 1
        ? cmds[0]
        : { type: 'batch', label: `Unmatch ${cmds.length} imported transactions`, commands: cmds };
    this.dispatchWithFeedback(
      cmd,
      `Unmatched ${cmds.length} imported transaction(s) (Undo available)`,
      true,
    );
  }

  private handleDeleteSelected(targets: readonly BulkSelectionTarget[]): void {
    const res = buildBulkDeleteTransactionsCommand(this.ledgerState, targets);
    if (res.blockedReason) {
      this.reportFeedback(res.blockedReason, 'error');
      return;
    }
    if (!res.command) return;
    const msg = res.hasReconciled
      ? `Delete ${res.affectedCount} selected transaction(s)? Warning: your selection includes reconciled (R) splits, which will change reconciled balances.`
      : `Delete ${res.affectedCount} selected transaction(s)?`;

    requestActionConfirmation(this, {
      title: 'Delete Selected Transactions',
      message: msg,
      confirmLabel: 'Delete Selected',
      onConfirm: () => {
        this.dispatchWithFeedback(
          res.command!,
          `Deleted ${res.affectedCount} transaction(s) (Undo available)`,
          true,
        );
      },
    });
  }

  private renderPickerRow(targets: readonly BulkSelectionTarget[]) {
    if (this.activeTool === 'none') return nothing;
    const canApply =
      this.activeTool === 'payee' ? this.payeeSelectionReady : Boolean(this.pendingValue);
    return html`
      <div class="bulk-picker-row" data-testid="bulk-picker-row">
        <span class="bulk-picker-label">${TOOL_LABELS[this.activeTool]}</span>
        <div class="bulk-picker-control">
          ${
            this.activeTool === 'category'
              ? html`<te-account-picker
                  ariaLabel="Bulk set category"
                  inputTestId="bulk-category-picker"
                  .options=${buildAccountPickerOptions(this.ledgerState, {
                    mode: 'categories-and-transfers',
                    excludeAccountId: this.account.id,
                    primaryCurrencyId: this.account.currencyId,
                  })}
                  .value=${this.pendingValue}
                  @account-pick=${(e: CustomEvent<{ value: string }>) => {
                    e.stopPropagation();
                    this.pendingValue = e.detail.value;
                  }}
                ></te-account-picker>`
              : this.activeTool === 'payee'
                ? html`<te-payee-picker
                    ariaLabel="Bulk set payee"
                    inputTestId="bulk-payee-picker"
                    .options=${buildPayeePickerOptions(this.ledgerState, {
                      allowEmpty: true,
                      emptyLabel: '(Clear Payee)',
                    })}
                    .value=${this.pendingValue}
                    @payee-pick=${(e: CustomEvent<{ payeeId: string }>) => {
                      e.stopPropagation();
                      this.pendingValue = e.detail.payeeId;
                      this.payeeSelectionReady = true;
                    }}
                  ></te-payee-picker>`
                : html`<te-tag-picker
                    ariaLabel=${this.activeTool === 'add-tag' ? 'Bulk add tag' : 'Bulk remove tag'}
                    .multiple=${false}
                    .options=${buildTagPickerOptions(this.ledgerState, {
                      includeClosed: this.activeTool === 'remove-tag',
                    })}
                    .selectedIds=${this.pendingValue ? [this.pendingValue] : []}
                    @tag-pick=${(e: CustomEvent<{ tagId: string }>) => {
                      e.stopPropagation();
                      this.pendingValue = e.detail.tagId;
                    }}
                  ></te-tag-picker>`
          }
        </div>
        <button
          type="button"
          class="te-btn te-btn-primary te-btn-sm"
          data-testid="bulk-apply-btn"
          ?disabled=${!canApply}
          @click=${() => this.handleApplyTool(targets)}
        >
          Apply
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="bulk-cancel-tool-btn"
          @click=${() => this.resetTool(false)}
        >
          Cancel
        </button>
      </div>
    `;
  }

  protected override render() {
    if (!this.ledgerState || !this.account || this.selectedRowKeys.size === 0) return nothing;
    const targets = this.targets;
    if (targets.length === 0) return nothing;
    const summary = summarizeBulkSelection(this.ledgerState, this.account.id, targets);
    const matchInfo =
      summary.distinctTransactionIds.length === 2
        ? canManualMatchTransactions(
            this.ledgerState,
            this.account.id,
            summary.distinctTransactionIds,
          )
        : null;
    const matchTitle = summary.canMatch
      ? 'Match selected imported transaction with selected manual transaction'
      : matchInfo && !matchInfo.eligible
        ? matchInfo.reason
        : 'Select 2 distinct transactions (1 imported + 1 manual) to match';

    return html`
      <div
        class="bulk-bar"
        role="region"
        aria-label="Bulk edit selected transactions"
        data-testid="ledger-bulk-bar"
      >
        <div class="bulk-row">
          <span class="te-badge te-badge-info bulk-count" data-testid="bulk-selection-count">
            ${summary.selectedCount} selected
          </span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-clear-btn"
            @click=${() => this.clearSelection()}
          >
            Clear
          </button>
          <span class="bulk-sep" aria-hidden="true"></span>
          ${TOOL_BUTTONS.map(
            (b) =>
              html`<button
                type="button"
                class="te-btn te-btn-sm ${this.activeTool === b.tool ? 'te-btn-primary' : ''}"
                data-testid=${b.testId}
                @click=${() => this.openTool(b.tool, summary.hasFrozen)}
              >
                ${b.label}
              </button>`,
          )}
          <span class="bulk-sep" aria-hidden="true"></span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-mark-cleared-btn"
            title="Mark selected unreconciled splits as Cleared (C)"
            @click=${() => this.handleSetStatus(targets, 'cleared')}
          >
            Status: C
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-mark-unreconciled-btn"
            title="Mark selected cleared splits as Not Reconciled (·)"
            @click=${() => this.handleSetStatus(targets, 'not-reconciled')}
          >
            Status: ·
          </button>
          <span class="bulk-sep" aria-hidden="true"></span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-accept-btn"
            ?disabled=${summary.importPendingCount === 0}
            title="Accept selected pending imported transactions"
            @click=${() => this.handleAcceptSelected(summary.distinctTransactionIds)}
          >
            Accept
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-match-btn"
            ?disabled=${!summary.canMatch}
            title=${matchTitle}
            @click=${() => this.handleMatchSelected(summary.distinctTransactionIds)}
          >
            Match
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bulk-unmatch-btn"
            ?disabled=${!summary.canUnmatch}
            title="Unmatch selected matched imported transaction(s)"
            @click=${() => this.handleUnmatchSelected(targets)}
          >
            Unmatch
          </button>
          <div class="bulk-spacer"></div>
          <button
            type="button"
            class="te-btn te-btn-danger te-btn-sm"
            data-testid="bulk-delete-btn"
            @click=${() => this.handleDeleteSelected(targets)}
          >
            Delete Selected
          </button>
        </div>
        ${this.renderPickerRow(targets)}
        ${
          this.noticeMessage
            ? html`<div
                class="bulk-notice ${this.noticeTone === 'error' ? 'error' : ''}"
                data-testid="bulk-notice"
              >
                ${this.noticeMessage}
              </div>`
            : nothing
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-bulk-bar': TeLedgerBulkBar;
  }
}
