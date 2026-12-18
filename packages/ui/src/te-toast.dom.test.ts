// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { SbusToast } from 'stagebus/ui/toast';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-toast.js';
import type { TeToast } from './te-toast.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

async function flushAnimationFrame(): Promise<void> {
  await new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

describe('<te-toast> DOM rendering & live-region announcements', () => {
  it('renders <sbus-toast> with live-region attributes and emits dismiss-toast when closed', async () => {
    const toast = document.createElement('te-toast') as TeToast;
    toast.message = 'Saved ledger';
    toast.tone = 'info';
    toast.seq = 1;
    document.body.appendChild(toast);
    mounted.push(toast);

    await toast.updateComplete;
    const sbusToast = toast.renderRoot.querySelector<SbusToast>('sbus-toast')!;
    expect(sbusToast).not.toBeNull();

    await sbusToast.updateComplete;
    await flushAnimationFrame();
    await sbusToast.updateComplete;

    const liveEl = sbusToast.renderRoot.querySelector('[aria-live]')!;
    expect(liveEl.getAttribute('role')).toBe('status');
    expect(liveEl.getAttribute('aria-live')).toBe('polite');
    expect(liveEl.getAttribute('aria-atomic')).toBe('true');
    expect(liveEl.textContent).toBe('Saved ledger');

    // Error tone uses assertive alert live region
    toast.tone = 'error';
    toast.message = 'Save failed';
    toast.seq = 2;
    await toast.updateComplete;
    await sbusToast.updateComplete;
    await flushAnimationFrame();
    await sbusToast.updateComplete;

    const errEl = sbusToast.renderRoot.querySelector('[aria-live]')!;
    expect(errEl.getAttribute('role')).toBe('alert');
    expect(errEl.getAttribute('aria-live')).toBe('assertive');
    expect(errEl.textContent).toBe('Save failed');

    // Clicking dismiss emits dismiss-toast and clears the banner
    let dismissed = 0;
    toast.addEventListener('dismiss-toast', () => {
      dismissed++;
    });
    const dismissBtn = sbusToast.renderRoot.querySelector<HTMLButtonElement>(
      'button[aria-label="Close notification"]',
    )!;
    dismissBtn.click();
    await sbusToast.updateComplete;

    expect(dismissed).toBe(1);
    expect(sbusToast.renderRoot.querySelector('.banner')).toBeNull();
  });
});
