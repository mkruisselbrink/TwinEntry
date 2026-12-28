// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM tests for M4.2 Reports Catalog & Config integration (`<te-reports-view>`,
 * `<te-report-config-dialog>`), `<te-tax-transactions-report>`, `<te-cash-flow-report>`,
 * and `<te-investment-performance-report>` under `happy-dom`.
 */

import {
  applyLedgerCommand,
  createEmptyLedgerState,
  rational,
  type LedgerCommandInput,
  type LedgerState,
} from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import { canExportReportCsv } from './report-config-drafts.js';
import './te-cash-flow-report.js';
import './te-investment-performance-report.js';
import './te-report-config-dialog.js';
import type { TeReportConfigDialog } from './te-report-config-dialog.js';
import './te-reports-view.js';
import type { TeReportsView } from './te-reports-view.js';
import './te-tax-transactions-report.js';
import type { TeTaxTransactionsReport } from './te-tax-transactions-report.js';

function buildM42UiTestLedger(): {
  state: LedgerState;
  checkingId: string;
  savingsId: string;
  salaryId: string;
  charityId: string;
  groceriesId: string;
  stockAcctId: string;
  payeeId: string;
} {
  let state = createEmptyLedgerState('USD', '2026-04-15');

  const upsertAcct = (
    account: Extract<LedgerCommandInput, { type: 'upsert-account' }>['account'],
  ): string => {
    const prevIds = new Set(Object.keys(state.accounts));
    state = applyLedgerCommand(state, { type: 'upsert-account', account });
    return Object.keys(state.accounts).find((id) => !prevIds.has(id))!;
  };

  const checkingId = upsertAcct({
    name: 'Main Checking',
    type: 'checking',
    parentId: 'AStd::Asset',
    institutionId: null,
    currencyId: 'USD',
    closed: false,
    favorite: false,
  });
  const savingsId = upsertAcct({
    name: 'High Yield Savings',
    type: 'savings',
    parentId: 'AStd::Asset',
    institutionId: null,
    currencyId: 'USD',
    closed: false,
    favorite: false,
  });
  const salaryId = upsertAcct({
    name: 'Salary',
    type: 'income',
    parentId: 'AStd::Income',
    institutionId: null,
    currencyId: 'USD',
    closed: false,
    favorite: false,
    taxRelated: true,
  });
  const charityId = upsertAcct({
    name: 'Charitable Donations',
    type: 'expense',
    parentId: 'AStd::Expense',
    institutionId: null,
    currencyId: 'USD',
    closed: false,
    favorite: false,
    taxRelated: true,
  });
  const groceriesId = upsertAcct({
    name: 'Groceries',
    type: 'expense',
    parentId: 'AStd::Expense',
    institutionId: null,
    currencyId: 'USD',
    closed: false,
    favorite: false,
  });

  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: { name: 'Acme Employer' },
  });
  const payeeId = Object.keys(state.payees)[0]!;

  // Salary inflow (+3000)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-02-01',
      commodity: 'USD',
      memo: 'Feb Paycheck',
      splits: [
        {
          accountId: checkingId,
          payeeId,
          value: rational(3000, 1),
          shares: rational(3000, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
        {
          accountId: salaryId,
          payeeId,
          value: rational(-3000, 1),
          shares: rational(-3000, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
      ],
    },
  });

  // Tax-deductible charity outflow (-200)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-02-15',
      commodity: 'USD',
      memo: 'Annual Gift',
      splits: [
        {
          accountId: checkingId,
          value: rational(-200, 1),
          shares: rational(-200, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
        {
          accountId: charityId,
          value: rational(200, 1),
          shares: rational(200, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
      ],
    },
  });

  // Non-tax grocery outflow (-150)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-03-01',
      commodity: 'USD',
      splits: [
        {
          accountId: checkingId,
          value: rational(-150, 1),
          shares: rational(-150, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
        {
          accountId: groceriesId,
          value: rational(150, 1),
          shares: rational(150, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
      ],
    },
  });

  // Internal liquid transfer Checking -> Savings ($500) - should be excluded from Cash Flow
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-03-05',
      commodity: 'USD',
      memo: 'Transfer to Savings',
      splits: [
        {
          accountId: checkingId,
          value: rational(-500, 1),
          shares: rational(-500, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
        {
          accountId: savingsId,
          value: rational(500, 1),
          shares: rational(500, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
      ],
    },
  });

  // Investment brokerage + security holding
  const invId = upsertAcct({
    name: 'Brokerage',
    type: 'investment',
    parentId: 'AStd::Asset',
    institutionId: null,
    currencyId: 'USD',
    brokerageAccountId: checkingId,
    closed: false,
    favorite: false,
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-security',
    security: {
      name: 'Vanguard Total Stock ETF',
      symbol: 'VTI',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  const secId = Object.keys(state.securities)[0]!;
  const stockAcctId = upsertAcct({
    name: 'VTI',
    type: 'stock',
    parentId: invId,
    institutionId: null,
    currencyId: secId,
    closed: false,
    favorite: false,
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-price',
    price: {
      fromId: secId,
      toId: 'USD',
      date: '2026-01-01',
      rate: rational(100, 1),
      source: 'User',
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-price',
    price: {
      fromId: secId,
      toId: 'USD',
      date: '2026-04-15',
      rate: rational(110, 1),
      source: 'User',
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-01-10',
      commodity: 'USD',
      splits: [
        {
          accountId: stockAcctId,
          action: 'buy-shares',
          value: rational(1000, 1),
          shares: rational(10, 1),
          price: rational(100, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
        {
          accountId: checkingId,
          value: rational(-1000, 1),
          shares: rational(-1000, 1),
          reconcileState: 'cleared',
          tagIds: [],
        },
      ],
    },
  });

  return { state, checkingId, savingsId, salaryId, charityId, groceriesId, stockAcctId, payeeId };
}

describe('M4.2 Catalog Reports UI', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.remove();
  });

  it('wires Tax Transactions, Cash Flow, and Investment Holdings & IRR in <te-reports-view> with period bar & CSV', async () => {
    const fix = buildM42UiTestLedger();
    expect(canExportReportCsv('tax-transactions')).toBe(true);
    expect(canExportReportCsv('cash-flow')).toBe(true);
    expect(canExportReportCsv('investment-performance')).toBe(true);

    const view = document.createElement('te-reports-view') as TeReportsView;
    view.ledgerState = fix.state;
    view.referenceDate = '2026-04-15';
    document.body.appendChild(view);
    mounted.push(view);
    await view.updateComplete;

    const catalog = view.renderRoot.querySelector('te-reports-catalog')!;
    await catalog.updateComplete;
    const canvas = view.renderRoot.querySelector('te-report-canvas')!;

    // 1. Tax Transactions
    catalog.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="report-tab-tax-transactions"]')!
      .click();
    await view.updateComplete;
    await canvas.updateComplete;
    expect(view.renderRoot.querySelector('te-report-period-bar')).not.toBeNull();
    const taxPanel = canvas.renderRoot.querySelector('te-tax-transactions-report')!;
    expect(taxPanel).not.toBeNull();
    await taxPanel.updateComplete;
    expect(
      taxPanel.renderRoot.querySelector('[data-testid="tax-report-kpi-income"]')?.textContent,
    ).toContain('3,000.00');
    expect(
      taxPanel.renderRoot.querySelector('[data-testid="tax-report-kpi-expense"]')?.textContent,
    ).toContain('200.00');

    // Toggle group-by Payee and verify drilldown event
    taxPanel.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="tax-report-group-payee"]')!
      .click();
    await view.updateComplete;
    await canvas.updateComplete;
    await taxPanel.updateComplete;
    expect(
      taxPanel.renderRoot.querySelector(`[data-testid="tax-report-group-${fix.payeeId}"]`),
    ).not.toBeNull();

    const drillEvents: Array<{ accountId: string; transactionId?: string; splitId?: string }> = [];
    view.addEventListener('open-account-ledger', (e) => {
      drillEvents.push(
        (e as CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>).detail,
      );
    });
    taxPanel.renderRoot
      .querySelector<HTMLTableRowElement>('[data-testid="tax-report-row"]')!
      .click();
    expect(drillEvents.length).toBe(1);
    const taxDrill = drillEvents[0]!;
    expect(taxDrill.accountId).toBe(fix.checkingId);
    const taxSplit = fix.state.transactions[taxDrill.transactionId!]?.splits.find(
      (s) => s.id === taxDrill.splitId,
    );
    expect(taxSplit?.accountId).toBe(taxDrill.accountId);

    // 2. Cash Flow (Liquidity)
    catalog.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="report-tab-cash-flow"]')!
      .click();
    await view.updateComplete;
    await canvas.updateComplete;
    expect(view.renderRoot.querySelector('te-report-period-bar')).not.toBeNull();
    const cfPanel = canvas.renderRoot.querySelector('te-cash-flow-report')!;
    expect(cfPanel).not.toBeNull();
    await cfPanel.updateComplete;
    expect(
      cfPanel.renderRoot.querySelector('[data-testid="cash-flow-kpi-inflows"]')?.textContent,
    ).toContain('3,000.00');
    expect(
      cfPanel.renderRoot.querySelector('[data-testid="cash-flow-kpi-outflows"]')?.textContent,
    ).toContain('1,350.00');
    expect(
      cfPanel.renderRoot.querySelector('[data-testid="cash-flow-excluded-count"]')?.textContent,
    ).toContain('1');
    cfPanel.renderRoot.querySelector<HTMLTableRowElement>('[data-testid="cash-flow-row"]')!.click();
    expect(drillEvents.length).toBe(2);
    const cfDrill = drillEvents[1]!;
    expect(cfDrill.accountId).toBe(fix.checkingId);
    const cfSplit = fix.state.transactions[cfDrill.transactionId!]?.splits.find(
      (s) => s.id === cfDrill.splitId,
    );
    expect(cfSplit?.accountId).toBe(cfDrill.accountId);

    // 3. Investment Holdings & IRR
    catalog.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="report-tab-investment-performance"]')!
      .click();
    await view.updateComplete;
    await canvas.updateComplete;
    expect(view.renderRoot.querySelector('te-report-period-bar')).not.toBeNull();
    const invPanel = canvas.renderRoot.querySelector('te-investment-performance-report')!;
    expect(invPanel).not.toBeNull();
    await invPanel.updateComplete;
    expect(
      invPanel.renderRoot.querySelector(`[data-testid="inv-perf-row-${fix.stockAcctId}"]`),
    ).not.toBeNull();
    expect(
      invPanel.renderRoot.querySelector('[data-testid="inv-perf-portfolio-total"]')?.textContent,
    ).toContain('1,100.00');

    // Toggle Security Type grouping
    invPanel.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="inv-perf-group-security-type"]')!
      .click();
    await view.updateComplete;
    await canvas.updateComplete;
    await invPanel.updateComplete;
    expect(invPanel.renderRoot.querySelector('[data-testid="inv-perf-group-etf"]')).not.toBeNull();

    invPanel.renderRoot
      .querySelector<HTMLTableRowElement>(`[data-testid="inv-perf-row-${fix.stockAcctId}"]`)!
      .click();
    expect(drillEvents.at(-1)?.accountId).toBe(fix.stockAcctId);
  });

  it('shows empty-state guidance in <te-tax-transactions-report> when no categories are Tax-related', async () => {
    const empty = createEmptyLedgerState('USD', '2026-04-15');
    const el = document.createElement('te-tax-transactions-report') as TeTaxTransactionsReport;
    el.ledgerState = empty;
    el.startDate = '2026-01-01';
    el.endDate = '2026-04-15';
    document.body.appendChild(el);
    mounted.push(el);
    await el.updateComplete;

    const emptyGuide = el.renderRoot.querySelector(
      '[data-testid="tax-report-empty-no-categories"]',
    );
    expect(emptyGuide).not.toBeNull();
    expect(emptyGuide?.textContent).toContain('Tax-related');
  });

  it('exposes groupBy selectors for tax-transactions and investment-performance in <te-report-config-dialog>', async () => {
    const fix = buildM42UiTestLedger();
    const dlg = document.createElement('te-report-config-dialog') as TeReportConfigDialog;
    dlg.ledgerState = fix.state;
    dlg.referenceDate = '2026-04-15';
    dlg.initialDraft = {
      name: 'Tax Config Test',
      comment: '',
      kind: 'tax-transactions',
      favorite: false,
      interval: 'month',
      groupBy: 'category',
      accountBalanceGroupBy: 'type',
      investmentGroupBy: 'account',
      hideTransactions: false,
      detailLevel: 'all',
      chartType: 'none',
      showChart: false,
      convertCurrency: true,
      showRowTotals: false,
      showColumnTotals: true,
      includeUnused: false,
      skipZero: false,
      negateExpenses: false,
      filter: {},
    };
    dlg.open = true;
    document.body.appendChild(dlg);
    mounted.push(dlg);
    await dlg.updateComplete;

    const taxSel = dlg.renderRoot.querySelector<HTMLSelectElement>(
      '[data-testid="report-cfg-tax-group-by"]',
    );
    expect(taxSel).not.toBeNull();

    const kindSel = dlg.renderRoot.querySelector<HTMLSelectElement>(
      '[data-testid="report-cfg-kind"]',
    )!;
    kindSel.value = 'investment-performance';
    kindSel.dispatchEvent(new Event('change'));
    await dlg.updateComplete;
    expect(dlg.renderRoot.querySelector('[data-testid="report-cfg-inv-group-by"]')).not.toBeNull();
  });
});
