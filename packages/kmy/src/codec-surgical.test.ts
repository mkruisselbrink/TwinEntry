// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { applyLedgerCommand, rational, type ReportKind } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { createHouseholdDemoLedger } from './fixtures/demo-ledger.js';
import {
  SCHEDULE_OCCURRENCE_FROM_KMY,
  SCHEDULE_OCCURRENCE_TO_KMY,
  decodeKmyBytes,
  parseKmyXmlString,
  parseXmlDocument,
  serializeLedgerToKmyXml,
} from './index.js';
import { diffXmlElements } from './testing/diff.js';

describe('@twinentry/kmy surgical preservation, enum fidelity, determinism & error handling', () => {
  it('produces 100% deterministic demo ledgers and byte-identical XML fixed points without polluting kmyMeta.kvp', () => {
    const demoA = createHouseholdDemoLedger();
    const demoB = createHouseholdDemoLedger();
    const xmlA = serializeLedgerToKmyXml(demoA);
    const xmlB = serializeLedgerToKmyXml(demoB);
    expect(xmlA).toBe(xmlB);

    const reparsed = parseKmyXmlString(xmlA);
    // Verify zero internal __te_* keys leaked into any kmyMeta.kvp
    expect(reparsed.fileMeta.kmyMeta?.kvp?.['__te_xmlDeclaration']).toBeUndefined();
    expect(reparsed.fileMeta.kmyMeta?.kvp?.['__te_sectionOrder']).toBeUndefined();
    for (const acct of Object.values(reparsed.accounts)) {
      expect(acct.kmyMeta?.kvp?.['__te_subOrder']).toBeUndefined();
    }

    const xmlFixedPoint = serializeLedgerToKmyXml(reparsed);
    expect(xmlFixedPoint).toBe(xmlA);
  });

  it('preserves Payee email/reference, Currency rounding-method, frozen splits, unknown split actions, duplicate passthrough blocks, omitted DOCTYPE, and updates FILEINFO/USER', () => {
    const richXml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Leading prolog comment -->
<KMYMONEY-FILE>
 <FILEINFO>
  <CREATION_DATE date="2021-02-01"/>
  <LAST_MODIFIED_DATE date="2026-04-01"/>
  <VERSION id="1"/>
  <FIXVERSION id="5"/>
  <APPVERSION id="5.1.3"/>
 </FILEINFO>
 <USER email="old@example.invalid" name="Old Name">
  <ADDRESS street="" city="" state="" zip="" telephone=""/>
 </USER>
 <PAYEES count="1">
  <PAYEE id="P000001" name="Acme Billing" reference="CUST-90210" email="billing@acme.invalid" matchingenabled="0">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
 </PAYEES>
 <ACCOUNTS count="3">
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="9" id="AStd::Asset" name="Asset" description="">
   <SUBACCOUNTS>
    <SUBACCOUNT id="A000001"/>
   </SUBACCOUNTS>
  </ACCOUNT>
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="12" id="AStd::Income" name="Income" description="">
   <SUBACCOUNTS>
    <SUBACCOUNT id="A000002"/>
   </SUBACCOUNTS>
  </ACCOUNT>
  <ACCOUNT parentaccount="AStd::Asset" lastreconciled="" lastmodified="2026-04-01" institution="" number="" opened="2021-02-01" currency="USD" type="1" id="A000001" name="Checking" description=""/>
  <ACCOUNT parentaccount="AStd::Income" lastreconciled="" lastmodified="2026-04-01" institution="" number="" opened="2021-02-01" currency="USD" type="12" id="A000002" name="Interest" description=""/>
 </ACCOUNTS>
 <TRANSACTIONS count="2">
  <TRANSACTION postdate="2026-03-15" memo="Frozen bond coupon" id="T000000000000000001" commodity="USD" entrydate="2026-03-15">
   <SPLITS>
    <SPLIT payee="P000001" reconciledate="2026-03-31" shares="2500/100" action="IntIncome" bankid="" number="" reconcileflag="3" memo="Coupon" value="2500/100" id="S0001" account="A000001"/>
    <SPLIT payee="P000001" reconciledate="" shares="-2500/100" action="IntIncome" bankid="" number="" reconcileflag="0" memo="" value="-2500/100" id="S0002" account="A000002"/>
   </SPLITS>
  </TRANSACTION>
  <TRANSACTION postdate="2026-04-01" memo="Editable note" id="T000000000000000002" commodity="USD" entrydate="2026-04-01">
   <SPLITS>
    <SPLIT payee="P000001" reconciledate="" shares="10/1" action="" bankid="" number="" reconcileflag="0" memo="Old split memo" value="10/1" id="S0001" account="A000001"/>
    <SPLIT payee="P000001" reconciledate="" shares="-10/1" action="" bankid="" number="" reconcileflag="0" memo="" value="-10/1" id="S0002" account="A000002"/>
   </SPLITS>
  </TRANSACTION>
 </TRANSACTIONS>
 <KEYVALUEPAIRS>
  <PAIR key="kmm-baseCurrency" value="USD"/>
 </KEYVALUEPAIRS>
 <CURRENCIES count="1">
  <CURRENCY id="USD" name="US Dollar" symbol="$" type="3" rounding-method="5" saf="100" pp="4" scf="100"/>
 </CURRENCIES>
 <ONLINEJOBS count="1">
  <ONLINEJOB id="O000001"/>
 </ONLINEJOBS>
 <ONLINEJOBS count="1">
  <ONLINEJOB id="O000002"/>
 </ONLINEJOBS>
</KMYMONEY-FILE>
`.replace('<ACCOUNTS count="3">', '<ACCOUNTS count="4">');

    const state = parseKmyXmlString(richXml);
    expect(state.payees['P000001'].email).toBe('billing@acme.invalid');
    expect(state.payees['P000001'].reference).toBe('CUST-90210');
    expect(state.currencies['USD'].roundingMethod).toBe(5);
    expect(state.transactions['T000000000000000001'].splits[0].reconcileState).toBe('frozen');
    expect(state.transactions['T000000000000000001'].splits[0].action).toBe('interest-income');
    expect(state.fileMeta.passthroughBlocks).toHaveLength(2);

    // Unmodified round-trip: 0 AST diffs, no synthesized <!DOCTYPE>, no synthesized <TAGS count="0"/>, both <ONLINEJOBS> blocks preserved!
    const untouchedXml = serializeLedgerToKmyXml(state);
    expect(untouchedXml).not.toContain('<!DOCTYPE');
    expect(untouchedXml).not.toContain('<TAGS');
    expect(untouchedXml).toContain('<!-- Leading prolog comment -->');
    expect(
      diffXmlElements(parseXmlDocument(richXml).root, parseXmlDocument(untouchedXml).root),
    ).toEqual([]);

    // Surgical edit: modify ONLY T000000000000000002's memo, plus update fileMeta.lastModifiedDate & userName
    const tx2 = state.transactions['T000000000000000002'];
    let edited = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        ...tx2,
        memo: 'Updated note',
      },
    });
    edited = {
      ...edited,
      fileMeta: {
        ...edited.fileMeta,
        lastModifiedDate: '2026-04-15',
        userName: 'New Name',
      },
    };

    const surgicalXml = serializeLedgerToKmyXml(edited);
    const surgicalDiffs = diffXmlElements(
      parseXmlDocument(richXml).root,
      parseXmlDocument(surgicalXml).root,
    );
    expect(surgicalDiffs).toEqual([
      '/KMYMONEY-FILE/FILEINFO[0]/LAST_MODIFIED_DATE[1]@date: "2026-04-01" != "2026-04-15"',
      '/KMYMONEY-FILE/USER[1]@name: "Old Name" != "New Name"',
      '/KMYMONEY-FILE/TRANSACTIONS[4]/TRANSACTION[id=T000000000000000002]@memo: "Editable note" != "Updated note"',
    ]);
  });

  it('maps every ScheduleFrequency occurrence code cleanly to upstream eMyMoney::Schedule::Occurrence', () => {
    expect(SCHEDULE_OCCURRENCE_TO_KMY.yearly).toBe('16384');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['twice-yearly']).toBe('1024');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-other-year']).toBe('2048');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-four-months']).toBe('8192');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-half-month']).toBe('18');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-three-weeks']).toBe('20');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-thirty-days']).toBe('30');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-four-weeks']).toBe('64');
    expect(SCHEDULE_OCCURRENCE_TO_KMY['every-eight-weeks']).toBe('126');

    for (const [freq, code] of Object.entries(SCHEDULE_OCCURRENCE_TO_KMY)) {
      expect(SCHEDULE_OCCURRENCE_FROM_KMY[code]).toBe(freq);
    }
  });

  it('rejects corrupt gzip bytes, invalid XML character references, and non-numeric rational attributes cleanly', async () => {
    // Corrupt gzip header + garbage payload: must reject cleanly without unhandled rejections
    const corruptGzip = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff, 0xff]);
    await expect(decodeKmyBytes(corruptGzip)).rejects.toThrow();

    // Out-of-range character reference
    expect(() => parseXmlDocument('<KMYMONEY-FILE memo="&#xFFFFFF;"/>')).toThrow(SyntaxError);

    // Corrupt split rational value must throw SyntaxError rather than silently turning into 0/1
    const badRationalXml = `<?xml version="1.0" encoding="utf-8"?>
<KMYMONEY-FILE>
 <TRANSACTIONS count="1">
  <TRANSACTION id="T000000000000000001" postdate="2026-04-01" commodity="USD">
   <SPLITS>
    <SPLIT id="S0001" account="A000001" value="not-a-number" shares="10/1"/>
   </SPLITS>
  </TRANSACTION>
 </TRANSACTIONS>
</KMYMONEY-FILE>`;
    expect(() => parseKmyXmlString(badRationalXml)).toThrow(/Invalid rational attribute/);

    // Non-UTF-8 ISO-8859-1 XML declaration decodes Café cleanly
    const latin1Xml =
      '<?xml version="1.0" encoding="ISO-8859-1"?>\n<KMYMONEY-FILE>\n <PAYEES count="1">\n  <PAYEE id="P000001" name="Caf';
    const latin1Tail = '"/>\n </PAYEES>\n</KMYMONEY-FILE>\n';
    const latin1Bytes = new Uint8Array(latin1Xml.length + 1 + latin1Tail.length);
    for (let i = 0; i < latin1Xml.length; i++) latin1Bytes[i] = latin1Xml.charCodeAt(i);
    latin1Bytes[latin1Xml.length] = 0xe9; // 'é' in ISO-8859-1 (invalid standalone UTF-8 byte!)
    for (let i = 0; i < latin1Tail.length; i++) {
      latin1Bytes[latin1Xml.length + 1 + i] = latin1Tail.charCodeAt(i);
    }
    const decodedLatin1 = await decodeKmyBytes(latin1Bytes);
    expect(decodedLatin1.state.payees['P000001'].name).toBe('Café');
  });

  it('syncs reconciliationHistory and lastStatementBalance KVP on finish and removes them cleanly when deleting the last reconciliation', () => {
    const demo = createHouseholdDemoLedger();
    expect(demo.accounts['A000001'].reconciliationHistory).toEqual({
      '2026-03-31': rational(2093140, 100),
    });

    const xmlBefore = serializeLedgerToKmyXml(demo);
    expect(xmlBefore).toContain('key="reconciliationHistory" value="2026-03-31:104657/5"');

    // Parse back so kmyMeta.kvp holds the original reconciliationHistory + lastStatementBalance
    const parsed = parseKmyXmlString(xmlBefore);
    const afterDelete = applyLedgerCommand(parsed, {
      type: 'delete-latest-reconciliation',
      accountId: 'A000001',
    });
    const xmlAfterDelete = serializeLedgerToKmyXml(afterDelete);
    const reparsedAfterDelete = parseKmyXmlString(xmlAfterDelete);
    expect(reparsedAfterDelete.accounts['A000001'].lastReconciledDate).toBeUndefined();
    expect(reparsedAfterDelete.accounts['A000001'].reconciliationHistory).toBeUndefined();
    expect(
      reparsedAfterDelete.accounts['A000001'].kmyMeta?.kvp?.['reconciliationHistory'],
    ).toBeUndefined();
    expect(
      reparsedAfterDelete.accounts['A000001'].kmyMeta?.kvp?.['lastStatementBalance'],
    ).toBeUndefined();
  });

  it('round-trips all 15 SavedReportConfig kinds, <BUDGET> unreduced fractions, and KMyMoney 5.2 count-less sections', () => {
    const allKinds: readonly ReportKind[] = [
      'income-expense',
      'net-worth',
      'account-balances',
      'category-breakdown',
      'transactions',
      'tax-transactions',
      'cash-flow',
      'payee-summary',
      'tag-summary',
      'investment-worth',
      'investment-performance',
      'capital-gains',
      'budget-vs-actual',
      'reconciliation',
      'forecast',
    ];

    let state = createHouseholdDemoLedger();
    for (let i = 0; i < allKinds.length; i++) {
      const kind = allKinds[i];
      state = applyLedgerCommand(state, {
        type: 'upsert-report',
        report: {
          name: `Test Report ${kind}`,
          kind,
          interval: 'month',
          favorite: i % 2 === 0,
          chartType: kind === 'category-breakdown' ? 'pie' : 'bar',
          showChart: true,
          startDate: '2026-01-01',
          endDate: '2026-04-15',
          comment: `Round-trip check for ${kind}`,
          ...(kind === 'forecast'
            ? {
                includeForecast: true,
                includeSchedules: false,
                includeActuals: true,
                includeMovingAverage: true,
              }
            : {}),
        },
      });
    }

    const xml = serializeLedgerToKmyXml(state);
    const reparsed = parseKmyXmlString(xml);
    for (const kind of allKinds) {
      const found = Object.values(reparsed.reports).find((r) => r.name === `Test Report ${kind}`);
      expect(found, `Missing round-tripped report for kind "${kind}"`).toBeDefined();
      expect(found?.kind).toBe(kind);
      expect(found?.comment).toBe(`Round-trip check for ${kind}`);
      if (kind === 'forecast') {
        expect(found?.includeForecast).toBe(true);
        expect(found?.includeMovingAverage).toBe(true);
        expect(found?.includeSchedules).toBe(false);
        expect(found?.includeActuals).toBe(true);
      }
    }
    const xmlFixedPoint = serializeLedgerToKmyXml(reparsed);
    expect(
      diffXmlElements(parseXmlDocument(xml).root, parseXmlDocument(xmlFixedPoint).root),
    ).toEqual([]);

    // KMyMoney 5.2 lowercase count-less sections + <budget> with unreduced fraction (25000/100)
    const kmy52Xml = `<?xml version="1.0" encoding="utf-8"?>
<kmymoney-file>
 <fileinfo>
  <creation_date date="2026-01-01"/>
  <last_modified_date date="2026-04-15"/>
  <version id="1"/>
  <fixversion id="7"/>
  <appversion id="5.2.0"/>
 </fileinfo>
 <payees>
  <payee id="P000001" name="Local Market"/>
 </payees>
 <accounts>
  <account id="AStd::Asset" name="Asset" type="9" currency="USD" parentaccount="">
   <subaccounts><subaccount id="A000001"/></subaccounts>
  </account>
  <account id="AStd::Expense" name="Expense" type="13" currency="USD" parentaccount="">
   <subaccounts><subaccount id="A000002"/></subaccounts>
  </account>
  <account id="A000001" name="Checking" type="1" currency="USD" parentaccount="AStd::Asset"/>
  <account id="A000002" name="Groceries" type="13" currency="USD" parentaccount="AStd::Expense"/>
 </accounts>
 <transactions>
  <transaction id="T000000000000000001" postdate="2026-04-01" commodity="USD">
   <splits>
    <split id="S0001" account="A000001" payee="P000001" value="-5000/100" shares="-5000/100" reconcileflag="0"/>
    <split id="S0002" account="A000002" payee="P000001" value="5000/100" shares="5000/100" reconcileflag="0"/>
   </splits>
  </transaction>
 </transactions>
 <currencies>
  <currency id="USD" name="US Dollar" symbol="$" type="3" saf="100" pp="4" scf="100"/>
 </currencies>
 <budgets>
  <budget id="B000001" name="2026 Unreduced Budget" start="2026-01-01" version="2">
   <account id="A000002" budgetlevel="monthly" budgetsubaccounts="0">
    <period start="2026-01-01" amount="25000/100"/>
   </account>
  </budget>
 </budgets>
</kmymoney-file>`;

    const parsed52 = parseKmyXmlString(kmy52Xml);
    expect(parsed52.fileMeta.xmlDialect).toBe('kmy-5.2-lower');
    expect(parsed52.payees['P000001']?.name).toBe('Local Market');
    expect(parsed52.transactions['T000000000000000001']?.splits).toHaveLength(2);
    expect(parsed52.budgets['B000001']?.allocations['A000002']?.periods['2026-01-01']).toEqual(
      rational(250, 1),
    );
    const serialized52 = serializeLedgerToKmyXml(parsed52);
    expect(serialized52).toContain('<budgets>');
    expect(serialized52).not.toMatch(/\bcount=/);
    expect(serialized52).toContain('amount="25000/100"');
    const reparsed52 = parseKmyXmlString(serialized52);
    expect(reparsed52.budgets['B000001']?.allocations['A000002']?.periods['2026-01-01']).toEqual(
      rational(250, 1),
    );

    // Adding a newly populated section (first <tags>) to a 5.2 count-less file must stay count-less
    const withNewTag = applyLedgerCommand(reparsed52, {
      type: 'upsert-tag',
      tag: { name: 'Reimbursable', closed: false },
    });
    const serialized52WithTag = serializeLedgerToKmyXml(withNewTag);
    expect(serialized52WithTag).toContain('<tags>');
    expect(serialized52WithTag).not.toMatch(/\bcount=/);
  });
});
