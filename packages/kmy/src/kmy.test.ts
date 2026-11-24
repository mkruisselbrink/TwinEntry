// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { computeAccountBalances, formatDecimal } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  createHouseholdDemoLedger,
  decodeKmyBytes,
  diffXmlElements,
  encodeKmyBytes,
  isGzipBytes,
  parseKmyXmlString,
  parseXmlDocument,
  serializeLedgerToKmyXml,
} from './index.js';

const SAMPLE_KMY_51_XML = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE KMYMONEY-FILE>
<KMYMONEY-FILE>
 <FILEINFO>
  <CREATION_DATE date="2020-05-01"/>
  <LAST_MODIFIED_DATE date="2026-04-10"/>
  <VERSION id="1"/>
  <FIXVERSION id="5"/>
  <APPVERSION id="5.1.3-88a12b"/>
 </FILEINFO>
 <USER email="anon@example.invalid" name="Anon User">
  <ADDRESS street="123 Elm" city="Portland" state="OR" zip="97201" telephone=""/>
 </USER>
 <INSTITUTIONS count="1">
  <INSTITUTION id="I000001" name="First Mutual" manager="" sortcode="123456">
   <ADDRESS street="" city="Portland" zip="" telephone=""/>
   <ACCOUNTIDS>
    <ACCOUNTID id="A000001"/>
   </ACCOUNTIDS>
  </INSTITUTION>
 </INSTITUTIONS>
 <PAYEES count="1">
  <PAYEE id="P000001" name="Corner &amp; Bakery" reference="" email="" matchingenabled="1" matchkey="CORNER BAKERY">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
 </PAYEES>
 <COSTCENTERS count="1">
  <COSTCENTER id="C000001" name="Dept Alpha"/>
 </COSTCENTERS>
 <TAGS count="1">
  <TAG id="G000001" name="Weekend" closed="0" tagcolor="#10b981"/>
 </TAGS>
 <ACCOUNTS count="6">
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="9" id="AStd::Asset" name="Asset" description="">
   <SUBACCOUNTS>
    <SUBACCOUNT id="A000001"/>
   </SUBACCOUNTS>
  </ACCOUNT>
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="10" id="AStd::Liability" name="Liability" description=""/>
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="13" id="AStd::Expense" name="Expense" description="">
   <SUBACCOUNTS>
    <SUBACCOUNT id="A000002"/>
   </SUBACCOUNTS>
  </ACCOUNT>
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="12" id="AStd::Income" name="Income" description=""/>
  <ACCOUNT parentaccount="" lastreconciled="" lastmodified="" institution="" number="" opened="" currency="USD" type="16" id="AStd::Equity" name="Equity" description=""/>
  <ACCOUNT parentaccount="AStd::Asset" lastreconciled="2026-03-31" lastmodified="2026-04-01" institution="I000001" number="0042" opened="2020-05-01" currency="USD" type="1" id="A000001" name="Checking" description="Main">
   <KEYVALUEPAIRS>
    <PAIR key="PreferredAccount" value="Yes"/>
    <PAIR key="iban" value="US00TEST1234"/>
    <PAIR key="reconciliationHistory" value="2026-03-31:50000/100"/>
   </KEYVALUEPAIRS>
  </ACCOUNT>
  <ACCOUNT parentaccount="AStd::Expense" lastreconciled="" lastmodified="" institution="" number="" opened="2020-05-01" currency="USD" type="13" id="A000002" name="Dining" description=""/>
 </ACCOUNTS>
 <TRANSACTIONS count="1">
  <TRANSACTION postdate="2026-04-02" memo="Morning pastry" id="T000000000000000001" commodity="USD" entrydate="2026-04-02">
   <SPLITS>
    <SPLIT payee="P000001" reconciledate="" shares="-1250/100" action="" bankid="FIT-991" number="" reconcileflag="1" memo="Croissant" value="-1250/100" id="S0001" account="A000001">
     <TAG id="G000001"/>
     <KEYVALUEPAIRS>
      <PAIR key="kmm-match-split" value="S0001"/>
     </KEYVALUEPAIRS>
    </SPLIT>
    <SPLIT payee="P000001" reconciledate="" shares="1250/100" action="" bankid="" number="" reconcileflag="0" memo="" value="1250/100" id="S0002" account="A000002"/>
   </SPLITS>
  </TRANSACTION>
 </TRANSACTIONS>
 <KEYVALUEPAIRS>
  <PAIR key="kmm-baseCurrency" value="USD"/>
  <PAIR key="kmm-id" value="{c1931b11-0000-4000-8000-112233445566}"/>
 </KEYVALUEPAIRS>
 <SCHEDULES count="0"/>
 <SECURITIES count="0"/>
 <CURRENCIES count="1">
  <CURRENCY id="USD" name="US Dollar" symbol="$" type="3" rounding-method="0" saf="100" pp="4" scf="100"/>
 </CURRENCIES>
 <PRICES count="0"/>
 <REPORTS count="1">
  <REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>
 </REPORTS>
 <BUDGETS count="1">
  <BUDGET id="B000001" name="2026 Household" start="2026-01-01" version="2"/>
 </BUDGETS>
