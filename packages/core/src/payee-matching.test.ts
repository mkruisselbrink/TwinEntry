// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  matchPayeeForImportedText,
  resolvePayeeMatchConfig,
} from './index.js';

describe('Payee <MATCH> rules normalization, evaluation & merge propagation', () => {
  it('evaluates disabled, name (substring), name-exact, and regex keys with longest-match priority', () => {
    let s = createEmptyLedgerState('USD', '2026-04-01');
    s = applyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000001',
        name: 'Disabled Vendor',
        matchType: 'disabled',
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000002',
        name: 'Metro',
        matchType: 'name',
        matchIgnoreCase: false,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000003',
        name: 'Metro Transit',
        matchType: 'name-exact',
        matchIgnoreCase: true,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000004',
        name: 'Ballard Town Market',
        defaultAccountId: 'A000010',
        matchType: 'keys',
        matchIgnoreCase: true,
        matchKeys: ['BALLARD MKT', 'POS\\s+BALLARD\\s+MARKET\\s+#\\d+'],
      },
    });

    // Disabled rule does not fire when exact-name fallback is disabled
    expect(
      matchPayeeForImportedText(s, 'DISABLED VENDOR STORE #2', '', {
        allowExactNameFallback: false,
      }),
    ).toBeNull();
    // Exact name fallback still resolves an existing payee when bank string equals payee.name
    expect(matchPayeeForImportedText(s, 'disabled vendor')?.payee.id).toBe('P000001');
    expect(matchPayeeForImportedText(s, 'disabled vendor')?.matchedBy).toBe('exact-name');

    // Case-sensitive `name` rule (`matchIgnoreCase: false`) rejects uppercase but matches exact case
    expect(
      matchPayeeForImportedText(s, 'METRO CARD RELOAD', '', { allowExactNameFallback: false }),
    ).toBeNull();
    expect(matchPayeeForImportedText(s, 'City Metro Pass')?.payee.id).toBe('P000002');

    // `name-exact` (`^Metro Transit$`) wins over shorter `Metro` (`capturedLength` 13 > 5)
    const exactHit = matchPayeeForImportedText(s, 'Metro Transit');
    expect(exactHit?.payee.id).toBe('P000003');
    expect(exactHit?.capturedLength).toBe(13);

    // `name-exact` does NOT match extra bank suffix, so `Metro` substring rule wins
    expect(matchPayeeForImportedText(s, 'Metro Transit Kiosk 9')?.payee.id).toBe('P000002');

    // Regex key rule matches bank description and memo fallback
    const keyHit = matchPayeeForImportedText(s, 'POS BALLARD MARKET #42 SEATTLE WA');
    expect(keyHit?.payee.id).toBe('P000004');
    expect(keyHit?.matchedBy).toBe('match-rule');

    const memoHit = matchPayeeForImportedText(s, 'DEBIT CARD PURCHASE', 'ACH BALLARD MKT SEATTLE');
    expect(memoHit?.payee.id).toBe('P000004');

    // Exact `rawPayee` name match takes precedence over `rawMemo` rule fallback so disabled payees are not hijacked
    const unhijacked = matchPayeeForImportedText(
      s,
      'Disabled Vendor',
      'Paid from Metro card reward',
    );
    expect(unhijacked?.payee.id).toBe('P000001');
    expect(unhijacked?.matchedBy).toBe('exact-name');
  });

  it('matches padded rawPayee strings against ^...$ anchored keys, preserves case-sensitivity across disabled sources, and honors legacy usingMatchKey updates', () => {
    let s = createEmptyLedgerState('USD', '2026-04-01');
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: { id: 'P000001', name: 'Target Co', matchType: 'disabled' },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: { id: 'P000002', name: 'Disabled Peer', matchType: 'disabled' },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000003',
        name: 'Strict Alias',
        matchType: 'name-exact',
        matchIgnoreCase: false,
      },
    });

    s = applyLedgerCommand(s, {
      type: 'merge-payees',
      targetPayeeId: 'P000001',
      sourcePayeeIds: ['P000002', 'P000003'],
    });

    // Disabled source P000002 must not force matchIgnoreCase=true when active source P000003 had matchIgnoreCase=false
    expect(s.payees['P000001'].matchIgnoreCase).toBe(false);
    // Whitespace-padded rawPayee still matches anchored `^Strict Alias$`
    expect(matchPayeeForImportedText(s, '  Strict Alias  ')?.payee.id).toBe('P000001');
    expect(
      matchPayeeForImportedText(s, '  STRICT ALIAS  ', '', { allowExactNameFallback: false }),
    ).toBeNull();

    // Legacy usingMatchKey-only update overrides inherited matchType
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: { id: 'P000004', name: 'Legacy Payee', matchType: 'name', matchIgnoreCase: true },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: { id: 'P000004', name: 'Legacy Payee', usingMatchKey: true, matchKeys: ['LGCY'] },
    });
    expect(s.payees['P000004'].matchType).toBe('keys');
    expect(s.payees['P000004'].matchKeys).toEqual(['LGCY']);
  });

  it('gracefully handles malformed user regex keys, clears optional fields on mode switch, and merges rules on merge-payees', () => {
    let s = createEmptyLedgerState('USD', '2026-04-01');
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000001',
        name: 'Coffee [Downtown',
        defaultAccountId: 'A000005',
        matchType: 'keys',
        matchIgnoreCase: true,
        matchKeys: ['COFFEE [DOWNTOWN', '  ', 'ESPRESSO BAR'],
      },
    });

    expect(s.payees['P000001'].matchKeys).toEqual(['COFFEE [DOWNTOWN', 'ESPRESSO BAR']);
    // Unclosed `[` falls back to safe literal substring matching instead of throwing
    expect(matchPayeeForImportedText(s, 'POS COFFEE [DOWNTOWN #1')?.payee.id).toBe('P000001');

    // Switching from `keys` to `name-exact` clears stale `matchKeys` and clearing `defaultAccountId` removes it
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        ...s.payees['P000001'],
        defaultAccountId: undefined,
        matchType: 'name-exact',
      },
    });
    expect(s.payees['P000001'].defaultAccountId).toBeUndefined();
    expect(s.payees['P000001'].matchKeys).toBeUndefined();
    expect(resolvePayeeMatchConfig(s.payees['P000001']).matchType).toBe('name-exact');

    // Merging a payee with active match keys folds its patterns & defaultAccountId into target
    s = applyLedgerCommand(s, {
      type: 'upsert-payee',
      payee: {
        id: 'P000002',
        name: 'Espresso Bar LLC',
        defaultAccountId: 'A000099',
        matchType: 'keys',
        matchIgnoreCase: true,
        matchKeys: ['SQ \\*ESPRESSO BAR'],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'merge-payees',
      targetPayeeId: 'P000001',
      sourcePayeeIds: ['P000002'],
    });
    expect(s.payees['P000002']).toBeUndefined();
    expect(s.payees['P000001'].defaultAccountId).toBe('A000099');
    expect(s.payees['P000001'].matchType).toBe('keys');
    expect(matchPayeeForImportedText(s, 'SQ *ESPRESSO BAR SEATTLE')?.payee.id).toBe('P000001');
    expect(matchPayeeForImportedText(s, 'Coffee [Downtown')?.payee.id).toBe('P000001');
  });
});
