// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  adjustForWeekend,
  appendDueScheduledRowsToRegister,
  applyLedgerCommand,
  compileSafePayeeRegex,
  computeAccountRegisterRows,
  createEmptyLedgerState,
  extractMemoLinkSegments,
  getOverdueAutoEnterOccurrences,
  getScheduleOccurrencesInRange,
  getUpcomingScheduleOccurrences,
  isBankHoliday,
  isRegisterScheduledRow,
  rational,
  sanitizeHttpsUrl,
  type Payee,
} from './index.js';

function makeScheduleTestState() {
  let state = createEmptyLedgerState('USD');
  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      id: 'A000001',
      name: 'Checking',
      type: 'checking',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      id: 'A000002',
      name: 'Utilities',
      type: 'expense',
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: {
      id: 'P000001',
      name: 'City Power',
    },
  });
  return state;
}

describe('M5 Holiday Calendars & Weekend/Holiday Schedule Shifting', () => {
  it('recognizes US Federal holidays including observed weekends and floating Mondays/Thursdays', () => {
    expect(isBankHoliday('2026-01-01', 'us-federal')).toBe(true); // New Year's Day (Thu)
    expect(isBankHoliday('2026-01-19', 'us-federal')).toBe(true); // MLK Day (3rd Mon Jan)
    expect(isBankHoliday('2026-02-16', 'us-federal')).toBe(true); // Presidents Day (3rd Mon Feb)
    expect(isBankHoliday('2026-05-25', 'us-federal')).toBe(true); // Memorial Day (Last Mon May)
    expect(isBankHoliday('2026-06-19', 'us-federal')).toBe(true); // Juneteenth (Fri)
    // July 4, 2026 is Saturday -> observed Friday July 3
    expect(isBankHoliday('2026-07-03', 'us-federal')).toBe(true);
    expect(isBankHoliday('2026-07-04', 'us-federal')).toBe(false);
    // July 4, 2021 is Sunday -> observed Monday July 5
    expect(isBankHoliday('2021-07-05', 'us-federal')).toBe(true);
    expect(isBankHoliday('2026-09-07', 'us-federal')).toBe(true); // Labor Day (1st Mon Sep)
    expect(isBankHoliday('2026-10-12', 'us-federal')).toBe(true); // Columbus Day (2nd Mon Oct)
    expect(isBankHoliday('2026-11-11', 'us-federal')).toBe(true); // Veterans Day (Wed)
    expect(isBankHoliday('2026-11-26', 'us-federal')).toBe(true); // Thanksgiving (4th Thu Nov)
    expect(isBankHoliday('2026-12-25', 'us-federal')).toBe(true); // Christmas (Fri)
    // Jan 1, 2022 is Saturday -> observed Dec 31, 2021
    expect(isBankHoliday('2021-12-31', 'us-federal')).toBe(true);
    // Regular business day
    expect(isBankHoliday('2026-07-02', 'us-federal')).toBe(false);
  });

  it('recognizes UK, Canada, and ECB TARGET2 bank holidays', () => {
    // UK 2026: Good Friday (Apr 3), Easter Monday (Apr 6), Early May (May 4), Spring (May 25), Summer (Aug 31), Boxing Day sat -> Mon Dec 28
    expect(isBankHoliday('2026-01-01', 'uk')).toBe(true);
    expect(isBankHoliday('2026-04-03', 'uk')).toBe(true);
    expect(isBankHoliday('2026-04-06', 'uk')).toBe(true);
    expect(isBankHoliday('2026-05-04', 'uk')).toBe(true);
    expect(isBankHoliday('2026-05-25', 'uk')).toBe(true);
    expect(isBankHoliday('2026-08-31', 'uk')).toBe(true);
    expect(isBankHoliday('2026-12-25', 'uk')).toBe(true);
    expect(isBankHoliday('2026-12-28', 'uk')).toBe(true);
    expect(isBankHoliday('2026-07-04', 'uk')).toBe(false);

    // Canada 2026: Good Friday (Apr 3), Victoria Day (May 18), Canada Day (Jul 1), Labour Day (Sep 7), Thanksgiving (Oct 12)
    expect(isBankHoliday('2026-04-03', 'ca')).toBe(true);
    expect(isBankHoliday('2026-04-06', 'ca')).toBe(false); // Easter Monday not statutory federal
    expect(isBankHoliday('2026-05-18', 'ca')).toBe(true);
    expect(isBankHoliday('2026-07-01', 'ca')).toBe(true);
    expect(isBankHoliday('2026-09-07', 'ca')).toBe(true);
    expect(isBankHoliday('2026-10-12', 'ca')).toBe(true);
    expect(isBankHoliday('2026-12-28', 'ca')).toBe(true);

    // EU TARGET2: Jan 1, Good Friday, Easter Monday, May 1, Dec 25, Dec 26 (no weekend substitute)
    expect(isBankHoliday('2026-01-01', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-04-03', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-04-06', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-05-01', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-12-25', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-12-26', 'eu-target')).toBe(true);
    expect(isBankHoliday('2026-12-28', 'eu-target')).toBe(false);

    // 'none' always returns false
    expect(isBankHoliday('2026-12-25', 'none')).toBe(false);
  });

  it('adjustForWeekend preserves 2-arg behavior for none and shifts across weekends + bank holidays when region is set', () => {
    // 2026-07-04 is Saturday; 2026-07-03 is US Federal observed Independence Day
    expect(adjustForWeekend('2026-07-04', 'move-before')).toBe('2026-07-03');
    expect(adjustForWeekend('2026-07-04', 'move-before', 'none')).toBe('2026-07-03');
    expect(adjustForWeekend('2026-07-04', 'move-before', 'us-federal')).toBe('2026-07-02');
    expect(adjustForWeekend('2026-07-04', 'move-after', 'us-federal')).toBe('2026-07-06');
    expect(adjustForWeekend('2026-07-04', 'move-nothing', 'us-federal')).toBe('2026-07-04');

    // UK Easter 4-day weekend: Good Friday 2026-04-03 -> Sat Apr 4 -> Sun Apr 5 -> Easter Monday 2026-04-06 -> Tue 2026-04-07
    expect(adjustForWeekend('2026-04-03', 'move-after', 'uk')).toBe('2026-04-07');
    expect(adjustForWeekend('2026-04-06', 'move-before', 'uk')).toBe('2026-04-02');
  });

  it('propagates holidayRegion across getUpcomingScheduleOccurrences, getScheduleOccurrencesInRange, getOverdueAutoEnterOccurrences, and appendDueScheduledRowsToRegister', () => {
    let state = makeScheduleTestState();
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        id: 'SCH000001',
        name: 'Power Bill',
        type: 'bill',
        occurrence: 'once',
        occurrenceMultiplier: 1,
        startDate: '2026-07-04',
        nextDueDate: '2026-07-04',
        weekendOption: 'move-before',
        fixed: true,
        autoEnter: true,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: 'sch-tmpl-uuid-1',
          postDate: '2026-07-04',
          commodity: 'USD',
          memo: 'July Power',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-120, 1),
              shares: rational(-120, 1),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(120, 1),
              shares: rational(120, 1),
            },
          ],
        },
      },
    });

    // Without holidayRegion: Sat Jul 4 shifts to Fri Jul 3
    const upcomingNone = getUpcomingScheduleOccurrences(state, '2026-07-01', 10);
    expect(upcomingNone[0]?.adjustedDueDate).toBe('2026-07-03');

    // With us-federal: Sat Jul 4 skips Fri Jul 3 (observed Jul 4) -> Thu Jul 2
    const upcomingUs = getUpcomingScheduleOccurrences(state, '2026-07-01', 10, 'us-federal');
    expect(upcomingUs[0]?.adjustedDueDate).toBe('2026-07-02');

    // Boundary check: referenceDate 2026-06-28 + 4 days = 2026-07-02 (raw date Jul 4 is 2 days past cutoff)
    const boundaryUs = getUpcomingScheduleOccurrences(state, '2026-06-28', 4, 'us-federal');
    expect(boundaryUs).toHaveLength(1);
    expect(boundaryUs[0]?.adjustedDueDate).toBe('2026-07-02');

    // getScheduleOccurrencesInRange
    const inRange = getScheduleOccurrencesInRange(
      state,
      '2026-07-01',
      '2026-07-02',
      '2026-07-01',
      'us-federal',
    );
    expect(inRange).toHaveLength(1);
    expect(inRange[0]?.adjustedDueDate).toBe('2026-07-02');

    // getOverdueAutoEnterOccurrences: on 2026-07-02, it's due today under us-federal, not yet due under 'none'
    expect(getOverdueAutoEnterOccurrences(state, '2026-07-02', 120, 'none')).toHaveLength(0);
    expect(getOverdueAutoEnterOccurrences(state, '2026-07-02', 120, 'us-federal')).toHaveLength(1);

    // appendDueScheduledRowsToRegister: inline row appears on 2026-07-02 when us-federal is active
    const baseRows = computeAccountRegisterRows(state, 'A000001');
    const withDueNone = appendDueScheduledRowsToRegister(
      state,
      state.accounts['A000001'],
      baseRows,
      '2026-07-02',
      'none',
    );
    expect(withDueNone.filter(isRegisterScheduledRow)).toHaveLength(0);

    const withDueUs = appendDueScheduledRowsToRegister(
      state,
      state.accounts['A000001'],
      baseRows,
      '2026-07-02',
      'us-federal',
    );
    const dueSchedRows = withDueUs.filter(isRegisterScheduledRow);
    expect(dueSchedRows).toHaveLength(1);
    expect(dueSchedRows[0]?.adjustedDueDate).toBe('2026-07-02');
  });
});

