// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  parseUrlViewState,
  resolveReferenceDate,
  serializeUrlViewState,
} from './workspace-state.js';

describe('Privacy-safe URL view state & deterministic reference clock', () => {
  it('parses and serializes opaque route IDs while rejecting unsafe account strings', () => {
    const parsed = parseUrlViewState('?view=ledgers&acct=A000001&demoDate=2026-04-15');
    expect(parsed).toEqual({
      view: 'ledgers',
      accountId: 'A000001',
      demoDate: '2026-04-15',
    });
    expect(resolveReferenceDate(parsed, '2026-11-23')).toBe('2026-04-15');
    expect(serializeUrlViewState(parsed)).toBe(
      '?view=ledgers&acct=A000001&demoDate=2026-04-15'
    );

    const sanitized = parseUrlViewState('?view=unknown&acct=My%20Secret%20Checking');
    expect(sanitized.view).toBe('home');
    expect(sanitized.accountId).toBeUndefined();
  });
});
