// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Financial Institutions directory view (`<te-institutions-view>`) paired with
 * `<te-institution-dialog>` for creating, editing, and deleting institutions.
 */

import type { LedgerState } from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teEntitiesSharedCss } from './entities-shared.css.js';
import './te-institution-dialog.js';
import type { TeInstitutionDialog } from './te-institution-dialog.js';

/** Institutions directory workspace view (`<te-institutions-view>`). */
@customElement('te-institutions-view')
export class TeInstitutionsView extends LitElement {
  static styles = [teTokensCss, teEntitiesSharedCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  private get institutionDialog(): TeInstitutionDialog | null {
    return this.renderRoot.querySelector<TeInstitutionDialog>('te-institution-dialog');
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const insts = Object.values(this.ledgerState.institutions).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    return html`
      <div class="wrap">
        <div class="head-row">
          <h1 class="head-title">Institutions</h1>
          <button
            type="button"
            class="te-btn te-btn-primary te-btn-sm"
            data-testid="new-institution-btn"
            @click=${() => this.institutionDialog?.openNew()}
          >
            + New Institution
          </button>
        </div>

        <div class="card">
          <table>
            <thead>
              <tr>
                <th scope="col">Institution</th>
                <th scope="col">City</th>
                <th scope="col">Routing / Sort Code</th>
                <th scope="col" class="te-num">Linked Accounts</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${insts.map((inst) => {
                const linked = Object.values(this.ledgerState.accounts).filter(
                  (a) => a.institutionId === inst.id,
                );
                return html`
                  <tr>
                    <td><strong>${inst.name}</strong></td>
                    <td>${inst.city || '—'}</td>
                    <td>${inst.routingCode || '—'}</td>
                    <td class="te-num">${linked.map((a) => a.name).join(', ') || '0'}</td>
                    <td class="te-num" style="white-space:nowrap">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-institution-btn-${inst.id}"
                        @click=${() => this.institutionDialog?.openEdit(inst.id)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </div>

      <te-institution-dialog .ledgerState=${this.ledgerState}></te-institution-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-institutions-view': TeInstitutionsView;
  }
}
