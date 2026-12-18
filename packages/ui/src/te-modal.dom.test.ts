// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import './define/te-modal.js';
import type { TeModal } from './te-modal.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

describe('<te-modal> DOM state, closedby, focusFirstField, and close-modal', () => {
  it('defaults to closedBy="closerequest" and focusFirstField=true, focuses first field on open, and emits close-modal', async () => {
    const modal = document.createElement('te-modal') as TeModal;
    modal.modalTitle = 'Edit Account';

    const input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('data-testid', 'account-name-input');
    modal.appendChild(input);

    document.body.appendChild(modal);
    mounted.push(modal);
    await modal.updateComplete;

    expect(modal.closedBy).toBe('closerequest');
    expect(modal.focusFirstField).toBe(true);

    const dialog = modal.renderRoot.querySelector('dialog')!;
    expect(dialog.getAttribute('closedby')).toBe('closerequest');
    expect(dialog.open).toBe(false);

    // Open modal -> promotes dialog and focuses first slotted field
    modal.open = true;
    await modal.updateComplete;
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(input);

    // Clicking Close button emits close-modal
    let closedCount = 0;
    modal.addEventListener('close-modal', () => {
      closedCount++;
      modal.open = false;
    });

    const closeBtn = modal.renderRoot.querySelector<HTMLButtonElement>('.head button')!;
    closeBtn.click();
    await modal.updateComplete;

    expect(closedCount).toBe(1);
    expect(dialog.open).toBe(false);
  });
});