describe('M5 Payee Link Matching & Strict https:// Sanitization', () => {
  it('sanitizeHttpsUrl accepts valid https:// URLs and rejects unsafe schemes, relative URLs, and credentials', () => {
    expect(sanitizeHttpsUrl('https://portal.example.com/invoices/INV-1042?ref=1#top')).toBe(
      'https://portal.example.com/invoices/INV-1042?ref=1#top',
    );
    expect(sanitizeHttpsUrl('  https://example.com/path  ')).toBe('https://example.com/path');

    expect(sanitizeHttpsUrl('http://example.com/insecure')).toBeNull();
    expect(sanitizeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeHttpsUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeHttpsUrl('/relative/path')).toBeNull();
    expect(sanitizeHttpsUrl('https://user:pass@example.com/secret')).toBeNull();
    expect(sanitizeHttpsUrl('https://user@example.com/secret')).toBeNull();
    expect(sanitizeHttpsUrl('https://example.com/\nfoo')).toBeNull();
    expect(sanitizeHttpsUrl('')).toBeNull();
  });

  it('compileSafePayeeRegex rejects invalid regexes, empty matches, overly long patterns, backreferences, and nested, optional-chain, or polynomial ReDoS quantifiers', () => {
    expect(compileSafePayeeRegex('INV-(\\d+)')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('INV-?(\\d+)')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('\\d{1,4}-?\\d{1,4}')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('ORD-[A-Z0-9]+')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('PO-(\\d+)-(\\d+)')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('#(\\d{4,10})')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('(?:INV|PO)-([A-Z0-9]+)')).toBeInstanceOf(RegExp);
    expect(compileSafePayeeRegex('(?:INV|REF)-(\\d+)')).toBeInstanceOf(RegExp);

    expect(compileSafePayeeRegex('')).toBeNull();
    expect(compileSafePayeeRegex('[unclosed')).toBeNull();
    expect(compileSafePayeeRegex('.*')).toBeNull();
    expect(compileSafePayeeRegex('a*')).toBeNull();
    expect(compileSafePayeeRegex('(a+)+')).toBeNull();
    expect(compileSafePayeeRegex('(a|aa)+')).toBeNull();
    expect(compileSafePayeeRegex('.*.*.*.*.*=c')).toBeNull();
    expect(compileSafePayeeRegex('.*-.*-.*-.*=c')).toBeNull();
    expect(compileSafePayeeRegex('[\\s\\S]*a[\\s\\S]*b')).toBeNull();
    expect(compileSafePayeeRegex('[a-z]*[a-z]*[a-z]*[a-z]*z')).toBeNull();
    expect(compileSafePayeeRegex('\\d+\\d+')).toBeNull();
    expect(compileSafePayeeRegex('(?:a)+b?a+')).toBeNull();
    expect(compileSafePayeeRegex(`${'a?'.repeat(26)}b`)).toBeNull();
    expect(compileSafePayeeRegex(`${'a{0,10}'.repeat(12)}b`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a|b)?'.repeat(25)}c`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a){0,10}'.repeat(12)}b`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a){0,2}'.repeat(26)}b`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a|aa)'.repeat(30)}c`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a|aa|aaa)'.repeat(20)}c`)).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:a|)'.repeat(40)}c`)).toBeNull();
    expect(
      compileSafePayeeRegex(
        `${Array.from({ length: 15 }, (_, i) => `(?:a|${String.fromCharCode(98 + i)}?)`).join('')}A`,
      ),
    ).toBeNull();
    expect(compileSafePayeeRegex(`${'(?:^|\\b)'.repeat(40)}c`)).toBeNull();
    expect(compileSafePayeeRegex('(?:|)c')).toBeNull();
    expect(compileSafePayeeRegex('a+(?:b*a*)z')).toBeNull();
    expect(compileSafePayeeRegex('([a-z]+)\\1b')).toBeNull();
    expect(compileSafePayeeRegex('(?<w>[a-z]+)\\k<w>b')).toBeNull();
    expect(compileSafePayeeRegex('\\x01+\\cA+b')).toBeNull();
    expect(compileSafePayeeRegex('\\x08+\\10\\x08+b')).toBeNull();
    expect(compileSafePayeeRegex('a+\\8?a+z')).toBeNull();
    expect(compileSafePayeeRegex(`${'a+\\8?'.repeat(12)}z`)).toBeNull();
    expect(compileSafePayeeRegex('u+\\u{0,10}u+z')).toBeNull();
    expect(compileSafePayeeRegex(`${'\\u{0,10}'.repeat(26)}z`)).toBeNull();
    expect(compileSafePayeeRegex(`${'\\p{0,10}'.repeat(26)}z`)).toBeNull();
    expect(compileSafePayeeRegex('[\\b]+[\\b]+z')).toBeNull();
    expect(compileSafePayeeRegex('a'.repeat(300))).toBeNull();
  });

  it('extractMemoLinkSegments expands {1}..{9} and {0} with encodeURIComponent and falls back safely on unsafe URLs or invalid regexes', () => {
    const validPayee: Payee = {
      id: 'P000001',
      uuid: 'payee-uuid-1',
      name: 'Cloud Hosting',
      linkRule: {
        pattern: 'INV-(\\d+)/([A-Z]+)',
        urlTemplate: 'https://billing.example.com/invoice?id={1}&region={2}&raw={0}',
      },
    };

    const segments = extractMemoLinkSegments(
      'Monthly server INV-4201/US and INV-4202/EU billed',
      validPayee,
    );
    expect(segments).toEqual([
      { kind: 'text', text: 'Monthly server ' },
      {
        kind: 'link',
        text: 'INV-4201/US',
        href: 'https://billing.example.com/invoice?id=4201&region=US&raw=INV-4201%2FUS',
      },
      { kind: 'text', text: ' and ' },
      {
        kind: 'link',
        text: 'INV-4202/EU',
        href: 'https://billing.example.com/invoice?id=4202&region=EU&raw=INV-4202%2FEU',
      },
      { kind: 'text', text: ' billed' },
    ]);

    // Encodes special characters safely inside {1}
    const specialPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: 'ref:([^\\s]+)',
        urlTemplate: 'https://billing.example.com/search?q={1}',
      },
    };
    const encodedSegments = extractMemoLinkSegments('Payment ref:a/b&c=1 done', specialPayee);
    expect(encodedSegments).toEqual([
      { kind: 'text', text: 'Payment ' },
      {
        kind: 'link',
        text: 'ref:a/b&c=1',
        href: 'https://billing.example.com/search?q=a%2Fb%26c%3D1',
      },
      { kind: 'text', text: ' done' },
    ]);

    // Unsafe URL template (http:// or javascript:) falls back cleanly to plain text
    const httpPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: 'INV-(\\d+)',
        urlTemplate: 'http://billing.example.com/inv/{1}',
      },
    };
    expect(extractMemoLinkSegments('Paid INV-99 today', httpPayee)).toEqual([
      { kind: 'text', text: 'Paid INV-99 today' },
    ]);

    const jsPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: 'INV-(\\d+)',
        urlTemplate: 'javascript:alert({1})',
      },
    };
    expect(extractMemoLinkSegments('Paid INV-99 today', jsPayee)).toEqual([
      { kind: 'text', text: 'Paid INV-99 today' },
    ]);

    // Invalid or ReDoS regex falls back cleanly to plain text
    const badRegexPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: '(a+)+',
        urlTemplate: 'https://billing.example.com/{1}',
      },
    };
    expect(extractMemoLinkSegments('aaaa', badRegexPayee)).toEqual([
      { kind: 'text', text: 'aaaa' },
    ]);

    const polyRedosPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: '.*-.*-.*-.*=c',
        urlTemplate: 'https://billing.example.com/{0}',
      },
    };
    const longInput = 'a-'.repeat(60);
    expect(extractMemoLinkSegments(longInput, polyRedosPayee)).toEqual([
      { kind: 'text', text: longInput },
    ]);

    // Legitimate multi-group invoice pattern compiles, matches, and expands both groups
    const poPayee: Payee = {
      ...validPayee,
      linkRule: {
        pattern: 'PO-(\\d+)-(\\d+)',
        urlTemplate: 'https://billing.example.com/po/{1}/line/{2}',
      },
    };
    expect(extractMemoLinkSegments('Paid PO-2026-0042 today', poPayee)).toEqual([
      { kind: 'text', text: 'Paid ' },
      {
        kind: 'link',
        text: 'PO-2026-0042',
        href: 'https://billing.example.com/po/2026/line/0042',
      },
      { kind: 'text', text: ' today' },
    ]);

    // Missing payee / no linkRule / empty memo
    expect(extractMemoLinkSegments('Plain memo', undefined)).toEqual([
      { kind: 'text', text: 'Plain memo' },
    ]);
    expect(extractMemoLinkSegments('', validPayee)).toEqual([]);
  });
});
