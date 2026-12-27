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

describe('M3 integrated lossless .kmy round-trip & cleanup', () => {
  it('round-trips all Phase A / M3 KVPs & structures simultaneously with 0 AST diffs and cleans up cleanly', async () => {
    // Seed a base demo ledger with an untouched passthrough block (<COSTCENTERS>) and custom KVPs
    const demoXml = serializeLedgerToKmyXml(createHouseholdDemoLedger()).replace(
      '</KMYMONEY-FILE>',
      ` <COSTCENTERS count="1">
  <COSTCENTER id="C000001" name="Dept Alpha"/>
 </COSTCENTERS>
</KMYMONEY-FILE>`,
    );
    let s = parseKmyXmlString(demoXml);

    // Custom untouched KVPs at file, account, and transaction levels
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
            minBalanceEarly: parseRational('1000/1'),
            minBalanceAbsolute: parseRational('250/1'),
          },
        },
        A000008: {
          ...s.accounts['A000008'],
          balanceLimits: {
            maxCreditEarly: parseRational('3500/1'),
            maxCreditAbsolute: parseRational('5000/1'),
          },
        },
      },
    };

    // 1. Tag.closed = true on G000002 (Europe Trip) + extra temp tag G000004 for reassign/delete
    s = applyLedgerCommand(s, {
      type: 'upsert-tag',
      tag: { ...s.tags['G000002'], closed: true },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-tag',
      tag: { id: 'G000004', name: 'M3 Temp Tag', color: '#9333ea', closed: false },
    });

    // 2. Pending imported tx (te-import-review)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000101',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'Pending Bank Entry',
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
            bankId: 'FIT-M3-PEND',
            value: parseRational('-18.25'),
            shares: parseRational('-18.25'),
          },
          {
            id: 'S0002',
            accountId: 'A000026',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('18.25'),
            shares: parseRational('18.25'),
          },
        ],
      },
    });

    // 3. Hand-entered multi-split tx + imported tx -> manual-match-transactions (te-matched-import + te-import-review)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000102',
        postDate: '2026-04-04',
        commodity: 'USD',
        memo: 'Hand Multi-Split Run',
        kmyMeta: { kvp: { 'custom-tx-kvp': 'keep-matched' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: ['G000004'],
            reconcileState: 'not-reconciled',
            value: parseRational('-95.50'),
            shares: parseRational('-95.50'),
            memo: 'Co-op split run',
          },
          {
            id: 'S0002',
            accountId: 'A000025',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('70.00'),
            shares: parseRational('70.00'),
          },
          {
            id: 'S0003',
            accountId: 'A000028',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('25.50'),
            shares: parseRational('25.50'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000103',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'CO-OP MARKET #9',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-M3-MATCH',
            number: '204',
            value: parseRational('-95.50'),
            shares: parseRational('-95.50'),
          },
          {
            id: 'S0002',
            accountId: 'A000025',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('95.50'),
            shares: parseRational('95.50'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T000000000000000102', 'T000000000000000103'],
    });

    // 4. Path A in-place voided tx (te-voided, te-void-orig-splits, te-void-orig-memo, te-void-date)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000104',
        postDate: '2026-04-10',
        commodity: 'USD',
        memo: 'Uncleared check #888',
        kmyMeta: { kvp: { 'custom-tx-kvp': 'keep-void-a' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            number: '888',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-55.00'),
            shares: parseRational('-55.00'),
            memo: 'Uncleared check #888',
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('55.00'),
            shares: parseRational('55.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000104',
      voidDate: '2026-04-15',
    });

    // 5. Path B linked void-reversal tx (te-void-of, te-void-date) on a reconciled tx
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000105',
        postDate: '2026-03-20',
        commodity: 'USD',
        memo: 'Reconciled Check #501',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            number: '501',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational('-125.00'),
            shares: parseRational('-125.00'),
            memo: 'Reconciled Check #501',
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('125.00'),
            shares: parseRational('125.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000105',
      voidDate: '2026-04-15',
    });

    // 6. Memorized transaction template (te-tx-templates)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction-template',
      template: {
        id: 'TMPL000001',
        name: 'Weekly Co-op Split',
        defaultAccountId: 'A000001',
        commodity: 'USD',
        memo: 'Co-op template',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: ['G000001'],
            value: parseRational('-95.50'),
            shares: parseRational('-95.50'),
          },
          {
            accountId: 'A000025',
            tagIds: [],
            value: parseRational('70.00'),
            shares: parseRational('70.00'),
          },
          {
            accountId: 'A000028',
            tagIds: [],
            value: parseRational('25.50'),
            shares: parseRational('25.50'),
          },
        ],
      },
    });

    // Encode to gzipped .kmy and decode back
    const kmyBytes = await encodeKmyBytes(s, { compress: true });
    const decoded = await decodeKmyBytes(kmyBytes);
    const rs = decoded.state;

    // Verify all M3 KVPs & structures survived gzip .kmy round-trip
    expect(rs.fileMeta.passthroughBlocks).toHaveLength(1);
    expect(rs.fileMeta.kmyMeta?.kvp?.['custom-file-kvp']).toBe('keep-file');
    expect(rs.accounts['A000001']?.kmyMeta?.kvp?.['custom-acct-kvp']).toBe('keep-acct');
    expect(rs.accounts['A000001']?.balanceLimits).toEqual({
      minBalanceEarly: { num: 1000n, denom: 1n },
      minBalanceAbsolute: { num: 250n, denom: 1n },
    });
    expect(rs.accounts['A000008']?.balanceLimits).toEqual({
      maxCreditEarly: { num: 3500n, denom: 1n },
      maxCreditAbsolute: { num: 5000n, denom: 1n },
    });
    expect(rs.tags['G000002']?.closed).toBe(true);
    expect(Object.keys(rs.transactionTemplates ?? {})).toEqual(['TMPL000001']);
    expect(rs.transactionTemplates?.['TMPL000001']?.splits).toHaveLength(3);

    const pendTx = rs.transactions['T000000000000000101'];
    expect(isTransactionImportPending(pendTx)).toBe(true);
    expect(pendTx.kmyMeta?.kvp?.['custom-tx-kvp']).toBe('keep-pending');

    const matchTx = rs.transactions['T000000000000000102'];
    expect(isTransactionImportPending(matchTx)).toBe(true);
    expect(isTransactionMatchedImport(matchTx)).toBe(true);
    expect(readMatchedImportRecords(matchTx)).toHaveLength(1);
    expect(matchTx.kmyMeta?.kvp?.['custom-tx-kvp']).toBe('keep-matched');

    const voidATx = rs.transactions['T000000000000000104'];
    expect(isTransactionVoided(rs, voidATx)).toBe(true);
    expect(voidATx.kmyMeta?.kvp?.[KVP_VOIDED]).toBe('yes');
    expect(voidATx.kmyMeta?.kvp?.[KVP_VOID_ORIG_SPLITS]).toBeDefined();
    expect(voidATx.kmyMeta?.kvp?.[KVP_VOID_ORIG_MEMO]).toBe('Uncleared check #888');
    expect(voidATx.kmyMeta?.kvp?.[KVP_VOID_DATE]).toBe('2026-04-15');
    expect(voidATx.kmyMeta?.kvp?.['custom-tx-kvp']).toBe('keep-void-a');

    const voidOrigB = rs.transactions['T000000000000000105'];
    expect(isTransactionVoided(rs, voidOrigB)).toBe(true);
    const reversalB = Object.values(rs.transactions).find(
      (tx) => isVoidReversalTransaction(tx) && tx.kmyMeta?.kvp?.[KVP_VOID_OF] === voidOrigB.uuid,
    );
    expect(reversalB).toBeDefined();
    expect(reversalB!.kmyMeta?.kvp?.[KVP_VOID_DATE]).toBe('2026-04-15');

    // Second-pass XML serialization must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(rs);
    expect(
      diffXmlElements(parseXmlDocument(decoded.xmlText).root, parseXmlDocument(secondXml).root),
    ).toEqual([]);

    // Clean removal verification across all M3 features
    let cleaned = rs;
    cleaned = applyLedgerCommand(cleaned, {
      type: 'accept-imported-transactions',
      transactionIds: ['T000000000000000101'],
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000102',
      accountId: 'A000001',
    });
    // Accept the newly split-out imported tx so zero te-import-review remains
    const splitOutImp = Object.values(cleaned.transactions).find((tx) =>
      tx.splits.some((sp) => sp.bankId === 'FIT-M3-MATCH'),
    )!;
    cleaned = applyLedgerCommand(cleaned, {
      type: 'accept-imported-transactions',
      transactionIds: [splitOutImp.id],
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000104',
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
      type: 'upsert-tag',
      tag: { ...cleaned.tags['G000002'], closed: false },
    });
    cleaned = applyLedgerCommand(cleaned, {
      type: 'delete-tag',
      tagId: 'G000004',
      reassignToTagId: 'G000001',
    });

    const cleanedDecoded = await decodeKmyBytes(await encodeKmyBytes(cleaned, { compress: true }));
    const cs = cleanedDecoded.state;
    const cleanedXml = cleanedDecoded.xmlText;

    // All temporary M3 KVPs are cleanly removed while passthrough & custom KVPs remain intact
    for (const kvpKey of [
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
    ]) {
      expect(cleanedXml).not.toContain(kvpKey);
    }
    expect(cs.fileMeta.passthroughBlocks).toHaveLength(1);
    expect(cs.fileMeta.kmyMeta?.kvp?.['custom-file-kvp']).toBe('keep-file');
    expect(cs.accounts['A000001']?.kmyMeta?.kvp?.['custom-acct-kvp']).toBe('keep-acct');
    expect(cs.transactions['T000000000000000101']?.kmyMeta?.kvp?.['custom-tx-kvp']).toBe(
      'keep-pending',
    );
    expect(cs.transactions['T000000000000000102']?.kmyMeta?.kvp?.['custom-tx-kvp']).toBe(
      'keep-matched',
    );
    expect(cs.transactions['T000000000000000104']?.kmyMeta?.kvp?.['custom-tx-kvp']).toBe(
      'keep-void-a',
    );
    expect(cs.transactions['T000000000000000104']?.splits[0]?.value).toEqual({
      num: -55n,
      denom: 1n,
    });
    expect(cs.transactions['T000000000000000102']?.splits[0]?.tagIds).toContain('G000001');
    expect(cs.tags['G000004']).toBeUndefined();
    expect(cs.tags['G000002']?.closed).toBe(false);

    // Final second-pass XML serialization must produce 0 AST diffs
    expect(
      diffXmlElements(
        parseXmlDocument(cleanedXml).root,
        parseXmlDocument(serializeLedgerToKmyXml(cs)).root,
      ),
    ).toEqual([]);
  });
});
