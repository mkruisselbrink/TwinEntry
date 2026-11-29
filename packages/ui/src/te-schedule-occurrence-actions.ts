// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared scheduled-occurrence action buttons (`Post` / `Adjust…` / `Skip`) reused across
 * Home Upcoming Bills, Ledger Upcoming Strip, Schedules View, and Schedule Calendar.
 */

import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

@customElement('te-schedule-occurrence-actions')
export class TeScheduleOccurrenceActions extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-wrap: nowrap;
      }
    `,
  ];

  @property({ type: String })
  public scheduleId = '';

  @property({ type: String })
  public dueDate = '';

  @property({ type: String })
  public enterLabel = 'Post';

  @property({ type: String })
  public adjustLabel = 'Adjust…';

  @property({ type: String })
  public skipLabel = 'Skip';

  @property({ type: String })
  public enterTestId = '';

  @property({ type: String })
  public adjustTestId = '';

  @property({ type: String })
  public skipTestId = '';

  private emitAction(
    eventName: 'enter-occurrence' | 'adjust-occurrence' | 'skip-occurrence',
  ): void {
    this.dispatchEvent(
      new CustomEvent<{ scheduleId: string; dueDate: string }>(eventName, {
        detail: { scheduleId: this.scheduleId, dueDate: this.dueDate },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    return html`
      <button
        type="button"
        class="te-btn te-btn-sm te-btn-primary"
        data-testid=${this.enterTestId || undefined}
        @click=${() => this.emitAction('enter-occurrence')}
      >
        ${this.enterLabel}
      </button>
      <button
        type="button"
        class="te-btn te-btn-sm"
        data-testid=${this.adjustTestId || undefined}
        @click=${() => this.emitAction('adjust-occurrence')}
      >
        ${this.adjustLabel}
      </button>
      <button
        type="button"
        class="te-btn te-btn-sm"
        data-testid=${this.skipTestId || undefined}
        @click=${() => this.emitAction('skip-occurrence')}
      >
        ${this.skipLabel}
      </button>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedule-occurrence-actions': TeScheduleOccurrenceActions;
  }
}
