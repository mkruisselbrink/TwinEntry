// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Keyboard-friendly ISO date input (`<te-date-input>`) with `+`/`=` (next day),
 * `-` (previous day), and `T` (today) shortcuts matching KMyMoney / Quicken muscle memory.
 */

import { addDaysIso, isValidIsoDate, todayIsoDate, type IsoDate } from '@twinentry/core';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

/** Civil ISO date input (`<te-date-input>`) with `+`/`-`/`T` keyboard date stepping. */
@customElement('te-date-input')
export class TeDateInput extends LitElement {
  static override shadowRootOptions = {
    ...LitElement.shadowRootOptions,
    delegatesFocus: true,
  };

  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        width: 100%;
      }

      input {
        width: 100%;
        box-sizing: border-box;
      }
    `,
  ];

  @property({ type: String })
  public value: IsoDate = '';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public ariaLabel = 'Date';

  @property({ type: Boolean })
  public disabled = false;

  @property({ type: Boolean })
  public required = false;

  @property({ type: String })
  public min: IsoDate = '';

  @property({ type: String })
  public testId = '';

  public focusInput(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>('input');
    input?.focus();
  }

  private commit(nextDate: IsoDate): void {
    this.value = nextDate;
    this.dispatchEvent(
      new CustomEvent<{ date: IsoDate }>('date-change', {
        detail: { date: nextDate },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  private clampMin(candidate: IsoDate): IsoDate {
    return this.min && isValidIsoDate(this.min) && candidate < this.min ? this.min : candidate;
  }

  private handleKeydown(ev: KeyboardEvent): void {
    if (this.disabled || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault();
      const base = isValidIsoDate(this.value) ? this.value : this.referenceDate || todayIsoDate();
      this.commit(this.clampMin(addDaysIso(base, 1)));
    } else if (ev.key === '-') {
      ev.preventDefault();
      const base = isValidIsoDate(this.value) ? this.value : this.referenceDate || todayIsoDate();
      this.commit(this.clampMin(addDaysIso(base, -1)));
    } else if (ev.key === 't' || ev.key === 'T') {
      ev.preventDefault();
      this.commit(this.clampMin(this.referenceDate || todayIsoDate()));
    }
  }

  protected render() {
    return html`
      <input
        type="date"
        class="te-input"
        aria-label=${this.ariaLabel}
        min=${this.min || nothing}
        data-testid=${this.testId || nothing}
        .value=${this.value}
        ?disabled=${this.disabled}
        ?required=${this.required}
        @keydown=${this.handleKeydown}
        @input=${(e: Event) => this.commit((e.currentTarget as HTMLInputElement).value)}
      />
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-date-input': TeDateInput;
  }
}
