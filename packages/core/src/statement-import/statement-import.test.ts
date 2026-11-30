// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildStatementImportBatchCommand,
  checkLedgerConsistency,
  computeAccountBalances,
  computeAccountRegisterRows,
  computeFilteredRegisterRows,
  createEmptyLedgerState,
  eqRational,
  evaluateStatementImport,
  exportAccountRegisterCsv,
  inferCsvImportProfile,
  isLikelyOfxContent,
  parseBankCsvStatement,
  parseCsvDate,
  parseOfxStatement,
  parseRational,
  parseStatementAmount,
  rational,
  type LedgerState,
} from '../index.js';

function createImportFixture(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-04-01');
  s = applyLedgerCommand(s, {
    type: 'upsert-currency',
    currency: {
      id: 'EUR',
      name: 'Euro',
      symbol: '€',
      smallestAccountFraction: 100,
      smallestCashFraction: 100,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-price',
    price: {
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-04-01',
      rate: parseRational('110/100'),
      source: 'ECB',
    },
  });

  const accounts = [
    {
      id: 'A000001',
      name: 'Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      number: '4490-1821',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'Rewards Card',
      type: 'credit-card' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000003',
      name: 'Euro Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000010',
      name: 'Groceries',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000011',
      name: 'Utilities',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000012',
      name: 'Uncategorized Expense',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Salary',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];
  for (const account of accounts) {
    s = applyLedgerCommand(s, { type: 'upsert-account', account });
  }

  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: {
      id: 'P000001',
      name: 'Ballard Town Market',
      defaultAccountId: 'A000010',
      matchType: 'keys',
      matchIgnoreCase: true,
      matchKeys: ['BALLARD MKT', 'BALLARD TOWN MARKET'],
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: {
      id: 'P000002',
      name: 'Metro Water',
      defaultAccountId: 'A000011',
      matchType: 'disabled',
    },
  });

  return s;
}

describe('OFX/QFX 1.x SGML & 2.x XML parser', () => {
  it('parses OFX 1.x SGML (multi-line & compact single-line, civil dates, nested <PAYEE>, <LEDGERBAL>)', () => {
    const sgml = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<BANKID>325081403
<ACCTID>4490-1821
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20260401000000[-8:PST]
<DTEND>20260430235959[-8:PST]
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260403233000.000[-5:EST]
<TRNAMT>-64.25
<FITID>FIT-20260403-1
<NAME>POS BALLARD MKT #04
<MEMO>Card 8821
</STMTTRN>
<STMTTRN><TRNTYPE>CHECK<DTPOSTED>20260410<TRNAMT>-125.00<FITID>FIT-20260410-2<CHECKNUM>01042<PAYEE><NAME>Metro Water &amp; Sewer</NAME><CITY>Seattle</CITY></PAYEE><MEMO>Q1 Water</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>4810.75
<DTASOF>20260430
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

    expect(isLikelyOfxContent('checking.qfx', sgml)).toBe(true);
    const parsed = parseOfxStatement(sgml);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.currencyId).toBe('USD');
    expect(parsed.accountNumber).toBe('4490-1821');
    expect(parsed.balanceAsOfDate).toBe('2026-04-30');
    expect(eqRational(parsed.ledgerBalance!, parseRational('4810.75'))).toBe(true);
    expect(parsed.candidates).toHaveLength(2);

    // Civil date `20260403` preserved without UTC shift even at 23:30 [-5:EST]
    expect(parsed.candidates[0]).toMatchObject({
      postDate: '2026-04-03',
      rawPayee: 'POS BALLARD MKT #04',
      rawMemo: 'Card 8821',
      bankId: 'FIT-20260403-1',
      action: 'withdrawal',
    });
    expect(eqRational(parsed.candidates[0].amount, parseRational('-64.25'))).toBe(true);

    expect(parsed.candidates[1]).toMatchObject({
      postDate: '2026-04-10',
      rawPayee: 'Metro Water & Sewer',
      rawMemo: 'Q1 Water',
      number: '01042',
      bankId: 'FIT-20260410-2',
      action: 'check',
    });
  });

  it('parses OFX 2.x XML credit-card statements with XML entities and synthesized FITIDs when missing', () => {
    const xml2 = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <CCSTMTRS>
        <CURDEF>USD</CURDEF>
        <CCACCTFROM><ACCTID>9999</ACCTID></CCACCTFROM>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20260412</DTPOSTED>
            <TRNAMT>-18.50</TRNAMT>
            <NAME>Corner &amp; Bakery &#x23;2</NAME>
            <MEMO>Latte &lt;oat&gt;</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>`;

    const parsed = parseOfxStatement(xml2);
    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.candidates[0].rawPayee).toBe('Corner & Bakery #2');
    expect(parsed.candidates[0].rawMemo).toBe('Latte <oat>');
    expect(parsed.candidates[0].bankId.startsWith('OFX:2026-04-12:')).toBe(true);
  });
});

describe('Configurable CSV bank importer & profile inference', () => {
  it('infers banner-skipped headers, Debit/Credit columns, accounting parens, European decimals, and distinct same-day bankIds', () => {
    const twoColCsv = `Account Summary: Pacific Checking 4490-1821
Exported: 2026-04-30
Transaction Date,Check Number,Description,Memo,Withdrawal,Deposit,Balance
04/05/2026,,BALLARD MKT SEATTLE,Groceries,45.20,,1200.80
04/05/2026,,BALLARD MKT SEATTLE,Forgot milk,(45.20),0.00,1155.60
04/08/2026,1045,Metro Water,Utility bill,88.00,,1067.60
04/15/2026,,Northwind Payroll,Direct deposit,,2500.00,3567.60
`;

    const inferred = inferCsvImportProfile(twoColCsv);
    expect(inferred.profile.skipHeaderRows).toBe(3);
    expect(inferred.profile.amountMode).toBe('inflow-outflow');
    expect(inferred.profile.numberColumn).toBe(1);
    expect(inferred.profile.payeeColumn).toBe(2);
    expect(inferred.profile.memoColumn).toBe(3);
    expect(inferred.profile.outflowColumn).toBe(4);
    expect(inferred.profile.inflowColumn).toBe(5);
    expect(inferred.profile.dateFormat).toBe('MM/DD/YYYY');

    const parsed = parseBankCsvStatement(twoColCsv, inferred.profile);
    expect(parsed.candidates).toHaveLength(4);
    expect(eqRational(parsed.candidates[0].amount, parseRational('-45.20'))).toBe(true);
    expect(eqRational(parsed.candidates[1].amount, parseRational('-45.20'))).toBe(true);
    // Two same-day, same-amount purchases receive distinct deterministic bankIds
    expect(parsed.candidates[0].bankId).not.toBe(parsed.candidates[1].bankId);
    expect(parsed.candidates[2].number).toBe('1045');
    expect(eqRational(parsed.candidates[3].amount, parseRational('2500.00'))).toBe(true);

    // Semicolon European CSV with DD.MM.YYYY dates and `1.234,56` decimal commas
    const euroCsv = `Datum;Counterparty;Amount\n18.04.2026;SNCF Paris;-1.234,56\n`;
    const euroInferred = inferCsvImportProfile(euroCsv);
    expect(euroInferred.delimiter).toBe(';');
    expect(euroInferred.profile.dateFormat).toBe('DD.MM.YYYY');
    const euroParsed = parseBankCsvStatement(euroCsv, euroInferred.profile);
    expect(euroParsed.candidates[0].postDate).toBe('2026-04-18');
    expect(eqRational(euroParsed.candidates[0].amount, parseRational('-1234.56'))).toBe(true);
  });
});

describe('KMyMoney-style Statement Matcher, Batch Builder & Register CSV Export', () => {
  it('deduplicates bankId, matches uncleared splits (· -> C) by ±4d & check #, rejects mismatched check #, links opposite-sign transfers, and re-imports idempotently', () => {
    let state = createImportFixture();

    // 1. Existing already-imported transaction with FIT-ALREADY-1
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'cleared',
            bankId: 'FIT-ALREADY-1',
            value: rational(-30, 1),
            shares: rational(-30, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(30, 1),
            shares: rational(30, 1),
          },
        ],
      },
    });

    // 2. Hand-entered uncleared paper check #1042 dated 2026-03-25 (16 days before bank clear date!)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-03-25',
        commodity: 'USD',
        memo: 'Handwritten water check',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000002',
            number: '1042',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-125, 1),
            shares: rational(-125, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000011',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(125, 1),
            shares: rational(125, 1),
          },
        ],
      },
    });

    // 3. Hand-entered Check #1099 for -$50.00 (must NOT match imported Check #1100 for -$50.00!)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000003',
        postDate: '2026-04-11',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            number: '1099',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-50, 1),
            shares: rational(-50, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000012',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(50, 1),
            shares: rational(50, 1),
          },
        ],
      },
    });

    // 4. Credit Card statement already imported a +$450.00 payment into placeholder category A000012
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000004',
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'Online payment thank you',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000002',
            bankId: 'CC-PMT-450',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(450, 1),
            shares: rational(450, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000012',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-450, 1),
            shares: rational(-450, 1),
          },
        ],
      },
    });

    const ofx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260402<TRNAMT>-30.00<FITID>FIT-ALREADY-1<NAME>BALLARD MKT</STMTTRN>
<STMTTRN><TRNTYPE>CHECK<DTPOSTED>20260410<TRNAMT>-125.00<FITID>FIT-CHK-1042<CHECKNUM>01042<NAME>CHECK PAID 01042</STMTTRN>
<STMTTRN><TRNTYPE>CHECK<DTPOSTED>20260412<TRNAMT>-50.00<FITID>FIT-CHK-1100<CHECKNUM>1100<NAME>PTA MEMBERSHIP</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260413<TRNAMT>-450.00<FITID>FIT-AUTOPAY-450<NAME>REWARDS CARD AUTOPAY</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260415<TRNAMT>-72.40<FITID>FIT-GROC-72<NAME>POS BALLARD MKT #09<MEMO>Weekly groceries</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    const parsed = parseOfxStatement(ofx);
    const plan = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      candidates: parsed.candidates,
      defaultExpenseCategoryId: 'A000012',
    });

    expect(plan.duplicateCount).toBe(1);
    expect(plan.matchedExistingCount).toBe(1);
    expect(plan.linkedTransferCount).toBe(1);
    expect(plan.newCount).toBe(2);

    expect(plan.rows[0].disposition).toBe('duplicate');
    expect(plan.rows[1].disposition).toBe('match-existing');
    expect(plan.rows[1].matchedTransactionId).toBe('T000000000000000002');
    // Check #1100 must NOT match Check #1099!
    expect(plan.rows[2].disposition).toBe('new');
    expect(plan.rows[3].disposition).toBe('link-transfer');
    expect(plan.rows[3].matchedTransferAccountId).toBe('A000002');
    // Payee <MATCH> rule maps POS BALLARD MKT #09 -> P000001 -> Groceries (A000010)
    expect(plan.rows[4].disposition).toBe('new');
    expect(plan.rows[4].payeeId).toBe('P000001');
    expect(plan.rows[4].counterAccountId).toBe('A000010');

    const built = buildStatementImportBatchCommand(state, plan);
    expect(built.command).not.toBeNull();
    expect(built.createdPayeeCount).toBe(1); // Only "PTA MEMBERSHIP" created; "CHECK PAID 01042" & "REWARDS CARD AUTOPAY" did NOT pollute payees!
    expect(built.matchedExistingCount).toBe(1);
    expect(built.linkedTransferCount).toBe(1);
    expect(built.newTransactionCount).toBe(2);

    const after = applyLedgerCommand(state, built.command!);
    expect(Object.values(after.payees).map((p) => p.name)).toContain('PTA MEMBERSHIP');
    expect(Object.values(after.payees).map((p) => p.name)).not.toContain('CHECK PAID 01042');
    expect(Object.values(after.payees).map((p) => p.name)).not.toContain('REWARDS CARD AUTOPAY');

    // T2 promoted · -> C with FIT-CHK-1042 while keeping original Payee P000002 & memo
    const t2Split = after.transactions['T000000000000000002'].splits[0];
    expect(t2Split.reconcileState).toBe('cleared');
    expect(t2Split.bankId).toBe('FIT-CHK-1042');
    expect(t2Split.payeeId).toBe('P000002');

    // T4 rewired into a single balanced Checking <-> Rewards Card transfer with both bankIds
    const t4 = after.transactions['T000000000000000004'];
    expect(t4.splits.find((s) => s.accountId === 'A000002')?.bankId).toBe('CC-PMT-450');
    const t4CheckingSplit = t4.splits.find((s) => s.accountId === 'A000001');
    expect(t4CheckingSplit?.reconcileState).toBe('cleared');
    expect(t4CheckingSplit?.bankId).toBe('FIT-AUTOPAY-450');
    expect(eqRational(t4CheckingSplit!.shares, rational(-450, 1))).toBe(true);

    // Consistency check passes with 0 errors and 0 warnings
    expect(checkLedgerConsistency(after, { asOfDate: '2026-04-30' }).findings).toEqual([]);

    // Re-importing the exact same OFX file is 100% deduplicated (all 5 rows marked duplicate!)
    const secondPlan = evaluateStatementImport(after, {
      targetAccountId: 'A000001',
      candidates: parsed.candidates,
    });
    expect(secondPlan.duplicateCount).toBe(5);
    expect(buildStatementImportBatchCommand(after, secondPlan).command).toBeNull();
  });

  it('converts cross-currency category splits cleanly and exports formula-safe Account Register CSV', () => {
    let state = createImportFixture();
    const eurCsv = `Date,Payee,Memo,Amount\n2026-04-12,Boulangerie,=SUM(1+1),-50.00\n`;
    const inferred = inferCsvImportProfile(eurCsv);
    const parsed = parseBankCsvStatement(eurCsv, inferred.profile);

    const plan = evaluateStatementImport(state, {
      targetAccountId: 'A000003', // EUR account
      candidates: parsed.candidates,
      defaultExpenseCategoryId: 'A000010', // USD Groceries category (rate 1 EUR = 1.10 USD)
    });
    const built = buildStatementImportBatchCommand(state, plan);
    state = applyLedgerCommand(state, built.command!);

    expect(checkLedgerConsistency(state, { asOfDate: '2026-04-30' }).findings).toEqual([]);
    const bals = computeAccountBalances(state, '2026-04-30');
    expect(eqRational(bals.byAccount['A000003'].nativeTotal, rational(-50, 1))).toBe(true);
    expect(eqRational(bals.byAccount['A000010'].nativeTotal, rational(55, 1))).toBe(true);

    // Single-account Register CSV export escapes `=SUM(1+1)` formula cell and formats exact decimals
    const eurRows = computeAccountRegisterRows(state, 'A000003');
    const singleCsv = exportAccountRegisterCsv(state, eurRows);
    expect(singleCsv).toContain(
      'Date,Number,Payee,Category,Tags,Memo,Status,Amount,Balance,Currency',
    );
    expect(singleCsv).toContain(
      "2026-04-12,,Boulangerie,Groceries,,'=SUM(1+1),C,-50.00,-50.00,EUR",
    );

    // Multi-account filtered Register CSV export automatically adds leading Account column
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-13',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-20, 1),
            shares: rational(-20, 1),
          },
          {
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(20, 1),
            shares: rational(20, 1),
          },
        ],
      },
    });
    const allAcctRows = computeFilteredRegisterRows(state, {
      accountId: 'A000001',
      searchAllAccounts: true,
      statusFilter: 'all',
      query: '',
    });
    const multiCsv = exportAccountRegisterCsv(state, allAcctRows);
    expect(
      multiCsv.startsWith(
        'Account,Date,Number,Payee,Category,Tags,Memo,Status,Amount,Balance,Currency\n',
      ),
    ).toBe(true);
    expect(multiCsv).toContain('Euro Checking,2026-04-12');
    expect(multiCsv).toContain('Checking,2026-04-13');
  });

  it('guards DR/CR & prose amounts, headerless/Payment-Type CSVs, malformed OFX codepoints, missing FX rates, transfer false-positives, and fallback payee defaultAccountId', () => {
    // 1. Amount parser: contiguous DR/CR, ISO currency codes, Rs., and rejecting merchant prose
    expect(eqRational(parseStatementAmount('50.00DR')!, rational(-50, 1))).toBe(true);
    expect(eqRational(parseStatementAmount('50.00CR')!, rational(50, 1))).toBe(true);
    expect(eqRational(parseStatementAmount('100,000 IDR')!, rational(100000, 1))).toBe(true);
    expect(eqRational(parseStatementAmount('Rs. 500')!, rational(500, 1))).toBe(true);
    expect(parseStatementAmount('POS BALLARD MKT #04')).toBeNull();
    expect(parseStatementAmount('Apt 4/2')).toBeNull();

    // Headerless CSV picks `-64.25` as signedAmountColumn rather than `#04` in merchant prose
    const headerless = inferCsvImportProfile('2026-04-05,POS BALLARD MKT #04,-64.25\n');
    expect(headerless.profile.signedAmountColumn).toBe(2);
    expect(headerless.profile.payeeColumn).toBe(1);

    // `"Payment Type"` + `"Amount (USD)"` stays single signed column (`amountMode === 'signed'`)
    const paymentTypeCsv = inferCsvImportProfile(
      'Date,Payment Type,Merchant,Amount (USD)\n2026-04-05,Debit Card,Cafe,-12.50\n',
    );
    expect(paymentTypeCsv.profile.amountMode).toBe('signed');
    expect(paymentTypeCsv.profile.signedAmountColumn).toBe(3);

    // 2. Malformed/surrogate OFX numeric entities do not throw RangeError
    const badEntityOfx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260405<TRNAMT>-5.00<FITID>FIT-SURR<NAME>Shop &#x110000; &#xD800;</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    expect(parseOfxStatement(badEntityOfx).candidates[0].rawPayee).toBe('Shop &#x110000; &#xD800;');

    // 3. Missing FX rate blocks command instead of fabricating 1:1
    let state = createImportFixture();
    // 2026-03-15 is BEFORE the 2026-04-01 EUR->USD price quote
    const earlyEurCsv = parseBankCsvStatement(
      'Date,Payee,Amount\n2026-03-15,Cafe Paris,-25.00\n',
      inferCsvImportProfile('Date,Payee,Amount\n2026-03-15,Cafe Paris,-25.00\n').profile,
    );
    const missingFxPlan = evaluateStatementImport(state, {
      targetAccountId: 'A000003',
      candidates: earlyEurCsv.candidates,
      defaultExpenseCategoryId: 'A000010',
    });
    const missingFxBuilt = buildStatementImportBatchCommand(state, missingFxPlan);
    expect(missingFxBuilt.command).toBeNull();
    expect(missingFxBuilt.missingFxRowIndices).toEqual([0]);

    // 4. Hand-entered peer expense (no bankId) is NOT overwritten by link-transfer, and fallback category does NOT stamp Payee.defaultAccountId
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000090',
        postDate: '2026-04-10',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-80, 1),
            shares: rational(-80, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000012',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(80, 1),
            shares: rational(80, 1),
          },
        ],
      },
    });
    const depositCsv = parseBankCsvStatement(
      'Date,Payee,Amount\n2026-04-11,Client Rebate,80.00\n',
      inferCsvImportProfile('Date,Payee,Amount\n2026-04-11,Client Rebate,80.00\n').profile,
    );
    const depPlan = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      candidates: depositCsv.candidates,
      defaultIncomeCategoryId: 'A000020',
    });
    expect(depPlan.rows[0].disposition).toBe('new');
    // Overriding a non-transfer row to `link-transfer` degrades safely to `new`
    const forcedPlan = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      candidates: depositCsv.candidates,
      defaultIncomeCategoryId: 'A000020',
      overrides: new Map([[0, { disposition: 'link-transfer' }]]),
    });
    expect(forcedPlan.rows[0].disposition).toBe('new');
    const depBuilt = buildStatementImportBatchCommand(state, forcedPlan);
    const afterDep = applyLedgerCommand(state, depBuilt.command!);
    const createdRebatePayee = Object.values(afterDep.payees).find(
      (p) => p.name === 'Client Rebate',
    );
    expect(createdRebatePayee).toBeDefined();
    expect(createdRebatePayee?.defaultAccountId).toBeUndefined();
  });

  it('parses toll/transit CSV exports with "-" split-amount placeholders, trailing header commas, EXIT PLAZA payee, and ENTRY PLAZA memo', () => {
    const tollCsv = [
      'POSTED DATE,TRANSACTION DATE,TRANSACTION TIME,TOLL TAG # / PLATE #,EXIT PLAZA,EXIT LANE,ENTRY DATE/TIME,ENTRY PLAZA,ENTRY LANE,DEBIT(-),CREDIT(+),BALANCE,,,,,,,,,,,,,,,,,',
      '06/18/2026,06/18/2026,05:54:26 AM,-,Payments,-,-,-,-,-,$50.00,$66.05,',
      '06/17/2026,06/10/2026,02:57:09 PM,01010000000001,I-880 Dixon Landing SB,01,06/10/2026 02:35:40 PM,I-880 Washington/238 Zn SB,01,$19.50,-,$16.05,',
      '04/29/2026,04/29/2026,12:45:05 PM,ABC1234-CA,Dumbarton Bridge,05,-,-,-,$8.50,-,$26.80,',
    ].join('\n');

    const inferred = inferCsvImportProfile(tollCsv);
    // Trailing 17 empty commas trimmed down to the 12 real columns
    expect(inferred.headers).toHaveLength(12);
    expect(inferred.profile.amountMode).toBe('inflow-outflow');
    expect(inferred.profile.dateColumn).toBe(0); // POSTED DATE
    expect(inferred.profile.payeeColumn).toBe(4); // EXIT PLAZA
    expect(inferred.profile.memoColumn).toBe(7); // ENTRY PLAZA
    expect(inferred.profile.outflowColumn).toBe(9); // DEBIT(-)
    expect(inferred.profile.inflowColumn).toBe(10); // CREDIT(+)

    const parsed = parseBankCsvStatement(tollCsv, inferred.profile);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.skippedCount).toBe(0);
    expect(parsed.candidates).toHaveLength(3);

    expect(parsed.candidates[0]).toMatchObject({
      postDate: '2026-06-18',
      amount: rational(50, 1),
      rawPayee: 'Payments',
      rawMemo: '', // '-' stripped to blank
    });
    expect(parsed.candidates[1]).toMatchObject({
      postDate: '2026-06-17',
      amount: rational(-1950, 100),
      rawPayee: 'I-880 Dixon Landing SB',
      rawMemo: 'I-880 Washington/238 Zn SB',
    });
    expect(parsed.candidates[2]).toMatchObject({
      postDate: '2026-04-29',
      amount: rational(-850, 100),
      rawPayee: 'Dumbarton Bridge',
      rawMemo: '',
    });
  });

  it('handles camelCase headers, >8 row preambles, headerless CSVs, month-name dates, and text-scored fallback payee columns', () => {
    const longPreambleCsv = [
      ...Array.from({ length: 11 }, (_, i) => `Bank Export Metadata Line ${i + 1}`),
      'PostingDate,Timestamp,CounterpartyCode,MerchantText,TransactionAmount',
      'Jan 15, 2026,09:30 AM,99120,Corner Bakery,-14.75',
      '16-Feb-2026,01:15 PM,99121,Payroll Direct Deposit,1250.00',
    ].join('\n');

    // Quoted comma date test + camelCase header after 11 preamble rows
    const quotedDateCsv = longPreambleCsv.replace('Jan 15, 2026', '"Jan 15, 2026"');
    const inferred = inferCsvImportProfile(quotedDateCsv);
    expect(inferred.profile.skipHeaderRows).toBe(12);
    expect(inferred.profile.dateColumn).toBe(0);
    expect(inferred.profile.signedAmountColumn).toBe(4);
    expect(inferred.profile.payeeColumn).toBe(3); // MerchantText preferred over numeric CounterpartyCode / Timestamp

    const parsed = parseBankCsvStatement(quotedDateCsv, inferred.profile);
    expect(parsed.candidates).toHaveLength(2);
    expect(parsed.candidates[0]).toMatchObject({
      postDate: '2026-01-15',
      rawPayee: 'Corner Bakery',
      amount: rational(-1475, 100),
    });
    expect(parsed.candidates[1]).toMatchObject({
      postDate: '2026-02-16',
      rawPayee: 'Payroll Direct Deposit',
      amount: rational(1250, 1),
    });

    // Headerless CSV fallback picks date column 0, amount column 2, and text payee column 1
    const hlRaw = '20260305,Blue Bottle Coffee,-6.50\n"03/06/2026, 08:15 AM",Refund,6.50\n';
    const hlInferred = inferCsvImportProfile(hlRaw);
    expect(hlInferred.profile.skipHeaderRows).toBe(0);
    expect(hlInferred.profile.dateColumn).toBe(0);
    expect(hlInferred.profile.payeeColumn).toBe(1);
    expect(hlInferred.profile.signedAmountColumn).toBe(2);
    const hlParsed = parseBankCsvStatement(hlRaw, hlInferred.profile);
    expect(hlParsed.candidates).toHaveLength(2);
    expect(hlParsed.candidates[0].postDate).toBe('2026-03-05');
    expect(hlParsed.candidates[1].postDate).toBe('2026-03-06');

    // Account Name / Category Name do not steal payeeColumn from Description, and non-months / 8-digit IDs do not false-positive as dates
    const acctNameCsv =
      'Date,Account Name,Category Name,Description,Amount\n2026-04-01,Checking,Groceries,Trader Joes,-42.10\n';
    const acctNameInferred = inferCsvImportProfile(acctNameCsv);
    expect(acctNameInferred.profile.payeeColumn).toBe(3);
    expect(acctNameInferred.profile.categoryColumn).toBe(2);
    expect(
      parseBankCsvStatement(acctNameCsv, acctNameInferred.profile).candidates[0].rawPayee,
    ).toBe('Trader Joes');

    // Non-month words starting with 3-letter month prefixes & non-19xx/20xx 8-digit IDs do not parse as dates
    expect(parseCsvDate('Marriott 12, 2026')).toBeNull();
    expect(parseCsvDate('Market 05 2026')).toBeNull();
    expect(parseCsvDate('12340512')).toBeNull();
    expect(parseCsvDate('00120415')).toBeNull();
    expect(parseCsvDate('Sept 15, 2026')).toBe('2026-09-15');
    expect(parseCsvDate('September 15, 2026')).toBe('2026-09-15');

    // camelCase, snake_case, ALL-CAPS compound, and German *datum headers infer cleanly
    const camelSplitCsv =
      'TXDate,Payee,DebitAmount,Credit_Amount\n2026-04-02,Coffee,5.25,\n2026-04-03,Refund,,5.25\n';
    const camelSplitInferred = inferCsvImportProfile(camelSplitCsv);
    expect(camelSplitInferred.profile.amountMode).toBe('inflow-outflow');
    expect(camelSplitInferred.profile.outflowColumn).toBe(2);
    expect(camelSplitInferred.profile.inflowColumn).toBe(3);

    const allCapsCsv =
      'TXDATE,PAYEE,DEBITAMOUNT,CREDITAMOUNT\n2026-04-02,Coffee,5.25,\n2026-04-03,Refund,,5.25\n';
    const allCapsInferred = inferCsvImportProfile(allCapsCsv);
    expect(allCapsInferred.profile.skipHeaderRows).toBe(1);
    expect(allCapsInferred.profile.dateColumn).toBe(0);
    expect(allCapsInferred.profile.amountMode).toBe('inflow-outflow');
    expect(allCapsInferred.profile.outflowColumn).toBe(2);
    expect(allCapsInferred.profile.inflowColumn).toBe(3);

    const germanCsv = 'Buchungsdatum;Counterparty;Amount\n2026-04-02;Baeckerei;-8.40\n';
    const germanInferred = inferCsvImportProfile(germanCsv);
    expect(germanInferred.profile.skipHeaderRows).toBe(1);
    expect(germanInferred.profile.dateColumn).toBe(0);
    expect(germanInferred.profile.payeeColumn).toBe(1);
    expect(germanInferred.profile.signedAmountColumn).toBe(2);
  });
});
