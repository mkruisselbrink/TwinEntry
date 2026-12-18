// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Collapsible KMyMoney-style primary workspace navigation rail (`<te-nav-rail>`).
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { NavSection } from '../state/workspace-state.js';

interface NavItemSpec {
  readonly id: NavSection;
  readonly label: string;
  readonly short: string;
}

const NAV_ITEMS: readonly NavItemSpec[] = [
  { id: 'home', label: 'Home', short: 'HM' },
  { id: 'ledgers', label: 'Ledgers', short: 'LG' },
  { id: 'accounts', label: 'Accounts', short: 'AC' },
  { id: 'institutions', label: 'Institutions', short: 'IN' },
  { id: 'scheduled', label: 'Scheduled', short: 'SC' },
  { id: 'categories', label: 'Categories', short: 'CT' },
  { id: 'payees', label: 'Payees', short: 'PY' },
  { id: 'tags', label: 'Tags', short: 'TG' },
  { id: 'investments', label: 'Investments', short: 'IV' },
  { id: 'prices', label: 'Prices / FX', short: 'FX' },
  { id: 'budgets', label: 'Budgets', short: 'BG' },
  { id: 'reports', label: 'Reports', short: 'RP' },
];

/** Primary workspace navigation rail (`<te-nav-rail>`). */
@customElement('te-nav-rail')
export class TeNavRail extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
      }

      nav.rail {
        display: flex;
        flex-direction: column;
        width: 176px;
        background: var(--_te-bg-subtle);
        border-inline-end: 1px solid var(--_te-border);
        padding: 8px 6px;
        gap: 2px;
        overflow-y: auto;
      }

      nav.rail.collapsed {
        width: 54px;
      }

      .nav-btn {
        display: flex;
        align-items: center;
        gap: 9px;
        height: 32px;
        padding: 0 10px;
        border-radius: var(--_te-radius-sm);
        border: none;
        background: transparent;
        font-size: 12px;
        font-weight: 500;
        color: var(--_te-text-muted);
        cursor: pointer;
        text-align: left;
      }

      .nav-btn:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-text);
      }

      .nav-btn.active {
        background: var(--_te-bg-selected);
        color: var(--_te-accent);
        font-weight: 700;
      }

      .nav-short {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 20px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        flex-shrink: 0;
      }
    `,
  ];

  @property({ type: String })
  public activeView: NavSection = 'home';

  @property({ type: Boolean })
  public collapsed = false;

  private emitNavEvent(name: 'select-view' | 'prefetch-view', view: NavSection): void {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail: { view },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    return html`
      <nav
        class="rail ${this.collapsed ? 'collapsed' : ''}"
        aria-label="Primary workspaces"
        data-doc-region="nav-rail"
      >
        ${NAV_ITEMS.map((item) => {
          const isActive = this.activeView === item.id;
          return html`
            <button
              type="button"
              class="nav-btn ${isActive ? 'active' : ''}"
              aria-current=${isActive ? 'page' : nothing}
              aria-label=${item.label}
              data-testid="nav-${item.id}"
              title=${item.label}
              @pointerenter=${() => this.emitNavEvent('prefetch-view', item.id)}
              @focus=${() => this.emitNavEvent('prefetch-view', item.id)}
              @click=${() => this.emitNavEvent('select-view', item.id)}
            >
              <span class="nav-short" aria-hidden="true">${item.short}</span>
              ${!this.collapsed ? html`<span>${item.label}</span>` : nothing}
            </button>
          `;
        })}
      </nav>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-nav-rail': TeNavRail;
  }
}
