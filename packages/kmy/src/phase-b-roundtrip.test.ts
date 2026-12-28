// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  KVP_IMPORT_REVIEW,
  KVP_IMPORT_REVIEW_PENDING,
  KVP_MATCHED_IMPORT,
  KVP_VOIDED,
  KVP_VOID_DATE,
  KVP_VOID_OF,
  KVP_VOID_ORIG_MEMO,
  KVP_VOID_ORIG_SPLITS,
  applyLedgerCommand,
  isTransactionImportPending,
  isTransactionMatchedImport,
  isTransactionVoided,
  isVoidReversalTransaction,
  parseRational,
  readMatchedImportRecords,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { createHouseholdDemoLedger } from './fixtures/demo-ledger.js';
import {
  decodeKmyBytes,
  encodeKmyBytes,
  parseKmyXmlString,
  parseXmlDocument,
  serializeLedgerToKmyXml,
} from './index.js';
import { diffXmlElements } from './testing/diff.js';

describe('Phase A + Phase B integrated lossless .kmy round-trip & cleanup', () => {
  it('round-trips all Phase A & Phase B extensions in a single gzip .kmy book with 0 XML AST diffs and cleans up cleanly', async () => {
    // Seed base demo ledger with an untouched <COSTCENTERS> passthrough block
    const seededXml = serializeLedgerToKmyXml(createHouseholdDemoLedger()).replace(
      '</KMYMONEY-FILE>',
      ` <COSTCENTERS count="1">
  <COSTCENTER id="C000001" name="Household Overhead"/>
 </COSTCENTERS>
</KMYMONEY-FILE>`,
    );
    let s = parseKmyXmlString(seededXml);

    // Untouched custom KVPs at file, account, payee, and tag levels + Phase A balanceLimits + Phase B Tax="Yes"
    s = {
      ...s,
      fileMeta: {
        ...s.fileMeta,
        kmyMeta: {
          ...s.fileMeta.kmyMeta,
          kvp: { ...(s.fileMeta.kmyMeta?.kvp ?? {}), 'custom-file-kvp': 'keep-file' },
        },
      },
      accounts: {
        ...s.accounts,
        A000001: {
          ...s.accounts['A000001'],
          kmyMeta: {
            ...s.accounts['A000001'].kmyMeta,
            kvp: { ...(s.accounts['A000001'].kmyMeta?.kvp ?? {}), 'custom-acct-kvp': 'keep-acct' },
          },
          balanceLimits: {
            minBalanceEarly: parseRational('1200/1'),
            minBalanceAbsolute: parseRational('300/1'),
          },
        },
        A000008: {
          ...s.accounts['A000008'],
          balanceLimits: {
            maxCreditEarly: parseRational('3500/1'),
            maxCreditAbsolute: parseRational('5000/1'),
          },
        },
        A000020: {
          ...s.accounts['A000020'],
          taxRelated: true,
        },
        A000023: {
          ...s.accounts['A000023'],
          taxRelated: true,
          kmyMeta: {
            ...s.accounts['A000023'].kmyMeta,
            kvp: {
              ...(s.accounts['A000023'].kmyMeta?.kvp ?? {}),
              'custom-tax-cat-kvp': 'keep-cat',
            },
          },
        },
      },
      payees: {
        ...s.payees,
        P000005: {
          ...s.payees['P000005'],
          linkRule: {
            pattern: 'INV-(\\d+)',
            urlTemplate: 'https://billing.example.com/invoices/{1}',
          },
          kmyMeta: {
            ...s.payees['P000005'].kmyMeta,
            kvp: { ...(s.payees['P000005'].kmyMeta?.kvp ?? {}), 'custom-payee-kvp': 'keep-payee' },
          },
        },
      },
    };

    // Phase A: Tag.closed + temp tag for reassign/delete
    s = applyLedgerCommand(s, {
      type: 'upsert-tag',
      tag: {
        ...s.tags['G000002'],
        closed: true,
        kmyMeta: {
          ...s.tags['G000002'].kmyMeta,
          kvp: { ...(s.tags['G000002'].kmyMeta?.kvp ?? {}), 'custom-tag-kvp': 'keep-tag' },
        },
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-tag',
      tag: { id: 'G000004', name: 'Phase B Temp Tag', color: '#0ea5e9', closed: false },
    });

    // Phase A: Pending imported tx (te-import-review)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000201',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'Pending Statement Entry',
        kmyMeta: {
          kvp: {
            [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING,
            'custom-tx-kvp': 'keep-pending',
          },
        },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000006',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-PB-PEND',
            value: parseRational('-24.50'),
            shares: parseRational('-24.50'),
          },
          {
            id: 'S0002',
            accountId: 'A000026',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('24.50'),
            shares: parseRational('24.50'),
          },
        ],
      },
    });

    // Phase A: Manual match (te-matched-import + te-import-review)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000202',
        postDate: '2026-04-06',
        commodity: 'USD',
        memo: 'Hand Utility INV-4410',
        kmyMeta: { kvp: { 'custom-tx-kvp': 'keep-matched' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            tagIds: ['G000004'],
            reconcileState: 'not-reconciled',
            value: parseRational('-110.00'),
            shares: parseRational('-110.00'),
            memo: 'Hand Utility INV-4410',
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('110.00'),
            shares: parseRational('110.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000203',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'METRO CITY LIGHT INV-4410',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-PB-MATCH',
            number: '309',
            value: parseRational('-110.00'),
            shares: parseRational('-110.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('110.00'),
            shares: parseRational('110.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T000000000000000202', 'T000000000000000203'],
    });

    // Phase A: Path A in-place voided tx (te-voided, te-void-orig-splits, te-void-orig-memo, te-void-date)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000204',
        postDate: '2026-04-10',
        commodity: 'USD',
        memo: 'Uncleared check #901',
        kmyMeta: { kvp: { 'custom-tx-kvp': 'keep-void-a' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            number: '901',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-65.00'),
            shares: parseRational('-65.00'),
            memo: 'Uncleared check #901',
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('65.00'),
            shares: parseRational('65.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000204',
      voidDate: '2026-04-15',
    });

    // Phase A: Path B linked void-reversal tx (te-void-of, te-void-date) on reconciled tx
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000205',
        postDate: '2026-03-22',
        commodity: 'USD',
        memo: 'Reconciled Check #512',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            number: '512',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational('-140.00'),
            shares: parseRational('-140.00'),
            memo: 'Reconciled Check #512',
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('140.00'),
            shares: parseRational('140.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000205',
      voidDate: '2026-04-15',
    });

    // Phase A: Memorized transaction template (te-tx-templates)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction-template',
      template: {
        id: 'TMPL000001',
        name: 'Utility Link Template',
        defaultAccountId: 'A000001',
        commodity: 'USD',
        memo: 'Utility template INV-1001',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000005',
            tagIds: ['G000001'],
            value: parseRational('-85.00'),
            shares: parseRational('-85.00'),
          },
          {
            accountId: 'A000024',
            tagIds: [],
            value: parseRational('85.00'),
            shares: parseRational('85.00'),
          },
        ],
      },
    });

    // Phase B: Saved <REPORT>s for forecast, tax-transactions, cash-flow, investment-performance
    s = applyLedgerCommand(s, {
      type: 'upsert-report',
      report: {
        id: 'R000101',
        name: 'Phase B 90d Moving Avg Forecast',
        kind: 'forecast',
        interval: 'month',
        favorite: true,
        chartType: 'line',
        showChart: true,
        startDate: '2026-04-15',
        endDate: '2026-07-14',
        includeForecast: true,
        includeSchedules: false,
        includeActuals: true,
        includeMovingAverage: true,
        forecastHistoryDays: 60,
        filter: { dateFrom: '2026-04-15', dateTo: '2026-07-14' },
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-report',
      report: {
        id: 'R000102',
        name: 'Phase B Tax Transactions by Payee',
        kind: 'tax-transactions',
        interval: 'none',
        favorite: true,
        groupBy: 'payee',
        startDate: '2026-01-01',
        endDate: '2026-04-15',
        filter: { dateFrom: '2026-01-01', dateTo: '2026-04-15' },
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-report',
      report: {
        id: 'R000103',
        name: 'Phase B Cash Flow Liquidity',
        kind: 'cash-flow',
        interval: 'none',
        favorite: false,
        startDate: '2026-01-02',
        endDate: '2026-04-15',
        filter: { dateFrom: '2026-01-02', dateTo: '2026-04-15' },
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-report',
      report: {
        id: 'R000104',
        name: 'Phase B Investment Performance',
        kind: 'investment-performance',
        interval: 'none',
        favorite: true,
        investmentGroupBy: 'security-type',
        startDate: '2026-01-01',
        endDate: '2026-04-15',
        filter: { dateFrom: '2026-01-01', dateTo: '2026-04-15' },
      },
    });

    // Encode to gzipped .kmy and decode back
    const kmyBytes = await encodeKmyBytes(s, { compress: true });
    const decoded = await decodeKmyBytes(kmyBytes);
    const rs = decoded.state;
    const xml = decoded.xmlText;

    // Verify passthrough blocks & custom KVPs preserved
    expect(rs.fileMeta.passthroughBlocks).toHaveLength(1);
    expect(xml).toContain('<COSTCENTERS count="1">');
    expect(rs.fileMeta.kmyMeta?.kvp?.['custom-file-kvp']).toBe('keep-file');
    expect(rs.accounts['A000001']?.kmyMeta?.kvp?.['custom-acct-kvp']).toBe('keep-acct');
    expect(rs.accounts['A000023']?.kmyMeta?.kvp?.['custom-tax-cat-kvp']).toBe('keep-cat');
    expect(rs.payees['P000005']?.kmyMeta?.kvp?.['custom-payee-kvp']).toBe('keep-payee');
    expect(rs.tags['G000002']?.kmyMeta?.kvp?.['custom-tag-kvp']).toBe('keep-tag');

    // Verify Phase A structures
    expect(rs.accounts['A000001']?.balanceLimits).toEqual({
      minBalanceEarly: { num: 1200n, denom: 1n },
      minBalanceAbsolute: { num: 300n, denom: 1n },
    });
    expect(rs.accounts['A000008']?.balanceLimits).toEqual({
      maxCreditEarly: { num: 3500n, denom: 1n },
      maxCreditAbsolute: { num: 5000n, denom: 1n },
    });
    expect(rs.tags['G000002']?.closed).toBe(true);
    expect(Object.keys(rs.transactionTemplates ?? {})).toEqual(['TMPL000001']);

    expect(isTransactionImportPending(rs.transactions['T000000000000000201'])).toBe(true);
    expect(rs.transactions['T000000000000000201']?.kmyMeta?.kvp?.['custom-tx-kvp']).toBe(
      'keep-pending',
    );
    expect(isTransactionMatchedImport(rs.transactions['T000000000000000202'])).toBe(true);
    expect(readMatchedImportRecords(rs.transactions['T000000000000000202'])).toHaveLength(1);
    expect(isTransactionVoided(rs, rs.transactions['T000000000000000204'])).toBe(true);
    expect(isTransactionVoided(rs, rs.transactions['T000000000000000205'])).toBe(true);
    const reversalB = Object.values(rs.transactions).find(
      (tx) =>
        isVoidReversalTransaction(tx) &&
        tx.kmyMeta?.kvp?.[KVP_VOID_OF] === rs.transactions['T000000000000000205'].uuid,
    );
    expect(reversalB).toBeDefined();

    // Verify Phase B structures & XML attributes/KVPs
    expect(rs.accounts['A000020']?.taxRelated).toBe(true);
    expect(rs.accounts['A000023']?.taxRelated).toBe(true);
    expect(xml).toContain('key="Tax" value="Yes"');

    expect(rs.payees['P000005']?.linkRule).toEqual({
      pattern: 'INV-(\\d+)',
      urlTemplate: 'https://billing.example.com/invoices/{1}',
    });
    expect(xml).toContain('key="te-link-pattern"');
    expect(xml).toContain('key="te-link-url"');

    const repForecast = rs.reports['R000101'];
    expect(repForecast?.kind).toBe('forecast');
    expect(repForecast?.includeForecast).toBe(true);
    expect(repForecast?.includeSchedules).toBe(false);
    expect(repForecast?.includeActuals).toBe(true);
    expect(repForecast?.includeMovingAverage).toBe(true);
    expect(repForecast?.forecastHistoryDays).toBe(60);
    expect(xml).toContain('includesforecast="1"');
    expect(xml).toContain('includeschedules="0"');
    expect(xml).toContain('includesactuals="1"');
    expect(xml).toContain('includesmovingaverage="1"');
    expect(xml).toContain('te-forecast-history-days="60"');

    const repTax = rs.reports['R000102'];
    expect(repTax?.kind).toBe('tax-transactions');
    expect(repTax?.groupBy).toBe('payee');
    expect(xml).toContain('tax="1"');

    const repCf = rs.reports['R000103'];
    expect(repCf?.kind).toBe('cash-flow');
    expect(xml).toContain('rowtype="cashflow"');

    const repInv = rs.reports['R000104'];
    expect(repInv?.kind).toBe('investment-performance');
    expect(repInv?.investmentGroupBy).toBe('security-type');
    expect(xml).toContain('rowtype="performancetype"');

    // Second-pass XML serialization must produce 0 AST diffs
    expect(
      diffXmlElements(
        parseXmlDocument(xml).root,
        parseXmlDocument(serializeLedgerToKmyXml(rs)).root,
      ),
    ).toEqual([]);

    // Clean removal of all Phase A + Phase B optional extensions
    let cleaned = rs;
    cleaned = applyLedgerCommand(cleaned, {
      type: 'accept-imported-transactions',
      transactionIds: ['T000000000000000201'],
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000202',
      accountId: 'A000001',
    });
    const splitOutImp = Object.values(cleaned.transactions).find((tx) =>
      tx.splits.some((sp) => sp.bankId === 'FIT-PB-MATCH'),
    )!;
    cleaned = applyLedgerCommand(cleaned, {
      type: 'accept-imported-transactions',
      transactionIds: [splitOutImp.id],
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000204',
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'unvoid-transaction',
      transactionId: reversalB!.id,
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'delete-transaction-template',
      templateId: 'TMPL000001',
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-account',
      account: { ...cleaned.accounts['A000001'], balanceLimits: undefined },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-account',
      account: { ...cleaned.accounts['A000008'], balanceLimits: undefined },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-account',
      account: { ...cleaned.accounts['A000020'], taxRelated: false },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-account',
      account: { ...cleaned.accounts['A000023'], taxRelated: false },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-payee',
      payee: { ...cleaned.payees['P000005'], linkRule: undefined },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-tag',
      tag: { ...cleaned.tags['G000002'], closed: false },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'delete-tag',
      tagId: 'G000004',
      reassignToTagId: 'G000001',
    });
    // Also clear forecastHistoryDays on R000101 first, verify attribute disappears, then delete reports
    cleaned = applyLedgerCommand(cleaned, {
      type: 'upsert-report',
      report: { ...cleaned.reports['R000101'], forecastHistoryDays: undefined },
    });
    const clearedForecastDecoded = await decodeKmyBytes(
      await encodeKmyBytes(cleaned, { compress: true }),
    );
    expect(clearedForecastDecoded.xmlText).not.toContain('te-forecast-history-days');
    expect(
      diffXmlElements(
        parseXmlDocument(clearedForecastDecoded.xmlText).root,
        parseXmlDocument(serializeLedgerToKmyXml(clearedForecastDecoded.state)).root,
      ),
    ).toEqual([]);

    for (const repId of ['R000101', 'R000102', 'R000103', 'R000104']) {
      cleaned = applyLedgerCommand(cleaned, { type: 'delete-report', reportId: repId });
    }

    const cleanedDecoded = await decodeKmyBytes(await encodeKmyBytes(cleaned, { compress: true }));
    const cs = cleanedDecoded.state;
    const cleanedXml = cleanedDecoded.xmlText;

    for (const key of [
      KVP_IMPORT_REVIEW,
      KVP_MATCHED_IMPORT,
      KVP_VOIDED,
      KVP_VOID_ORIG_SPLITS,
      KVP_VOID_ORIG_MEMO,
      KVP_VOID_OF,
      KVP_VOID_DATE,
      'te-tx-templates',
      'minBalanceEarly',
      'minBalanceAbsolute',
      'maxCreditEarly',
      'maxCreditAbsolute',
      'te-link-pattern',
      'te-link-url',
      'te-forecast-history-days',
      'key="Tax"',
    ]) {
      expect(cleanedXml).not.toContain(key);
    }

    // Untouched passthrough block & custom KVPs remain intact after cleanup
    expect(cs.fileMeta.passthroughBlocks).toHaveLength(1);
    expect(cleanedXml).toContain('<COSTCENTERS count="1">');
    expect(cs.fileMeta.kmyMeta?.kvp?.['custom-file-kvp']).toBe('keep-file');
    expect(cs.accounts['A000001']?.kmyMeta?.kvp?.['custom-acct-kvp']).toBe('keep-acct');
    expect(cs.accounts['A000023']?.kmyMeta?.kvp?.['custom-tax-cat-kvp']).toBe('keep-cat');
    expect(cs.accounts['A000023']?.taxRelated).toBeUndefined();
    expect(cs.payees['P000005']?.kmyMeta?.kvp?.['custom-payee-kvp']).toBe('keep-payee');
    expect(cs.payees['P000005']?.linkRule).toBeUndefined();
    expect(cs.tags['G000002']?.kmyMeta?.kvp?.['custom-tag-kvp']).toBe('keep-tag');
    expect(cs.tags['G000002']?.closed).toBe(false);
    expect(cs.tags['G000004']).toBeUndefined();
    expect(Object.keys(cs.reports)).toHaveLength(0);

    // Final second-pass XML serialization produces 0 XML AST diffs
    expect(
      diffXmlElements(
        parseXmlDocument(cleanedXml).root,
        parseXmlDocument(serializeLedgerToKmyXml(cs)).root,
      ),
    ).toEqual([]);
  });
});
