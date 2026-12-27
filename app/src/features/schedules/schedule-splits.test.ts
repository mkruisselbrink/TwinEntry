// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createEmptyLedgerState } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  buildExpectedNetFromSplitsSum,
  initialExpectedNetDraft,
  syncExpectedNetOnRowCountChange,
  validateMultiSplitExpectedNet,
  validateScheduleSplitRowAmounts,
} from '../../shared/schedule-splits.js';

describe('schedule-splits-section helpers', () => {
  const state = createEmptyLedgerState('USD', '2026-04-01');

  it('initializes ExpectedNetDraft based on split count and primary split value', () => {
    // 1-split schedule leaves Expected Net empty
    expect(
      initialExpectedNetDraft({
        ledgerState: state,
        currencyId: 'USD',
        scheduleType: 'bill',
        primarySplitValue: { num: -8500n, denom: 100n },
        counterRowCount: 1,
      }),
    ).toEqual({
      direction: 'decrease',
      amountInput: '',
      touched: false,
      invalid: false,
    });

    // Multi-split deposit pre-populates increase + formatted amount
    expect(
      initialExpectedNetDraft({
        ledgerState: state,
        currencyId: 'USD',
        scheduleType: 'deposit',
        primarySplitValue: { num: 325050n, denom: 100n },
        counterRowCount: 3,
      }),
    ).toEqual({
      direction: 'increase',
      amountInput: '3250.50',
      touched: true,
      invalid: false,
    });

    // Zero-net multi-split pre-populates 0.00 so editing does not block
    expect(
      initialExpectedNetDraft({
        ledgerState: state,
        currencyId: 'USD',
        scheduleType: 'bill',
        primarySplitValue: { num: 0n, denom: 1n },
        counterRowCount: 2,
      }),
    ).toEqual({
      direction: 'decrease',
      amountInput: '0.00',
      touched: true,
      invalid: false,
    });
  });

  it('syncs ExpectedNetDraft across 1 <-> 2+ row transitions', () => {
    const emptyExpected = {
      direction: 'decrease' as const,
      amountInput: '',
      touched: false,
      invalid: false,
    };

    // 1 -> 2 with non-zero first row seeds Expected Net so Remainder works immediately
    const seeded = syncExpectedNetOnRowCountChange({
      prevRows: [{ direction: 'out', amountInput: '120.00' }],
      nextRows: [
        { direction: 'out', amountInput: '120.00' },
        { direction: 'out', amountInput: '' },
      ],
      currentExpected: emptyExpected,
      ledgerState: state,
      currencyId: 'USD',
    });
    expect(seeded).toEqual({
      direction: 'decrease',
      amountInput: '120.00',
      touched: false,
      invalid: false,
    });

    // 2 -> 1 resets hidden multi-split override
    const collapsed = syncExpectedNetOnRowCountChange({
      prevRows: [
        { direction: 'out', amountInput: '80' },
        { direction: 'out', amountInput: '40' },
      ],
      nextRows: [{ direction: 'out', amountInput: '80' }],
      currentExpected: { ...seeded, touched: true },
      ledgerState: state,
      currencyId: 'USD',
    });
    expect(collapsed.amountInput).toBe('');
    expect(collapsed.touched).toBe(false);

    // 1 -> 2 with blank first row leaves Expected Net empty for explicit confirmation
    const unseeded = syncExpectedNetOnRowCountChange({
      prevRows: [{ direction: 'out', amountInput: '' }],
      nextRows: [
        { direction: 'out', amountInput: '' },
        { direction: 'out', amountInput: '' },
      ],
      currentExpected: emptyExpected,
      ledgerState: state,
      currencyId: 'USD',
    });
    expect(unseeded.amountInput).toBe('');
  });

  it('validates multi-split expected net vs splits sum and supports = Splits Sum quick-fill', () => {
    const rows = [
      { direction: 'out' as const, amountInput: '4200' },
      { direction: 'in' as const, amountInput: '950' },
    ];

    // Single split skips duplicate-total requirement
    expect(
      validateMultiSplitExpectedNet({
        rows: [rows[0]],
        expected: { direction: 'decrease', amountInput: '', touched: false, invalid: false },
        ledgerState: state,
        currencyId: 'USD',
      }),
    ).toBeNull();

    // Missing expected total on multi-split fails validation
    expect(
      validateMultiSplitExpectedNet({
        rows,
        expected: { direction: 'decrease', amountInput: '', touched: false, invalid: false },
        ledgerState: state,
        currencyId: 'USD',
      }),
    ).toContain('Enter the expected net total');

    // Mismatched expected total reports both sums and unassigned difference
    const mismatch = validateMultiSplitExpectedNet({
      rows,
      expected: { direction: 'increase', amountInput: '3300', touched: true, invalid: false },
      ledgerState: state,
      currencyId: 'USD',
    });
    expect(mismatch).toContain('-$3,250.00');
    expect(mismatch).toContain('$3,300.00');

    // Quick-fill (= Splits Sum) produces a balanced draft
    const matched = buildExpectedNetFromSplitsSum({
      rows,
      fallbackDirection: 'decrease',
      ledgerState: state,
      currencyId: 'USD',
    });
    expect(matched).toEqual({
      direction: 'decrease',
      amountInput: '3250.00',
      touched: true,
      invalid: false,
    });
    expect(
      validateMultiSplitExpectedNet({
        rows,
        expected: matched,
        ledgerState: state,
        currencyId: 'USD',
      }),
    ).toBeNull();

    // Malformed non-empty split expression is rejected on both 1-split and multi-split schedules
    expect(validateScheduleSplitRowAmounts([{ direction: 'out', amountInput: '12..50' }])).toBe(
      'Enter a valid amount expression on split 1.',
    );
    expect(
      validateMultiSplitExpectedNet({
        rows: [
          { direction: 'out', amountInput: '120.00' },
          { direction: 'out', amountInput: '45+' },
        ],
        expected: { direction: 'decrease', amountInput: '120.00', touched: true, invalid: false },
        ledgerState: state,
        currencyId: 'USD',
      }),
    ).toBe('Enter a valid amount expression on split 2.');
  });
});