</KMYMONEY-FILE>
`;

describe('@twinentry/kmy lossless XML & gzip .kmy round-trip codec', () => {
  it('round-trips KMyMoney 5.1 XML preserving passthrough sections, KVPs, reports, and unreduced fractions', () => {
    // Fix ACCOUNTS count in fixture to match 7 accounts so diffXmlElements checks exact count parity
    const xmlFixed = SAMPLE_KMY_51_XML.replace('<ACCOUNTS count="6">', '<ACCOUNTS count="7">');
    const state = parseKmyXmlString(xmlFixed);
    expect(state.payees['P000001'].name).toBe('Corner & Bakery');
    expect(state.accounts['A000001'].favorite).toBe(true);
    expect(state.accounts['A000001'].kmyMeta?.kvp?.['iban']).toBe('US00TEST1234');
    expect(state.fileMeta.passthroughBlocks).toHaveLength(2); // COSTCENTERS + BUDGETS

    const reserialized = serializeLedgerToKmyXml(state);
    const origAst = parseXmlDocument(xmlFixed);
    const outAst = parseXmlDocument(reserialized);
    expect(diffXmlElements(origAst.root, outAst.root)).toEqual([]);
  });

  it('preserves KMyMoney 5.2 lowercase XML dialect on round-trip', () => {
    const lowerXml = SAMPLE_KMY_51_XML.replace('<ACCOUNTS count="6">', '<ACCOUNTS count="7">')
      .replace('<!DOCTYPE KMYMONEY-FILE>', '<!DOCTYPE kmymoney-file>')
      .replace(/<\/?([A-Z_-]+)(\s|>|\/)/g, (_m, tag: string, tail: string) =>
        _m.startsWith('</') ? `</${tag.toLowerCase()}${tail}` : `<${tag.toLowerCase()}${tail}`
      );
    const state = parseKmyXmlString(lowerXml);
    expect(state.fileMeta.xmlDialect).toBe('kmy-5.2-lower');

    const outXml = serializeLedgerToKmyXml(state);
    expect(outXml).toContain('<kmymoney-file>');
    expect(outXml).toContain('<!DOCTYPE kmymoney-file>');
    expect(diffXmlElements(parseXmlDocument(lowerXml).root, parseXmlDocument(outXml).root)).toEqual([]);
  });

  it('encodes and decodes gzipped .kmy binary files for the full Household Demo Ledger identically', async () => {
    const demo = createHouseholdDemoLedger();
    const beforeBalances = computeAccountBalances(demo, '2026-04-15');

    const kmyBytes = await encodeKmyBytes(demo, { compress: true });
    expect(isGzipBytes(kmyBytes)).toBe(true);

    const decoded = await decodeKmyBytes(kmyBytes);
    expect(decoded.wasCompressed).toBe(true);

    const afterBalances = computeAccountBalances(decoded.state, '2026-04-15');
    expect(formatDecimal(afterBalances.netWorth, 2)).toBe(
      formatDecimal(beforeBalances.netWorth, 2)
    );
    expect(formatDecimal(afterBalances.totalAssets, 2)).toBe(
      formatDecimal(beforeBalances.totalAssets, 2)
    );
    expect(formatDecimal(afterBalances.totalLiabilities, 2)).toBe(
      formatDecimal(beforeBalances.totalLiabilities, 2)
    );

    // Second pass XML round-trip must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(decoded.state);
    expect(
      diffXmlElements(
        parseXmlDocument(decoded.xmlText).root,
        parseXmlDocument(secondXml).root
      )
    ).toEqual([]);
  });
});
