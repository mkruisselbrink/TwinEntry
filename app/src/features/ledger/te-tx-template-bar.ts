// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Memorized Transaction Template Recall Bar (`<te-tx-template-bar>`) rendered in
 * `+ New` mode inside `<te-transaction-entry-form>`.
 */

import type { Account, LedgerState, TransactionTemplate } from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';

/**
 * Template recall and deletion bar (`<te-tx-template-bar>`) for `+ New` transaction entry.
 *
 * @fires apply-template - Emitted with `{ templateId }` when Apply is clicked.
 * @fires template-deleted - Emitted with `{ name }` after a template is deleted.
 */
@customElement('te-tx-template-bar')
export class TeTxTemplateBar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .template-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
      }

      .tmpl-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .tmpl-select {
        flex: 1 1 200px;
        min-width: 160px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @state()
  private selectedTemplateId = '';

  private sortedTemplates(): TransactionTemplate[] {
    const all = Object.values(this.ledgerState?.transactionTemplates ?? {});
    const acctId = this.account?.id;
    return all.sort((a, b) => {
      const aMatch = a.defaultAccountId === acctId || a.splits.some((s) => s.accountId === acctId);
      const bMatch = b.defaultAccountId === acctId || b.splits.some((s) => s.accountId === acctId);
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('ledgerState') || changed.has('account')) {
      const templates = this.sortedTemplates();
      if (!templates.some((t) => t.id === this.selectedTemplateId)) {
        this.selectedTemplateId = templates[0]?.id ?? '';
      }
    }
  }

  private handleApply(): void {
    if (!this.selectedTemplateId) return;
    this.dispatchEvent(
      new CustomEvent<{ templateId: string }>('apply-template', {
        detail: { templateId: this.selectedTemplateId },
        bubbles: true,
        composed: false,
      }),
    );
  }

  private handleDelete(): void {
    const tmpl = this.ledgerState?.transactionTemplates?.[this.selectedTemplateId];
    if (!tmpl) return;
    requestActionConfirmation(this, {
      title: 'Delete Template',
      message: `Delete memorized template "${tmpl.name}"?`,
      confirmLabel: 'Delete Template',
      onConfirm: () => {
        const outcome = emitLedgerCommand(this, {
          type: 'delete-transaction-template',
          templateId: tmpl.id,
        });
        if (outcome.ok) {
          this.dispatchEvent(
            new CustomEvent<{ name: string }>('template-deleted', {
              detail: { name: tmpl.name },
              bubbles: true,
              composed: true,
            }),
          );
        }
      },
    });
  }

  protected override render() {
    const templates = this.sortedTemplates();
    if (templates.length === 0) return nothing;
    const activeId = templates.some((t) => t.id === this.selectedTemplateId)
      ? this.selectedTemplateId
      : (templates[0]?.id ?? '');

    return html`
      <div class="template-bar" data-testid="tx-template-bar">
        <label class="tmpl-label" for="tx-tmpl-select">Memorized Template</label>
        <select
          id="tx-tmpl-select"
          class="te-select tmpl-select"
          aria-label="Memorized template"
          data-testid="tx-template-select"
          .value=${activeId}
          @change=${(e: Event) => {
            this.selectedTemplateId = (e.currentTarget as HTMLSelectElement).value;
          }}
        >
          ${templates.map((t) => {
            const defName = t.defaultAccountId
              ? this.ledgerState.accounts[t.defaultAccountId]?.name
              : undefined;
            const label = defName ? `${t.name} (${defName})` : t.name;
            return html`<option value=${t.id} ?selected=${t.id === activeId}>${label}</option>`;
          })}
        </select>
        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="tx-template-apply-btn"
          ?disabled=${!activeId}
          @click=${() => this.handleApply()}
        >
          Apply
        </button>
        <button
          type="button"
          class="te-btn te-btn-danger te-btn-sm"
          data-testid="tx-template-delete-btn"
          ?disabled=${!activeId}
          @click=${() => this.handleDelete()}
        >
          Delete Template
        </button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-tx-template-bar': TeTxTemplateBar;
  }
}
