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
  ZERO_RATIONAL,
  applyLedgerCommand,
  checkLedgerConsistency,
  computeAccountBalances,
  formatDecimal,
  getUpcomingScheduleOccurrences,
  isTransactionImportPending,
  isTransactionMatchedImport,
  isTransactionVoided,
  isVoidReversalTransaction,
  matchPayeeForImportedText,
  normalizeAndApplyLedgerCommand,
  parseRational,
  readMatchedImportRecords,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { DEMO_REFERENCE_DATE, createHouseholdDemoLedger } from './fixtures/demo-ledger.js';
import {
  decodeKmyBytes,
  encodeKmyBytes,
  hydrateSavedReportConfig,
  isGzipBytes,
  parseKmyXmlString,
  parseXmlDocument,
  serializeLedgerToKmyXml,
} from './index.js';
import { diffXmlElements } from './testing/diff.js';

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
    expect(state.fileMeta.passthroughBlocks).toHaveLength(1); // COSTCENTERS only (BUDGETS is now first-class)
    expect(state.budgets['B000001']?.name).toBe('2026 Household');
    expect(state.budgets['B000001']?.startDate).toBe('2026-01-01');

    const reserialized = serializeLedgerToKmyXml(state);
    const origAst = parseXmlDocument(xmlFixed);
    const outAst = parseXmlDocument(reserialized);
    expect(diffXmlElements(origAst.root, outAst.root)).toEqual([]);
  });

  it('preserves KMyMoney 5.2 lowercase XML dialect on round-trip', () => {
    const lowerXml = SAMPLE_KMY_51_XML.replace('<ACCOUNTS count="6">', '<ACCOUNTS count="7">')
      .replace('<!DOCTYPE KMYMONEY-FILE>', '<!DOCTYPE kmymoney-file>')
      .replace(/<\/?([A-Z_-]+)(\s|>|\/)/g, (_m, tag: string, tail: string) =>
        _m.startsWith('</') ? `</${tag.toLowerCase()}${tail}` : `<${tag.toLowerCase()}${tail}`,
      );
    const state = parseKmyXmlString(lowerXml);
    expect(state.fileMeta.xmlDialect).toBe('kmy-5.2-lower');

    const outXml = serializeLedgerToKmyXml(state);
    expect(outXml).toContain('<kmymoney-file>');
    expect(outXml).toContain('<!DOCTYPE kmymoney-file>');
    expect(diffXmlElements(parseXmlDocument(lowerXml).root, parseXmlDocument(outXml).root)).toEqual(
      [],
    );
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
      formatDecimal(beforeBalances.netWorth, 2),
    );
    expect(formatDecimal(afterBalances.totalAssets, 2)).toBe(
      formatDecimal(beforeBalances.totalAssets, 2),
    );
    expect(formatDecimal(afterBalances.totalLiabilities, 2)).toBe(
      formatDecimal(beforeBalances.totalLiabilities, 2),
    );

    // Second pass XML round-trip must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(decoded.state);
    expect(
      diffXmlElements(parseXmlDocument(decoded.xmlText).root, parseXmlDocument(secondXml).root),
    ).toEqual([]);
  });

  it('marks Once schedules with lastPayment, empty-postdate schedules, and past-endDate schedules as finished', () => {
    const withSchedules = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<SCHEDULES count="0"/>',
      `<SCHEDULES count="3">
  <SCHEDULED_TX id="SCH000092" paymentType="8" weekendOption="2" fixed="0" name="Supplemental Property Tax 1a" occurenceMultiplier="1" autoEnter="0" type="1" startDate="2018-01-24" occurence="1" lastDayInMonth="0" lastPayment="2018-01-10" endDate="">
   <PAYMENTS/>
   <TRANSACTION id="" entrydate="" commodity="USD" postdate="2018-01-24" memo="">
    <SPLITS>
     <SPLIT id="S0001" reconcileflag="0" shares="-10438/25" price="1/1" payee="P000001" reconciledate="" number="" action="" value="-10438/25" account="A000001" bankid="" memo=""/>
     <SPLIT id="S0002" reconcileflag="0" shares="10438/25" price="1/1" payee="" reconciledate="" number="" action="" value="10438/25" account="A000002" bankid="" memo=""/>
    </SPLITS>
   </TRANSACTION>
  </SCHEDULED_TX>
  <SCHEDULED_TX id="SCH000022" paymentType="8" weekendOption="2" fixed="0" name="One-Time Empty Postdate" occurenceMultiplier="1" autoEnter="0" type="1" startDate="2014-11-05" occurence="1" lastDayInMonth="0" lastPayment="2021-04-26" endDate="">
   <PAYMENTS/>
   <TRANSACTION id="" entrydate="" commodity="USD" postdate="" memo="">
    <SPLITS>
     <SPLIT id="S0001" reconcileflag="0" shares="-50/1" price="1/1" payee="P000001" reconciledate="" number="" action="" value="-50/1" account="A000001" bankid="" memo=""/>
     <SPLIT id="S0002" reconcileflag="0" shares="50/1" price="1/1" payee="" reconciledate="" number="" action="" value="50/1" account="A000002" bankid="" memo=""/>
    </SPLITS>
   </TRANSACTION>
  </SCHEDULED_TX>
  <SCHEDULED_TX id="SCH000007" paymentType="8" weekendOption="2" fixed="1" name="Ended Monthly" occurenceMultiplier="1" autoEnter="0" type="2" startDate="2017-04-10" occurence="32" lastDayInMonth="0" lastPayment="2017-03-08" endDate="2017-03-10">
   <PAYMENTS/>
   <TRANSACTION id="" entrydate="" commodity="USD" postdate="2017-04-10" memo="">
    <SPLITS>
     <SPLIT id="S0001" reconcileflag="0" shares="100/1" price="1/1" payee="P000001" reconciledate="" number="" action="" value="100/1" account="A000001" bankid="" memo=""/>
     <SPLIT id="S0002" reconcileflag="0" shares="-100/1" price="1/1" payee="" reconciledate="" number="" action="" value="-100/1" account="A000002" bankid="" memo=""/>
    </SPLITS>
   </TRANSACTION>
  </SCHEDULED_TX>
 </SCHEDULES>`,
    );

    const parsed = parseKmyXmlString(withSchedules);
    expect(parsed.schedules['SCH000092'].finished).toBe(true);
    expect(parsed.schedules['SCH000022'].finished).toBe(true);
    expect(parsed.schedules['SCH000007'].finished).toBe(true);
    expect(getUpcomingScheduleOccurrences(parsed, '2026-11-24', 30)).toEqual([]);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(withSchedules).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);
  });

  it('round-trips variable-rate ir-YYYY-MM-DD history, final-payment balloon, and interest-calculation KVPs', () => {
    const withLoan = SAMPLE_KMY_51_XML.replace(
      '</ACCOUNTS>',
      `  <ACCOUNT currency="USD" description="" id="A000099" institution="" name="ARM Mortgage" number="" opened="2024-01-01" parentaccount="AStd::Liability" type="5">
   <KEYVALUEPAIRS>
    <PAIR key="compounding" value="12"/>
    <PAIR key="final-payment" value="50000/1"/>
    <PAIR key="fixed-interest" value="no"/>
    <PAIR key="interest-account" value="A000002"/>
    <PAIR key="interest-calculation" value="1"/>
    <PAIR key="ir-2024-01-01" value="5/1"/>
    <PAIR key="ir-2026-01-01" value="11/2"/>
    <PAIR key="periodic-payment" value="121664/100"/>
    <PAIR key="term" value="60"/>
   </KEYVALUEPAIRS>
  </ACCOUNT>
 </ACCOUNTS>`,
    );

    const parsed = parseKmyXmlString(withLoan);
    const loan = parsed.accounts['A000099']?.loan;
    expect(loan).toBeDefined();
    expect(loan!.interestRateType).toBe('variable');
    expect(loan!.interestCalculation).toBe('payment-due');
    expect(loan!.finalPayment?.num).toBe(50000n);
    expect(Object.keys(loan!.interestRateHistory ?? {})).toEqual(['2024-01-01', '2026-01-01']);

    const reserialized = serializeLedgerToKmyXml(parsed);
    const reparsed = parseKmyXmlString(reserialized);
    expect(Object.keys(reparsed.accounts['A000099']?.loan?.interestRateHistory ?? {})).toEqual([
      '2024-01-01',
      '2026-01-01',
    ]);
    expect(reparsed.accounts['A000099']?.loan?.finalPayment?.num).toBe(50000n);
    expect(reparsed.accounts['A000099']?.loan?.interestCalculation).toBe('payment-due');
  });

  it('round-trips <BUDGETS> with monthly, yearly, monthbymonth, and budgetsubaccounts allocations', () => {
    const withFullBudget = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<BUDGET id="B000001" name="2026 Household" start="2026-01-01" version="2"/>',
      `<BUDGET id="B000001" name="FY 2026-27 PTA" start="2026-07-01" version="2">
   <ACCOUNT id="A000002" budgetlevel="monthbymonth" budgetsubaccounts="1">
    <PERIOD amount="250/1" start="2026-07-01"/>
    <PERIOD amount="400/1" start="2026-08-01"/>
   </ACCOUNT>
  </BUDGET>`,
    );

    const parsed = parseKmyXmlString(withFullBudget);
    const budget = parsed.budgets['B000001'];
    expect(budget).toBeDefined();
    expect(budget.name).toBe('FY 2026-27 PTA');
    expect(budget.startDate).toBe('2026-07-01');
    expect(budget.allocations['A000002']?.level).toBe('month-by-month');
    expect(budget.allocations['A000002']?.includeSubaccounts).toBe(true);
    expect(budget.allocations['A000002']?.periods['2026-08-01']?.num).toBe(400n);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(withFullBudget).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);
  });

  it('round-trips <REPORTS> with KMyMoney filter child elements and layout attributes', () => {
    const withFilteredReport = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
      `<REPORT id="R000001" name="Dining Audit" group="Transactions" type="querytable 1.15" comment="Q2 check" favorite="1" rowtype="account" detail="all" charttype="none" chartbydefault="0" convertcurrency="1">
   <TEXT pattern="pastry" casesensitive="1"/>
   <TYPE type="payments"/>
   <STATE state="cleared"/>
   <VALIDITY validity="valid"/>
   <AMOUNT from="5/1" to="50/1"/>
   <PAYEE id="P000001"/>
   <TAG id="G000001"/>
   <ACCOUNTGROUP group="expense"/>
   <ACCOUNT id="A000001"/>
   <CATEGORY id="A000002"/>
   <DATES from="2026-04-01" to="2026-06-30"/>
  </REPORT>`,
    );

    const parsed = parseKmyXmlString(withFilteredReport);
    const rep = parsed.reports['R000001'];
    expect(rep).toBeDefined();
    expect(rep.kind).toBe('transactions');
    expect(rep.favorite).toBe(true);
    expect(rep.groupBy).toBe('account');
    expect(rep.detailLevel).toBe('all');
    expect(rep.chartType).toBe('none');
    expect(rep.showChart).toBe(false);
    expect(rep.convertCurrency).toBe(true);
    expect(rep.filter?.dateFrom).toBe('2026-04-01');
    expect(rep.filter?.dateTo).toBe('2026-06-30');
    expect(rep.filter?.accountIds).toEqual(['A000001']);
    expect(rep.filter?.accountGroups).toEqual(['expense']);
    expect(rep.filter?.categoryIds).toEqual(['A000002']);
    expect(rep.filter?.validity).toBe('valid');
    expect(rep.filter?.payeeIds).toEqual(['P000001']);
    expect(rep.filter?.tagIds).toEqual(['G000001']);
    expect(rep.filter?.text).toBe('pastry');
    expect(rep.filter?.textCaseSensitive).toBe(true);
    expect(rep.filter?.minAmount?.num).toBe(5n);
    expect(rep.filter?.maxAmount?.num).toBe(50n);
    expect(rep.filter?.reconcileStates).toEqual(['cleared']);
    expect(rep.filter?.transactionTypes).toEqual(['payment']);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(
        parseXmlDocument(withFilteredReport).root,
        parseXmlDocument(reserialized).root,
      ),
    ).toEqual([]);
  });

  it('parses versioned KMyMoney type="querytable 1.15" and datelock attributes', () => {
    const withVersionedReport = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
      `<REPORT id="R000001" name="Last Year Dining" group="Transactions" type="querytable 1.15" datelock="lastyear" rowtype="topcategory" favorite="0">
   <CATEGORY id="A000002"/>
  </REPORT>`,
    );

    const parsed = parseKmyXmlString(withVersionedReport);
    const rep = parsed.reports['R000001'];
    expect(rep.kind).toBe('transactions');
    expect(rep.dateLock).toBe('lastyear');
    expect(rep.groupBy).toBe('category');
    expect(rep.favorite).toBe(false);
    expect(rep.filter?.categoryIds).toEqual(['A000002']);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(
        parseXmlDocument(withVersionedReport).root,
        parseXmlDocument(reserialized).root,
      ),
    ).toEqual([]);
  });

  it('parses KMyMoney Expense Pie Chart pivottable with ACCOUNTGROUP, columntype, and includestransfers', () => {
    const withPieReport = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
      `<REPORT id="R000001" name="Expenses Pie Chart" group="Income and Expenses" type="pivottable 1.16" datelock="currentFiscalYear" rowtype="expenseincome" columntype="quarters" charttype="pie" chartbydefault="1" includestransfers="0">
   <ACCOUNTGROUP group="expense"/>
  </REPORT>`,
    );

    const parsed = parseKmyXmlString(withPieReport);
    const rep = parsed.reports['R000001'];
    expect(rep.kind).toBe('category-breakdown');
    expect(rep.chartType).toBe('pie');
    expect(rep.showChart).toBe(true);
    expect(rep.interval).toBe('quarter');
    expect(rep.dateLock).toBe('currentFiscalYear');
    expect(rep.filter?.accountGroups).toEqual(['expense']);
    expect(rep.filter?.includeTransfers).toBe(false);
  });

  it('routes KMyMoney Investment Holdings Pie (investments="1" + rowtype="assetliability") to investment-worth with pie chart', () => {
    const withInvPie = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
      `<REPORT id="R000012" name="Investment Holdings Pie (Customized)" group="Investments" type="pivottable 1.15" investments="1" datelock="today" charttype="pie" chartbydefault="1" rowtype="assetliability" includestransfers="0"/>`,
    );

    const parsed = parseKmyXmlString(withInvPie);
    const rep = parsed.reports['R000012'];
    expect(rep.kind).toBe('investment-worth');
    expect(rep.chartType).toBe('pie');
    expect(rep.dateLock).toBe('today');
  });

  it('parses and byte-identically round-trips KMyMoney R000019, R000018, R000001, and R000008 report definitions', () => {
    const fourKmyReports = `<REPORTS count="4">
  <REPORT chartlinewidth="2" group="Income and Expenses" id="R000019" skipZero="0" investments="0" dataRangeEnd="10" includestransfers="0" mixedtime="0" dataRangeStart="1" chartdatalabels="1" favorite="0" datelock="userdefined" convertcurrency="1" charttype="line" chartsvgridlines="1" chartchgridlines="1" columntype="years" detail="all" dataMinorTick="0" includesforecast="0" chartpalette="application" dataMajorTick="1" includesmovingaverage="0" includesactuals="0" logYaxis="0" negexpenses="0" includesaverageprice="0" name="Income and Expenses By Year (Recent)" yLabelsPrecision="2" chartbydefault="0" includeschedules="0" type="pivottable 1.15" datalock="automatic" showrowtotals="1" includeunused="0" comment="Custom Report" showcolumntotals="1" includesprice="0" rowtype="expenseincome" columnsaredays="0">
   <ACCOUNTGROUP group="expense"/>
   <ACCOUNTGROUP group="income"/>
   <DATES from="2019-01-01" to="2026-12-31"/>
  </REPORT>
  <REPORT chartlinewidth="2" group="Net Worth" id="R000018" skipZero="0" investments="0" dataRangeEnd="0" includestransfers="0" mixedtime="0" dataRangeStart="0" chartdatalabels="1" favorite="0" datelock="userdefined" convertcurrency="1" charttype="line" chartsvgridlines="1" chartchgridlines="1" columntype="years" detail="top" dataMinorTick="0" includesforecast="0" chartpalette="application" dataMajorTick="0" includesmovingaverage="0" includesactuals="0" logYaxis="0" negexpenses="0" includesaverageprice="0" name="Net Worth By Year (Customized)" yLabelsPrecision="2" chartbydefault="0" includeschedules="0" type="pivottable 1.15" datalock="automatic" showrowtotals="0" includeunused="0" comment="Custom Report" showcolumntotals="1" includesprice="0" rowtype="assetliability" columnsaredays="0">
   <ACCOUNTGROUP group="asset"/>
   <ACCOUNTGROUP group="liability"/>
   <DATES from="2011-01-01"/>
  </REPORT>
  <REPORT convertcurrency="1" detail="none" hidetransactions="0" showcolumntotals="1" type="querytable 1.15" group="Net Worth" investments="0" id="R000001" rowtype="accounttype" querycolumns="" includestransfers="0" tax="0" name="Account Balances by Type (Customized)" skipZero="0" datelock="yeartodate" favorite="0" loans="0" comment="Custom Report"/>
  <REPORT chartlinewidth="2" group="Net Worth" id="R000008" skipZero="0" investments="0" dataRangeEnd="0" includestransfers="0" mixedtime="0" dataRangeStart="0" chartdatalabels="0" favorite="0" datelock="last6months" convertcurrency="1" charttype="line" chartsvgridlines="1" chartchgridlines="1" columntype="months" detail="all" dataMinorTick="0" includesforecast="0" chartpalette="application" dataMajorTick="0" includesmovingaverage="0" includesactuals="0" logYaxis="0" negexpenses="0" includesaverageprice="0" name="Main Accounts" yLabelsPrecision="2" chartbydefault="1" includeschedules="0" type="pivottable 1.15" datalock="automatic" showrowtotals="0" includeunused="0" comment="Custom Report" showcolumntotals="1" includesprice="0" rowtype="assetliability" columnsaredays="1">
   <ACCOUNTGROUP group="asset"/>
   <ACCOUNTGROUP group="liability"/>
   <ACCOUNT id="A000076"/>
   <ACCOUNT id="A000001"/>
   <ACCOUNT id="A000074"/>
   <ACCOUNT id="A000071"/>
  </REPORT>
 </REPORTS>`;

    const xmlInput = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      ` <REPORTS count="1">\n  <REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>\n </REPORTS>`,
      fourKmyReports,
    );

    const parsed = parseKmyXmlString(xmlInput);

    const r19 = parsed.reports['R000019'];
    expect(r19.kind).toBe('income-expense');
    expect(r19.interval).toBe('year');
    expect(r19.detailLevel).toBe('all');
    expect(r19.showChart).toBe(false);
    expect(r19.chartType).toBe('line');
    expect(r19.showRowTotals).toBe(true);
    expect(r19.showColumnTotals).toBe(true);
    expect(r19.includeUnused).toBe(false);
    expect(r19.negateExpenses).toBe(false);

    const r18 = parsed.reports['R000018'];
    expect(r18.kind).toBe('net-worth');
    expect(r18.interval).toBe('year');
    expect(r18.detailLevel).toBe('top-level');
    expect(r18.showRowTotals).toBe(false);
    expect(r18.showColumnTotals).toBe(true);
    expect(r18.startDate).toBe('2011-01-01');
    expect(r18.endDate).toBeUndefined();

    const r01 = parsed.reports['R000001'];
    expect(r01.kind).toBe('account-balances');
    expect(r01.accountBalanceGroupBy).toBe('type');
    expect(r01.detailLevel).toBeUndefined();
    expect(r01.hideTransactions).toBe(false);
    expect(r01.dateLock).toBe('yeartodate');

    const r08 = parsed.reports['R000008'];
    expect(r08.kind).toBe('net-worth');
    expect(r08.interval).toBe('day');
    expect(r08.detailLevel).toBe('all');
    expect(r08.showChart).toBe(true);
    expect(r08.chartType).toBe('line');
    expect(r08.dateLock).toBe('last6months');
    expect(r08.filter?.accountIds).toEqual(['A000076', 'A000001', 'A000074', 'A000071']);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(xmlInput).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);
  });

  it('normalizes ISO-8859-1 XML declarations to UTF-8 on save so non-ASCII characters never mojibake', async () => {
    const latin1Xml = SAMPLE_KMY_51_XML.replace(
      'encoding="utf-8"',
      'encoding="ISO-8859-1"',
    ).replace('Corner &amp; Bakery', 'Café &amp; Bakery');
    const latin1Bytes = Uint8Array.from(latin1Xml, (ch) => ch.charCodeAt(0));

    const decoded = await decodeKmyBytes(latin1Bytes);
    expect(decoded.state.payees['P000001']?.name).toBe('Café & Bakery');

    const savedBytes = await encodeKmyBytes(decoded.state, { compress: false });
    const reloaded = await decodeKmyBytes(savedBytes);
    expect(reloaded.state.payees['P000001']?.name).toBe('Café & Bakery');
    expect(reloaded.xmlText).toContain('encoding="utf-8"');
  });

  it('round-trips all 15 ReportKind variants and preserves interval, budgetId, includeTransfers, tax, and forecast flags', () => {
    const base = parseKmyXmlString(SAMPLE_KMY_51_XML);
    const kinds = [
      'net-worth',
      'account-balances',
      'income-expense',
      'category-breakdown',
      'payee-summary',
      'tag-summary',
      'transactions',
      'tax-transactions',
      'cash-flow',
      'investment-worth',
      'investment-performance',
      'capital-gains',
      'budget-vs-actual',
      'reconciliation',
      'forecast',
    ] as const;

    const reports: Record<string, (typeof base.reports)[string]> = {};
    kinds.forEach((kind, idx) => {
      const id = `R${String(idx + 1).padStart(6, '0')}`;
      reports[id] = {
        id,
        uuid: `uuid-${id}`,
        name: `Test ${kind}`,
        kind,
        interval: kind === 'income-expense' ? 'quarter' : 'month',
        budgetId: kind === 'budget-vs-actual' ? 'B000001' : undefined,
        groupBy:
          kind === 'transactions' ? 'payee' : kind === 'tax-transactions' ? 'payee' : undefined,
        investmentGroupBy: kind === 'investment-performance' ? 'security-type' : undefined,
        filter: kind === 'transactions' ? { includeTransfers: false } : undefined,
        ...(kind === 'forecast'
          ? {
              includeForecast: true,
              includeSchedules: true,
              includeActuals: false,
              includeMovingAverage: false,
            }
          : {}),
      };
    });

    const xml = serializeLedgerToKmyXml({ ...base, reports });
    const reparsed = parseKmyXmlString(xml);
    for (const [id, orig] of Object.entries(reports)) {
      const got = reparsed.reports[id];
      expect(got?.kind).toBe(orig.kind);
      if (orig.kind === 'income-expense') expect(got?.interval).toBe('quarter');
      if (orig.kind === 'budget-vs-actual') expect(got?.budgetId).toBe('B000001');
      if (orig.kind === 'transactions') {
        expect(got?.groupBy).toBe('payee');
        expect(got?.filter?.includeTransfers).toBe(false);
      }
      if (orig.kind === 'tax-transactions') {
        expect(got?.groupBy).toBe('payee');
      }
      if (orig.kind === 'investment-performance') {
        expect(got?.investmentGroupBy).toBe('security-type');
      }
      if (orig.kind === 'forecast') {
        expect(got?.group).toBe('Forecast');
        expect(got?.includeForecast).toBe(true);
        expect(got?.includeSchedules).toBe(true);
        expect(got?.includeActuals).toBe(false);
        expect(got?.includeMovingAverage).toBe(false);
      }
    }
  });

  it('losslessly round-trips Forecast <REPORT> with includesforecast/includeschedules/includesactuals/includesmovingaverage and 0 AST diffs', () => {
    const forecastXml = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
      `<REPORT id="R000001" name="90-Day Forecast" group="Forecast" type="pivottable 1.16" rowtype="assetliability" columntype="months" datelock="next3months" includesforecast="1" includeschedules="1" includesactuals="0" includesmovingaverage="0" comment="Forecast"/>`,
    );

    const parsed = parseKmyXmlString(forecastXml);
    const rep = parsed.reports['R000001'];
    expect(rep.kind).toBe('forecast');
    expect(rep.group).toBe('Forecast');
    expect(rep.includeForecast).toBe(true);
    expect(rep.includeSchedules).toBe(true);
    expect(rep.includeActuals).toBe(false);
    expect(rep.includeMovingAverage).toBe(false);

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(forecastXml).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);

    // Hydrates legacy cached report with forecast attributes
    const staleForecast = {
      ...rep,
      kind: 'net-worth' as const,
      includeForecast: undefined,
      includeSchedules: undefined,
      includeActuals: undefined,
      includeMovingAverage: undefined,
      kmyMeta: { rawAttrs: rep.kmyMeta?.rawAttrs },
    };
    const hydrated = hydrateSavedReportConfig(staleForecast);
    expect(hydrated.kind).toBe('forecast');
    expect(hydrated.includeForecast).toBe(true);
    expect(hydrated.includeSchedules).toBe(true);
    expect(hydrated.includeActuals).toBe(false);
    expect(hydrated.includeMovingAverage).toBe(false);

    // Round-trips te-forecast-history-days and cleanly removes it when reset to undefined
    const withHistoryDays = {
      ...parsed,
      reports: {
        ...parsed.reports,
        R000001: { ...rep, forecastHistoryDays: 60 },
      },
    };
    const xmlWithHist = serializeLedgerToKmyXml(withHistoryDays);
    expect(xmlWithHist).toContain('te-forecast-history-days="60"');
    const reparsedWithHist = parseKmyXmlString(xmlWithHist);
    expect(reparsedWithHist.reports['R000001']?.forecastHistoryDays).toBe(60);

    const clearedHistoryDays = {
      ...reparsedWithHist,
      reports: {
        ...reparsedWithHist.reports,
        R000001: { ...reparsedWithHist.reports['R000001'], forecastHistoryDays: undefined },
      },
    };
    const xmlCleared = serializeLedgerToKmyXml(clearedHistoryDays);
    expect(xmlCleared).not.toContain('te-forecast-history-days');
    expect(parseKmyXmlString(xmlCleared).reports['R000001']?.forecastHistoryDays).toBeUndefined();
  });

  it('persists ReportKind edits on reports with an existing group and interval edits when columntype was omitted', () => {
    const base = parseKmyXmlString(SAMPLE_KMY_51_XML);
    // Existing R000001 has group="Net Worth", rowtype="assetliability", and no columntype attribute.
    const editedInterval = {
      ...base,
      reports: {
        ...base.reports,
        R000001: { ...base.reports['R000001'], interval: 'quarter' as const },
      },
    };
    const reparsedInterval = parseKmyXmlString(serializeLedgerToKmyXml(editedInterval));
    expect(reparsedInterval.reports['R000001']?.kind).toBe('net-worth');
    expect(reparsedInterval.reports['R000001']?.interval).toBe('quarter');

    // Editing kind from net-worth -> income-expense must update group so reload does not revert to net-worth
    const editedKind = {
      ...base,
      reports: {
        ...base.reports,
        R000001: {
          ...base.reports['R000001'],
          kind: 'income-expense' as const,
          interval: 'year' as const,
          chartType: 'bar' as const,
        },
      },
    };
    const reparsedKind = parseKmyXmlString(serializeLedgerToKmyXml(editedKind));
    expect(reparsedKind.reports['R000001']?.kind).toBe('income-expense');
    expect(reparsedKind.reports['R000001']?.interval).toBe('year');
    expect(reparsedKind.reports['R000001']?.group).toBe('Income and Expenses');
  });

  it('passes checkLedgerConsistency with zero findings on the Household Demo Ledger', () => {
    const demo = createHouseholdDemoLedger();
    const report = checkLedgerConsistency(demo, { asOfDate: DEMO_REFERENCE_DATE });
    expect(report.findings).toEqual([]);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
  });

  it('round-trips KMyMoney <PAYEE> match attributes (usingmatchkey, matchignorecase, ^$, single-key semicolon, and 4.8 legacy semicolons)', () => {
    const kmyWithPayeeVariants = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      `<PAYEES count="1">
  <PAYEE id="P000001" name="Corner &amp; Bakery" reference="" email="" matchingenabled="1" matchkey="CORNER BAKERY">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
 </PAYEES>`,
      `<PAYEES count="5">
  <PAYEE id="P000001" name="Disabled Co" reference="" email="" matchingenabled="0">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
  <PAYEE id="P000002" name="Partial Name Co" reference="" email="" matchingenabled="1" usingmatchkey="0" matchignorecase="1" matchkey="">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
  <PAYEE id="P000003" name="Exact Name Co" reference="" email="" matchingenabled="1" usingmatchkey="0" matchignorecase="0" matchkey="^$">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
  <PAYEE id="P000004" name="Legacy 4.8 Keys" reference="" email="" matchingenabled="1" usingmatchkey="1" matchignorecase="1" matchkey="LEGACY ONE;LEGACY TWO">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
  <PAYEE id="P000005" name="Single Semicolon Key" reference="" email="" matchingenabled="1" usingmatchkey="1" matchignorecase="1" matchkey="STORE; #42&#10;">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>
 </PAYEES>`,
    );

    const parsed = parseKmyXmlString(kmyWithPayeeVariants);
    expect(parsed.payees['P000001']?.matchType).toBe('disabled');
    expect(parsed.payees['P000002']?.matchType).toBe('name');
    expect(parsed.payees['P000002']?.matchIgnoreCase).toBe(true);
    expect(parsed.payees['P000003']?.matchType).toBe('name-exact');
    expect(parsed.payees['P000003']?.matchIgnoreCase).toBe(false);
    expect(parsed.payees['P000004']?.matchType).toBe('keys');
    expect(parsed.payees['P000004']?.matchKeys).toEqual(['LEGACY ONE', 'LEGACY TWO']);
    expect(parsed.payees['P000005']?.matchKeys).toEqual(['STORE; #42']);

    // Untouched round-trip preserves exact AST attributes (including legacy 4.8 semicolon string)
    const untouchedOut = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(
        parseXmlDocument(kmyWithPayeeVariants).root,
        parseXmlDocument(untouchedOut).root,
      ),
    ).toEqual([]);

    // Editing a payee emits KMyMoney 5.x canonical attributes and round-trips single-key semicolons safely
    let edited = applyLedgerCommand(parsed, {
      type: 'upsert-payee',
      payee: {
        ...parsed.payees['P000001'],
        matchType: 'keys',
        matchIgnoreCase: true,
        matchKeys: ['ACME; INC'],
      },
    });
    edited = applyLedgerCommand(edited, {
      type: 'upsert-payee',
      payee: {
        ...edited.payees['P000002'],
        matchType: 'name-exact',
        matchIgnoreCase: false,
      },
    });

    const editedXml = serializeLedgerToKmyXml(edited);
    const reparsed = parseKmyXmlString(editedXml);
    expect(reparsed.payees['P000001']?.matchType).toBe('keys');
    expect(reparsed.payees['P000001']?.matchKeys).toEqual(['ACME; INC']);
    expect(matchPayeeForImportedText(reparsed, 'POS ACME; INC SEATTLE')?.payee.id).toBe('P000001');
    expect(reparsed.payees['P000002']?.matchType).toBe('name-exact');
    expect(reparsed.payees['P000002']?.matchIgnoreCase).toBe(false);
  });

  it('hydrates pre-schema-v2 IndexedDB cached reports from kmyMeta.rawAttrs without reloading .kmy', () => {
    const xmlWithReports = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      /<REPORTS[^>]*>[\s\S]*?<\/REPORTS>/,
      `<REPORTS count="2">
  <REPORT convertcurrency="1" detail="none" hidetransactions="0" showcolumntotals="1" type="querytable 1.15" group="Net Worth" investments="0" id="R000001" rowtype="accounttype" querycolumns="" includestransfers="0" tax="0" name="Account Balances by Type (Customized)" skipZero="0" datelock="yeartodate" favorite="0" loans="0" comment="Custom Report"/>
  <REPORT chartlinewidth="2" group="Net Worth" id="R000008" skipZero="0" investments="0" dataRangeEnd="0" includestransfers="0" mixedtime="0" dataRangeStart="0" chartdatalabels="0" favorite="0" datelock="last6months" convertcurrency="1" charttype="line" chartsvgridlines="1" chartchgridlines="1" columntype="months" detail="all" dataMinorTick="0" includesforecast="0" chartpalette="application" dataMajorTick="0" includesmovingaverage="0" includesactuals="0" logYaxis="0" negexpenses="0" includesaverageprice="0" name="Main Accounts" yLabelsPrecision="2" chartbydefault="1" includeschedules="0" type="pivottable 1.15" datalock="automatic" showrowtotals="0" includeunused="0" comment="Custom Report" showcolumntotals="1" includesprice="0" rowtype="assetliability" columnsaredays="1">
   <ACCOUNTGROUP group="asset"/>
   <ACCOUNTGROUP group="liability"/>
   <ACCOUNT id="A000001"/>
  </REPORT>
 </REPORTS>`,
    );
    const fresh = parseKmyXmlString(xmlWithReports);

    // Simulate stale IndexedDB session cached prior to schema v2 (R000001 had kind='transactions',
    // R000008 had interval='month', and neither had __te_report_schema or pivot boolean flags)
    const staleR01 = {
      id: 'R000001',
      uuid: 'kmy:R000001',
      name: 'Account Balances by Type (Customized)',
      kind: 'transactions' as const,
      group: 'Net Worth',
      interval: 'month' as const,
      dateLock: 'yeartodate',
      comment: 'Custom Report',
      favorite: false,
      detailLevel: 'total' as const,
      convertCurrency: true,
      filter: { includeTransfers: false },
      kmyMeta: { rawAttrs: fresh.reports['R000001']!.kmyMeta!.rawAttrs },
    };
    const staleR08 = {
      id: 'R000008',
      uuid: 'kmy:R000008',
      name: 'Main Accounts',
      kind: 'net-worth' as const,
      group: 'Net Worth',
      interval: 'month' as const,
      dateLock: 'last6months',
      comment: 'Custom Report',
      favorite: false,
      chartType: 'line' as const,
      showChart: true,
      detailLevel: 'all' as const,
      convertCurrency: true,
      filter: fresh.reports['R000008']!.filter,
      kmyMeta: { rawAttrs: fresh.reports['R000008']!.kmyMeta!.rawAttrs },
    };

    const hydratedR01 = hydrateSavedReportConfig(staleR01);
    expect(hydratedR01.kind).toBe('account-balances');
    expect(hydratedR01.accountBalanceGroupBy).toBe('type');
    expect(hydratedR01.interval).toBe('month');
    expect(hydratedR01.showColumnTotals).toBe(true);
    expect(hydratedR01.hideTransactions).toBe(false);
    expect(hydratedR01.skipZero).toBe(false);

    const hydratedR08 = hydrateSavedReportConfig(staleR08);
    expect(hydratedR08.kind).toBe('net-worth');
    expect(hydratedR08.interval).toBe('day');
    expect(hydratedR08.showRowTotals).toBe(false);
    expect(hydratedR08.showColumnTotals).toBe(true);
    expect(hydratedR08.includeUnused).toBe(false);

    // Exporting a stale IndexedDB state must preserve original XML attributes byte-for-byte
    const staleState = {
      ...fresh,
      reports: { R000001: staleR01, R000008: staleR08 },
    };
    const exportedXml = serializeLedgerToKmyXml(staleState);
    expect(
      diffXmlElements(parseXmlDocument(xmlWithReports).root, parseXmlDocument(exportedXml).root),
    ).toEqual([]);
  });

  it('round-trips te-import-review and te-matched-import transaction KVPs losslessly across XML and gzipped .kmy', async () => {
    let s = createHouseholdDemoLedger();

    // 1. Hand-entered multi-split transaction on A000001 (-$95.50)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T900000000000000001',
        postDate: '2026-04-04',
        commodity: 'USD',
        memo: 'Hand multi-split',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: ['G000001'],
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
            memo: 'Groceries portion',
          },
          {
            id: 'S0003',
            accountId: 'A000028',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('25.50'),
            shares: parseRational('25.50'),
            memo: 'Supplies portion',
          },
        ],
      },
    });

    // 2. Two imported transactions awaiting review: one to match onto T9000...1, one left pending
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T900000000000000002',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'POS CO-OP MARKET #9',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-MATCH-902',
            number: '204',
            value: parseRational('-95.50'),
            shares: parseRational('-95.50'),
            memo: 'POS CO-OP MARKET #9',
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
      type: 'upsert-transaction',
      transaction: {
        id: 'T900000000000000003',
        postDate: '2026-04-15',
        commodity: 'USD',
        memo: 'FREMONT ROASTERS #2',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000006',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-PEND-903',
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

    // Manual-match T9000...2 onto hand-entered multi-split T9000...1
    s = applyLedgerCommand(s, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T900000000000000001', 'T900000000000000002'],
    });

    // Encode to gzipped .kmy and decode back
    const kmyBytes = await encodeKmyBytes(s, { compress: true });
    const decoded = await decodeKmyBytes(kmyBytes);

    const matchedTx = decoded.state.transactions['T900000000000000001'];
    const pendingTx = decoded.state.transactions['T900000000000000003'];
    expect(matchedTx).toBeDefined();
    expect(decoded.state.transactions['T900000000000000002']).toBeUndefined();
    expect(isTransactionImportPending(matchedTx)).toBe(true);
    expect(isTransactionMatchedImport(matchedTx)).toBe(true);
    expect(matchedTx.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);
    expect(typeof matchedTx.kmyMeta?.kvp?.[KVP_MATCHED_IMPORT]).toBe('string');

    const records = readMatchedImportRecords(matchedTx);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      version: 1,
      targetAccountId: 'A000001',
      matchedSplitId: 'S0001',
      postDate: '2026-04-14',
      bankId: 'FIT-MATCH-902',
      number: '204',
      previousTxMemo: 'Hand multi-split',
      previousSplitMemo: 'Co-op split run',
    });
    expect(records[0].amount).toEqual({ num: -191n, denom: 2n });

    expect(isTransactionImportPending(pendingTx)).toBe(true);
    expect(isTransactionMatchedImport(pendingTx)).toBe(false);

    // Second-pass XML serialization must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(decoded.state);
    expect(
      diffXmlElements(parseXmlDocument(decoded.xmlText).root, parseXmlDocument(secondXml).root),
    ).toEqual([]);

    // Accepting clears te-import-review while preserving te-matched-import across another round-trip
    const accepted = applyLedgerCommand(decoded.state, {
      type: 'accept-imported-transactions',
      transactionIds: ['T900000000000000001'],
    });
    const decodedAccepted = await decodeKmyBytes(
      await encodeKmyBytes(accepted, { compress: false }),
    );
    const afterAcceptTx = decodedAccepted.state.transactions['T900000000000000001'];
    expect(isTransactionImportPending(afterAcceptTx)).toBe(false);
    expect(isTransactionMatchedImport(afterAcceptTx)).toBe(true);

    // Unmatching after .kmy reload restores the multi-split transaction and splits out the imported entry
    const unmatched = applyLedgerCommand(decodedAccepted.state, {
      type: 'unmatch-transaction',
      transactionId: 'T900000000000000001',
      accountId: 'A000001',
    });
    const restoredHandTx = unmatched.transactions['T900000000000000001'];
    expect(isTransactionMatchedImport(restoredHandTx)).toBe(false);
    expect(restoredHandTx.splits).toHaveLength(3);
    expect(restoredHandTx.splits[0].reconcileState).toBe('not-reconciled');
    expect(restoredHandTx.splits[0].bankId).toBeUndefined();

    const splitOut = Object.values(unmatched.transactions).find((tx) =>
      tx.splits.some((sp) => sp.bankId === 'FIT-MATCH-902'),
    );
    expect(splitOut).toBeDefined();
    expect(splitOut!.postDate).toBe('2026-04-14');
    expect(isTransactionImportPending(splitOut!)).toBe(true);
  });

  it('round-trips Path A (te-voided, te-void-orig-splits) and Path B (te-void-of, te-void-date) KVPs losslessly and cleans on unvoid', async () => {
    let s = createHouseholdDemoLedger();

    // Path A: unreconciled check voided in-place
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T910000000000000001',
        postDate: '2026-04-10',
        commodity: 'USD',
        memo: 'Handyman check',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: [],
            reconcileState: 'not-reconciled',
            number: '311',
            action: 'check',
            value: parseRational('-85.75'),
            shares: parseRational('-85.75'),
          },
          {
            id: 'S0002',
            accountId: 'A000025',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('85.75'),
            shares: parseRational('85.75'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T910000000000000001',
      voidDate: '2026-04-15',
    });

    // Path B: reconciled check voided via linked reversal
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T910000000000000002',
        postDate: '2026-03-10',
        commodity: 'USD',
        memo: 'Cleared & reconciled check',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000008',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            number: '299',
            action: 'check',
            value: parseRational('-140.00'),
            shares: parseRational('-140.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000025',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('140.00'),
            shares: parseRational('140.00'),
          },
        ],
      },
    });
    const pathBExec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T910000000000000002',
      voidDate: '2026-04-16',
    });
    const reversalId = pathBExec.createdIds.transactionId!;

    // Round-trip through gzipped .kmy
    const kmyBytes = await encodeKmyBytes(pathBExec.state, { compress: true });
    const decoded = await decodeKmyBytes(kmyBytes);

    const pathATx = decoded.state.transactions['T910000000000000001'];
    const pathBOrig = decoded.state.transactions['T910000000000000002'];
    const pathBRev = decoded.state.transactions[reversalId];

    expect(isTransactionVoided(decoded.state, pathATx)).toBe(true);
    expect(pathATx.kmyMeta?.kvp?.[KVP_VOIDED]).toBe('yes');
    expect(pathATx.kmyMeta?.kvp?.[KVP_VOID_DATE]).toBe('2026-04-15');
    expect(pathATx.kmyMeta?.kvp?.[KVP_VOID_ORIG_MEMO]).toBe('Handyman check');
    expect(typeof pathATx.kmyMeta?.kvp?.[KVP_VOID_ORIG_SPLITS]).toBe('string');
    expect(pathATx.splits[0].value).toEqual(ZERO_RATIONAL);

    expect(isTransactionVoided(decoded.state, pathBOrig)).toBe(true);
    expect(isVoidReversalTransaction(pathBRev)).toBe(true);
    expect(pathBRev.kmyMeta?.kvp?.[KVP_VOID_OF]).toBe(pathBOrig.uuid);
    expect(pathBRev.kmyMeta?.kvp?.[KVP_VOID_DATE]).toBe('2026-04-16');

    // Second-pass XML serialization must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(decoded.state);
    expect(
      diffXmlElements(parseXmlDocument(decoded.xmlText).root, parseXmlDocument(secondXml).root),
    ).toEqual([]);

    // Unvoid both after reload and verify clean removal of te-void* KVPs & reversal
    let unvoided = applyLedgerCommand(decoded.state, {
      type: 'unvoid-transaction',
      transactionId: 'T910000000000000001',
    });
    unvoided = applyLedgerCommand(unvoided, {
      type: 'unvoid-transaction',
      transactionId: 'T910000000000000002',
    });

    const decodedUnvoided = await decodeKmyBytes(
      await encodeKmyBytes(unvoided, { compress: false }),
    );
    const restoredA = decodedUnvoided.state.transactions['T910000000000000001'];
    expect(isTransactionVoided(decodedUnvoided.state, restoredA)).toBe(false);
    expect(restoredA.memo).toBe('Handyman check');
    expect(restoredA.splits[0].value).toEqual(parseRational('-85.75'));
    expect(restoredA.kmyMeta?.kvp?.[KVP_VOIDED]).toBeUndefined();
    expect(restoredA.kmyMeta?.kvp?.[KVP_VOID_ORIG_SPLITS]).toBeUndefined();
    expect(restoredA.kmyMeta?.kvp?.[KVP_VOID_ORIG_MEMO]).toBeUndefined();
    expect(restoredA.kmyMeta?.kvp?.[KVP_VOID_DATE]).toBeUndefined();

    expect(decodedUnvoided.state.transactions[reversalId]).toBeUndefined();
    expect(
      isTransactionVoided(
        decodedUnvoided.state,
        decodedUnvoided.state.transactions['T910000000000000002'],
      ),
    ).toBe(false);
  });

  it('round-trips te-tx-templates, account balance limits (including negative external maxCredit*), and Tag.closed with 0 AST diffs', async () => {
    const withLimitsAndClosedTag = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    )
      .replace(
        '<TAG id="G000001" name="Weekend" closed="0" tagcolor="#10b981"/>',
        '<TAG id="G000001" name="Weekend" closed="1" tagcolor="#10b981"/>',
      )
      .replace(
        '<PAIR key="reconciliationHistory" value="2026-03-31:50000/100"/>',
        `<PAIR key="maxCreditAbsolute" value="-5000/1"/>
    <PAIR key="maxCreditEarly" value="4000/1"/>
    <PAIR key="minBalanceAbsolute" value="100/1"/>
    <PAIR key="minBalanceEarly" value="500/1"/>
    <PAIR key="reconciliationHistory" value="2026-03-31:50000/100"/>`,
      );

    let s = parseKmyXmlString(withLimitsAndClosedTag);
    expect(s.tags['G000001']?.closed).toBe(true);
    const checking = s.accounts['A000001'];
    expect(checking.balanceLimits).toEqual({
      minBalanceEarly: { num: 500n, denom: 1n },
      minBalanceAbsolute: { num: 100n, denom: 1n },
      maxCreditEarly: { num: 4000n, denom: 1n },
      maxCreditAbsolute: { num: 5000n, denom: 1n },
    });
    // Stripped from kmyMeta.kvp on parse
    expect(checking.kmyMeta?.kvp?.['minBalanceEarly']).toBeUndefined();
    expect(checking.kmyMeta?.kvp?.['maxCreditAbsolute']).toBeUndefined();

    // Add memorized transaction template
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction-template',
      template: {
        name: 'Coffee Run',
        defaultAccountId: 'A000001',
        commodity: 'USD',
        memo: 'Morning coffee',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            value: parseRational('-12.50'),
            shares: parseRational('-12.50'),
          },
          {
            accountId: 'A000002',
            tagIds: [],
            value: parseRational('12.50'),
            shares: parseRational('12.50'),
          },
        ],
      },
    });

    const bytes1 = await encodeKmyBytes(s, { compress: true });
    const decoded1 = await decodeKmyBytes(bytes1);
    expect(decoded1.state.tags['G000001']?.closed).toBe(true);
    expect(decoded1.state.fileMeta.kmyMeta?.kvp?.['te-tx-templates']).toBeUndefined();
    expect(decoded1.state.transactionTemplates?.['TMPL000001']?.name).toBe('Coffee Run');
    expect(decoded1.state.transactionTemplates?.['TMPL000001']?.splits[0].value).toEqual({
      num: -25n,
      denom: 2n,
    });
    expect(decoded1.state.accounts['A000001'].balanceLimits?.maxCreditAbsolute).toEqual({
      num: 5000n,
      denom: 1n,
    });

    // Second pass XML round-trip must produce 0 AST diffs
    const secondXml = serializeLedgerToKmyXml(decoded1.state);
    expect(
      diffXmlElements(parseXmlDocument(decoded1.xmlText).root, parseXmlDocument(secondXml).root),
    ).toEqual([]);

    // Clearing balanceLimits and deleting template cleanly omits KVPs on serialize
    let cleared = applyLedgerCommand(decoded1.state, {
      type: 'upsert-account',
      account: { ...decoded1.state.accounts['A000001'], balanceLimits: undefined },
    });
    cleared = applyLedgerCommand(cleared, {
      type: 'delete-transaction-template',
      templateId: 'TMPL000001',
    });
    const clearedXml = serializeLedgerToKmyXml(cleared);
    expect(clearedXml).not.toContain('minBalanceEarly');
    expect(clearedXml).not.toContain('maxCreditAbsolute');
    expect(clearedXml).not.toContain('te-tx-templates');
  });

  it('round-trips Account.taxRelated (Tax="Yes" / case-insensitive) and M4.2 <REPORT> variants with 0 AST diffs', () => {
    const m4Xml = SAMPLE_KMY_51_XML.replace('<ACCOUNTS count="6">', '<ACCOUNTS count="7">')
      .replace(
        '<ACCOUNT parentaccount="AStd::Expense" lastreconciled="" lastmodified="" institution="" number="" opened="2020-05-01" currency="USD" type="13" id="A000002" name="Dining" description=""/>',
        `<ACCOUNT parentaccount="AStd::Expense" lastreconciled="" lastmodified="" institution="" number="" opened="2020-05-01" currency="USD" type="13" id="A000002" name="Dining" description="">
   <KEYVALUEPAIRS>
    <PAIR key="Tax" value="Yes"/>
   </KEYVALUEPAIRS>
  </ACCOUNT>`,
      )
      .replace(
        '<REPORT id="R000001" name="Custom Net Worth" group="Net Worth" comment="Custom" rowtype="assetliability" charttype="line"/>',
        `<REPORT id="R000001" name="Tax Summary" group="Transactions" type="querytable 1.15" rowtype="category" tax="1" comment="Tax"/>`,
      )
      .replace(
        '</REPORTS>',
        `  <REPORT id="R000002" name="Cash Flow" group="Income and Expenses" type="querytable 1.15" rowtype="cashflow" comment="CF"/>
  <REPORT id="R000003" name="Investment Performance" group="Investments" type="querytable 1.15" rowtype="performancetopaccount" investments="1" comment="Perf"/>
  <REPORT id="R000004" name="Investment Worth Pivot" group="Investments" type="pivottable 1.16" rowtype="assetliability" investments="1" columntype="months" comment="Worth"/>
 </REPORTS>`,
      )
      .replace('<REPORTS count="1">', '<REPORTS count="4">');

    const parsed = parseKmyXmlString(m4Xml);
    expect(parsed.accounts['A000002']?.taxRelated).toBe(true);
    expect(parsed.accounts['A000002']?.kmyMeta?.kvp?.['Tax']).toBeUndefined();
    expect(parsed.accounts['A000001']?.taxRelated).toBeUndefined();

    expect(parsed.reports['R000001']?.kind).toBe('tax-transactions');
    expect(parsed.reports['R000001']?.groupBy).toBe('category');
    expect(parsed.reports['R000002']?.kind).toBe('cash-flow');
    expect(parsed.reports['R000003']?.kind).toBe('investment-performance');
    expect(parsed.reports['R000003']?.investmentGroupBy).toBe('account');
    expect(parsed.reports['R000004']?.kind).toBe('investment-worth');

    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(m4Xml).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);

    // Case-insensitive 'true' / '1' values also hydrate taxRelated = true, and clearing omits Tax KVP cleanly
    const trueXml = m4Xml.replace(
      '<PAIR key="Tax" value="Yes"/>',
      '<PAIR key="Tax" value="true"/>',
    );
    const parsedTrue = parseKmyXmlString(trueXml);
    expect(parsedTrue.accounts['A000002']?.taxRelated).toBe(true);

    const clearedTax = applyLedgerCommand(parsed, {
      type: 'upsert-account',
      account: { ...parsed.accounts['A000002'], taxRelated: false },
    });
    const clearedXml = serializeLedgerToKmyXml(clearedTax);
    expect(clearedXml).not.toContain('key="Tax"');
    expect(parseKmyXmlString(clearedXml).accounts['A000002']?.taxRelated).toBeUndefined();

    // Legacy cached report hydration upgrades old R000001/R000002/R000003 cleanly
    const stalePerf = {
      ...parsed.reports['R000003'],
      kind: 'investment-worth' as const,
      investmentGroupBy: undefined,
      kmyMeta: { rawAttrs: parsed.reports['R000003'].kmyMeta?.rawAttrs },
    };
    const hydratedPerf = hydrateSavedReportConfig(stalePerf);
    expect(hydratedPerf.kind).toBe('investment-performance');
    expect(hydratedPerf.investmentGroupBy).toBe('account');
  });

  it('losslessly round-trips Payee.linkRule (te-link-pattern / te-link-url) and omits cleanly when cleared', async () => {
    const withPayeeLink = SAMPLE_KMY_51_XML.replace(
      '<ACCOUNTS count="6">',
      '<ACCOUNTS count="7">',
    ).replace(
      `<PAYEE id="P000001" name="Corner &amp; Bakery" reference="" email="" matchingenabled="1" matchkey="CORNER BAKERY">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
  </PAYEE>`,
      `<PAYEE id="P000001" name="Corner &amp; Bakery" reference="" email="" matchingenabled="1" matchkey="CORNER BAKERY">
   <ADDRESS street="" city="" state="" zip="" telephone=""/>
   <KEYVALUEPAIRS>
    <PAIR key="te-link-pattern" value="INV-(\\d+)"/>
    <PAIR key="te-link-url" value="https://bakery.example.com/invoices/{1}"/>
   </KEYVALUEPAIRS>
  </PAYEE>`,
    );

    const parsed = parseKmyXmlString(withPayeeLink);
    const payee = parsed.payees['P000001'];
    expect(payee.linkRule).toEqual({
      pattern: 'INV-(\\d+)',
      urlTemplate: 'https://bakery.example.com/invoices/{1}',
    });
    // Stripped from kmyMeta.kvp on parse
    expect(payee.kmyMeta?.kvp?.['te-link-pattern']).toBeUndefined();
    expect(payee.kmyMeta?.kvp?.['te-link-url']).toBeUndefined();

    // Byte-for-byte / 0 AST diff round-trip
    const reserialized = serializeLedgerToKmyXml(parsed);
    expect(
      diffXmlElements(parseXmlDocument(withPayeeLink).root, parseXmlDocument(reserialized).root),
    ).toEqual([]);

    // Updating via upsert-payee and round-tripping through gzipped .kmy
    const updated = applyLedgerCommand(parsed, {
      type: 'upsert-payee',
      payee: {
        ...payee,
        linkRule: {
          pattern: 'ORD-([A-Z0-9]+)',
          urlTemplate: 'https://bakery.example.com/orders/{1}',
        },
      },
    });
    const decodedUpdated = await decodeKmyBytes(await encodeKmyBytes(updated, { compress: true }));
    expect(decodedUpdated.state.payees['P000001']?.linkRule).toEqual({
      pattern: 'ORD-([A-Z0-9]+)',
      urlTemplate: 'https://bakery.example.com/orders/{1}',
    });

    // Clearing linkRule cleanly omits te-link-pattern and te-link-url from XML
    const cleared = applyLedgerCommand(decodedUpdated.state, {
      type: 'upsert-payee',
      payee: {
        ...decodedUpdated.state.payees['P000001'],
        linkRule: undefined,
      },
    });
    const clearedXml = serializeLedgerToKmyXml(cleared);
    expect(clearedXml).not.toContain('te-link-pattern');
    expect(clearedXml).not.toContain('te-link-url');
    expect(parseKmyXmlString(clearedXml).payees['P000001']?.linkRule).toBeUndefined();
  });
});
