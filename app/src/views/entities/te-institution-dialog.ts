// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Labeled modal dialog (`<te-institution-dialog>`) for creating, editing, and deleting
 * financial institutions while preserving KMyMoney passthrough metadata (`kmyMeta`).
 */

import type { Institution, LedgerState } from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  emitLedgerCommand,
  requestActionConfirmation,
} from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

@customElement('te-institution-dialog')
export class TeInstitutionDialog extends LitElement {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @state()
  private open = false;

  @state()
  private editingInstitutionId: string | null = null;

  @state()
  private name = '';

  @state()
  private routingCode = '';

  @state()
  private manager = '';

  @state()
  private street = '';

  @state()
  private city = '';

  @state()
  private postcode = '';

  @state()
  private telephone = '';

  @state()
  private formError = '';

  public openNew(): void {
    this.editingInstitutionId = null;
    this.name = '';
    this.routingCode = '';
    this.manager = '';
    this.street = '';
    this.city = '';
    this.postcode = '';
    this.telephone = '';
    this.formError = '';
    this.open = true;
    this.focusName();
  }

  public openEdit(institutionId: string): void {
    const inst: Institution | undefined = this.ledgerState?.institutions[institutionId];
    if (!inst) return;
    this.editingInstitutionId = inst.id;
    this.name = inst.name;
    this.routingCode = inst.routingCode ?? '';
    this.manager = inst.manager ?? '';
    this.street = inst.street ?? '';
    this.city = inst.city ?? '';
    this.postcode = inst.postcode ?? '';
    this.telephone = inst.telephone ?? '';
    this.formError = '';
    this.open = true;
    this.focusName();
  }

  public closeModal(): void {
    this.open = false;
    this.editingInstitutionId = null;
    this.formError = '';
  }

  private focusName(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="inst-modal-name-input"]')
          ?.focus();
      });
    });
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    const trimmed = this.name.trim();
    if (!trimmed) {
      this.formError = 'Enter an institution name.';
      return;
    }
    const existing = this.editingInstitutionId
      ? this.ledgerState.institutions[this.editingInstitutionId]
      : undefined;

    const out = emitLedgerCommand(this, {
      type: 'upsert-institution',
      institution: {
        ...(existing ?? {}),
        name: trimmed,
        routingCode: this.routingCode.trim() || undefined,
        manager: this.manager.trim() || undefined,
        street: this.street.trim() || undefined,
        city: this.city.trim() || undefined,
        postcode: this.postcode.trim() || undefined,
        telephone: this.telephone.trim() || undefined,
      },
    });
    if (!out.ok) {
      this.formError = out.error;
      return;
    }
    this.closeModal();
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Institution"
        maxWidth="560px"
        dialogTestId="institution-modal"
      ></te-modal>`;
    }
    const existing = this.editingInstitutionId
      ? this.ledgerState.institutions[this.editingInstitutionId]
      : undefined;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${existing
          ? `Edit Institution — ${existing.name}`
          : 'New Institution'}
        maxWidth="560px"
        dialogTestId="institution-modal"
        @close-modal=${() => this.closeModal()}
      >
        <form class="dlg-form" @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="grid-2">
            <label class="field">
              <span class="field-label">Institution Name</span>
              <input
                type="text"
                class="te-input"
                autofocus
                data-testid="inst-modal-name-input"
                placeholder="Bank, credit union, or broker…"
                .value=${this.name}
                @input=${(e: Event) => {
                  this.name = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Routing / BIC / Sort Code</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional routing or BIC"
                .value=${this.routingCode}
                @input=${(e: Event) => {
                  this.routingCode = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          <div class="grid-3">
            <label class="field">
              <span class="field-label">City</span>
              <input
                type="text"
                class="te-input"
                placeholder="City"
                .value=${this.city}
                @input=${(e: Event) => {
                  this.city = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Street</span>
              <input
                type="text"
                class="te-input"
                placeholder="Street address"
                .value=${this.street}
                @input=${(e: Event) => {
                  this.street = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Postal Code</span>
              <input
                type="text"
                class="te-input"
                placeholder="ZIP / Postcode"
                .value=${this.postcode}
                @input=${(e: Event) => {
                  this.postcode = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          <div class="grid-2">
            <label class="field">
              <span class="field-label">Telephone</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional phone"
                .value=${this.telephone}
                @input=${(e: Event) => {
                  this.telephone = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Account Manager / Contact</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional contact"
                .value=${this.manager}
                @input=${(e: Event) => {
                  this.manager = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          ${this.formError
            ? html`<div class="error-msg" role="alert">${this.formError}</div>`
            : nothing}

          <div class="modal-footer">
            <div class="footer-group">
              ${existing
                ? html`
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      @click=${() => {
                        const instId = existing.id;
                        const instName = existing.name;
                        requestActionConfirmation(this, {
                          title: 'Delete Institution',
                          message: `Delete institution "${instName}"? Linked accounts will remain intact.`,
                          confirmLabel: 'Delete Institution',
                          onConfirm: () => {
                            const delOut = emitLedgerCommand(this, {
                              type: 'delete-institution',
                              institutionId: instId,
                            });
                            if (delOut.ok) this.closeModal();
                          },
                        });
                      }}
                    >
                      Delete Institution
                    </button>
                  `
                : nothing}
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="inst-modal-save-btn"
              >
                ${existing ? 'Save Changes' : 'Create Institution'}
              </button>
            </div>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-institution-dialog': TeInstitutionDialog;
  }
}
