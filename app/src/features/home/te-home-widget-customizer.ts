// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Inline Home Dashboard widget visibility and ordering customizer
 * (`<te-home-widget-customizer>`).
 */

import { teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  DEFAULT_HOME_WIDGETS,
  HOME_WIDGET_METADATA,
  moveHomeWidget,
  toggleHomeWidget,
  type HomeWidgetConfig,
  type HomeWidgetId,
} from '../../state/home-widgets.js';

/**
 * Interactive drawer/panel (`<te-home-widget-customizer>`) for toggling visibility
 * and reordering Home Dashboard widgets.
 *
 * @fires widgets-change - Emitted with `{ widgets }` whenever order or visibility changes.
 * @fires close-customizer - Emitted when the user clicks Done.
 */
@customElement('te-home-widget-customizer')
export class TeHomeWidgetCustomizer extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    css`
      :host {
        display: block;
      }

      .customizer-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .customizer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .customizer-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      .customizer-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .widget-list {
        list-style: none;
        margin: 0;
        padding: 8px 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .widget-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 7px 10px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
      }

      .widget-check {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        cursor: pointer;
        flex: 1;
        min-width: 0;
      }

      .widget-check input {
        margin-top: 2px;
      }

      .widget-meta {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }

      .widget-name {
        font-size: 12.5px;
        font-weight: 600;
      }

      .widget-desc {
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      .order-btns {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
    `,
  ];

  @property({ attribute: false })
  public widgets: readonly HomeWidgetConfig[] = DEFAULT_HOME_WIDGETS;

  private emitChange(next: readonly HomeWidgetConfig[]): void {
    this.dispatchEvent(
      new CustomEvent<{ widgets: readonly HomeWidgetConfig[] }>('widgets-change', {
        detail: { widgets: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleToggle(id: HomeWidgetId, checked: boolean): void {
    this.emitChange(toggleHomeWidget(this.widgets, id, checked));
  }

  private handleMove(id: HomeWidgetId, direction: 'up' | 'down'): void {
    this.emitChange(moveHomeWidget(this.widgets, id, direction));
  }

  protected override render() {
    return html`
      <section
        class="customizer-card"
        aria-label="Customize Home Dashboard widgets"
        data-testid="home-widget-customizer"
      >
        <div class="customizer-head">
          <h2 class="customizer-title">Customize Dashboard Widgets</h2>
          <div class="customizer-actions">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="home-widgets-reset-btn"
              @click=${() => this.emitChange(DEFAULT_HOME_WIDGETS.map((w) => ({ ...w })))}
            >
              Reset Defaults
            </button>
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="home-widgets-done-btn"
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('close-customizer', { bubbles: true, composed: true }),
                )}
            >
              Done
            </button>
          </div>
        </div>

        <ul class="widget-list">
          ${this.widgets.map((w, idx) => {
            const meta = HOME_WIDGET_METADATA[w.id];
            return html`
              <li class="widget-row" data-testid="home-widget-config-row-${w.id}">
                <label class="widget-check">
                  <input
                    type="checkbox"
                    .checked=${w.enabled}
                    aria-label="Show ${meta.title}"
                    data-testid="home-widget-toggle-${w.id}"
                    @change=${(e: Event) =>
                      this.handleToggle(w.id, (e.currentTarget as HTMLInputElement).checked)}
                  />
                  <span class="widget-meta">
                    <span class="widget-name">${meta.title}</span>
                    <span class="widget-desc">${meta.description}</span>
                  </span>
                </label>
                <div class="order-btns">
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    aria-label="Move ${meta.title} up"
                    title="Move up"
                    data-testid="home-widget-up-${w.id}"
                    ?disabled=${idx === 0}
                    @click=${() => this.handleMove(w.id, 'up')}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    aria-label="Move ${meta.title} down"
                    title="Move down"
                    data-testid="home-widget-down-${w.id}"
                    ?disabled=${idx === this.widgets.length - 1}
                    @click=${() => this.handleMove(w.id, 'down')}
                  >
                    ↓
                  </button>
                </div>
              </li>
            `;
          })}
        </ul>
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-home-widget-customizer': TeHomeWidgetCustomizer;
  }
}
