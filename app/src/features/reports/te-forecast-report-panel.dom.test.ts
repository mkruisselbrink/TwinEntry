// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM tests for `<te-forecast-report-panel>`, Forecast catalog & pivot integration
 * in `<te-reports-view>`, Forecast config toggles in `<te-report-config-dialog>`,
 * and `WorkspaceRouterController` deep-link methods under `happy-dom`.
 */

import {
  applyLedgerCommand,
  createEmptyLedgerState,
  rational,
  type LedgerState,
} from '@twinentry/core';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspaceRouterController } from '../../routing/workspace-router-controller.js';
import './te-forecast-report-panel.js';
import type { TeForecastReportPanel } from './te-forecast-report-panel.js';
import './te-report-config-dialog.js';
import type { TeReportConfigDialog } from './te-report-config-dialog.js';
import './te-reports-view.js';
import type { TeReportsView } from './te-reports-view.js';

function createForecastTestLedger(): {
  state: LedgerState;
  checkingId: string;
  cardId: string;
  groceriesId: string;
  budgetId: string;
  savedForecastId: string;
} {
  let state = createEmptyLedgerState('USD', '2026-04-15');

  const resChk = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      name: 'Main Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: true,
      balanceLimits: {
        minBalanceEarly: rational(500, 1),
        minBalanceAbsolute: rational(100, 1),
      },
    },
  });
  state = resChk;
  const checkingId = Object.keys(state.accounts).find(
    (id) => state.accounts[id].name === 'Main Checking',
  )!;

  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      name: 'Rewards Card',
      type: 'credit-card',
      parentId: 'AStd::Liability',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
      balanceLimits: {
        maxCreditEarly: rational(1000, 1),
        maxCreditAbsolute: rational(1500, 1),
      },
    },
  });
  const cardId = Object.keys(state.accounts).find(
    (id) => state.accounts[id].name === 'Rewards Card',
  )!;

  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      name: 'Groceries',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  const groceriesId = Object.keys(state.accounts).find(
    (id) => state.accounts[id].name === 'Groceries',
  )!;

  // Opening balances as of 2026-04-10: Checking $600, Card $800 owed
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-10',
      commodity: 'USD',
      splits: [
        {
          accountId: checkingId,
          value: rational(600, 1),
          shares: rational(600, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
        {
          accountId: groceriesId,
          value: rational(-600, 1),
          shares: rational(-600, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
      ],
    },
  });

  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-10',
      commodity: 'USD',
      splits: [
        {
          accountId: cardId,
          value: rational(-800, 1),
          shares: rational(-800, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
        {
          accountId: groceriesId,
          value: rational(800, 1),
          shares: rational(800, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
      ],
    },
  });

  // Scheduled monthly grocery bill ($550) on 2026-04-20 -> drops checking to $50 (triggers min-early + min-absolute)
  state = applyLedgerCommand(state, {
    type: 'upsert-schedule',
    schedule: {
      name: 'Monthly Groceries',
      type: 'bill',
      occurrence: 'monthly',
      occurrenceMultiplier: 1,
      startDate: '2026-04-20',
      nextDueDate: '2026-04-20',
      weekendOption: 'move-nothing',
      fixed: true,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: '',
        postDate: '2026-04-20',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: checkingId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-550, 1),
            shares: rational(-550, 1),
          },
          {
            id: 'S0002',
            accountId: groceriesId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(550, 1),
            shares: rational(550, 1),
          },
        ],
      },
    },
  });

  // Future card charge on 2026-04-25 ($800) -> $1,600 owed (triggers max-credit-early + max-credit-absolute)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-25',
      commodity: 'USD',
      splits: [
        {
          accountId: cardId,
          value: rational(-800, 1),
          shares: rational(-800, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
        {
          accountId: groceriesId,
          value: rational(800, 1),
          shares: rational(800, 1),
          reconcileState: 'not-reconciled',
          tagIds: [],
        },
      ],
    },
  });

  state = applyLedgerCommand(state, {
    type: 'upsert-budget',
    budget: {
      name: '2026 Household Budget',
      startDate: '2026-01-01',
      allocations: {
        [groceriesId]: {
          accountId: groceriesId,
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(400, 1) },
        },
      },
    },
  });
  const budgetId = Object.keys(state.budgets)[0]!;

  state = applyLedgerCommand(state, {
    type: 'upsert-report',
    report: {
      name: 'Saved Forecast Pivot',
      kind: 'forecast',
      group: 'Forecast',
      favorite: true,
      dateLock: 'last3tonext3months',
      interval: 'month',
      includeForecast: true,
      includeSchedules: true,
      includeActuals: true,
      includeMovingAverage: false,
    },
  });
  const savedForecastId = Object.keys(state.reports)[0]!;

  return { state, checkingId, cardId, groceriesId, budgetId, savedForecastId };
}

function createFakeHost(): ReactiveControllerHost {
  return {
    addController(_c: ReactiveController) {},
    removeController(_c: ReactiveController) {},
    requestUpdate() {},
    updateComplete: Promise.resolve(true),
  };
}

describe('M4.1 Cash Flow Forecast UI & Deep-Link Routing', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.remove();
  });

  it('renders 5 accessible tabs, M3 alert badges, controls, and CSV export in <te-forecast-report-panel>', async () => {
    const fix = createForecastTestLedger();
    const el = document.createElement('te-forecast-report-panel') as TeForecastReportPanel;
    el.ledgerState = fix.state;
    el.referenceDate = '2026-04-15';
    document.body.appendChild(el);
    mounted.push(el);
    await el.updateComplete;

    // 1. Summary tab shows M3 balance limit alerts
    expect(el.renderRoot.querySelector('[data-testid="forecast-alerts-banner"]')).not.toBeNull();
    expect(
      el.renderRoot.querySelector(`[data-testid="forecast-alert-${fix.checkingId}-min-absolute"]`),
    ).not.toBeNull();
    expect(
      el.renderRoot.querySelector(
        `[data-testid="forecast-alert-${fix.cardId}-max-credit-absolute"]`,
      ),
    ).not.toBeNull();
    expect(
      el.renderRoot.querySelector(`[data-testid="forecast-summary-row-${fix.checkingId}"]`),
    ).not.toBeNull();

    // 2. Keyboard navigation across all 5 tabs via handleTablistKeydown
    const tabIds = ['summary', 'details', 'advanced', 'budget', 'chart'] as const;
    const summaryTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-tab-summary"]',
    )!;
    summaryTab.focus();
    summaryTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;
    expect(
      el.renderRoot.querySelector(
        '[data-testid="forecast-panel-details"] te-forecast-details-table',
      ),
    ).not.toBeNull();

    const detailsTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-tab-details"]',
    )!;
    detailsTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;
    expect(
      el.renderRoot.querySelector(
        '[data-testid="forecast-panel-advanced"] te-forecast-details-table',
      ),
    ).not.toBeNull();

    const advTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-tab-advanced"]',
    )!;
    advTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;
    const budgetTable = el.renderRoot.querySelector(
      '[data-testid="forecast-panel-budget"] te-forecast-budget-table',
    );
    expect(budgetTable).not.toBeNull();

    const budgetTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-tab-budget"]',
    )!;
    budgetTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await el.updateComplete;
    expect(
      el.renderRoot.querySelector('[data-testid="forecast-panel-chart"] te-financial-chart'),
    ).not.toBeNull();

    const chartTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-tab-chart"]',
    )!;
    chartTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await el.updateComplete;
    expect(summaryTab.getAttribute('aria-selected')).toBe('true');
    for (const id of tabIds) {
      expect(el.renderRoot.querySelector(`[data-testid="forecast-tab-${id}"]`)).not.toBeNull();
    }

    // 3. Method, cycle, horizon controls + CSV export
    const maBtn = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="forecast-method-moving-average"]',
    )!;
    maBtn.click();
    await el.updateComplete;
    expect(maBtn.getAttribute('aria-pressed')).toBe('true');
    expect(el.renderRoot.querySelector('[data-testid="forecast-history-select"]')).not.toBeNull();

    const cycleSel = el.renderRoot.querySelector<HTMLSelectElement>(
      '[data-testid="forecast-cycle-select"]',
    )!;
    cycleSel.value = '14';
    cycleSel.dispatchEvent(new Event('change'));
    await el.updateComplete;

    const csv = el.buildCsv();
    expect(csv).toContain('Main Checking');
    expect(csv).toContain('Cycle 1');
  });

  it('integrates Forecast catalog group, omits period bar for built-in Forecast, shows period bar + pivot for saved Forecast, and supports deep-link targets', async () => {
    const fix = createForecastTestLedger();
    const view = document.createElement('te-reports-view') as TeReportsView;
    view.ledgerState = fix.state;
    view.referenceDate = '2026-04-15';
    view.forecastTarget = { seq: 1 };
    document.body.appendChild(view);
    mounted.push(view);
    await view.updateComplete;

    // Deep-linked to built-in Forecast -> omits <te-report-period-bar> & mounts <te-forecast-report-panel>
    expect(view.renderRoot.querySelector('te-report-period-bar')).toBeNull();
    const canvas = view.renderRoot.querySelector('te-report-canvas')!;
    await canvas.updateComplete;
    expect(canvas.renderRoot.querySelector('te-forecast-report-panel')).not.toBeNull();

    // Catalog includes Forecast group & saved report
    const catalog = view.renderRoot.querySelector('te-reports-catalog')!;
    await catalog.updateComplete;
    expect(
      catalog.renderRoot.querySelector('[data-testid="catalog-group-forecast"]'),
    ).not.toBeNull();
    expect(catalog.renderRoot.querySelector('[data-testid="report-tab-forecast"]')).not.toBeNull();

    // Deep-link to saved Forecast Pivot report -> shows <te-report-period-bar> & mounts <te-summary-report-panel>
    view.savedReportTarget = { reportId: fix.savedForecastId, seq: 1 };
    await view.updateComplete;
    await canvas.updateComplete;
    expect(view.renderRoot.querySelector('te-report-period-bar')).not.toBeNull();
    const summaryPanel = canvas.renderRoot.querySelector('te-summary-report-panel')!;
    expect(summaryPanel).not.toBeNull();
    await summaryPanel.updateComplete;
    expect(summaryPanel.renderRoot.querySelector('te-pivot-report-table')).not.toBeNull();
    // Saved 'forecast' pivot hides Pivot Grid / Timeline switcher so it cannot trap in 5-tab mode
    expect(summaryPanel.renderRoot.querySelector('[data-testid="report-layout-pivot"]')).toBeNull();
    expect(
      summaryPanel.renderRoot.querySelector('[data-testid="report-layout-timeline"]'),
    ).toBeNull();

    // Forecast-enabled chart uses multi-series pivot data even when detailLevel is 'groups' or 'total'
    summaryPanel.detailLevel = 'total';
    await summaryPanel.updateComplete;
    const nwChart = summaryPanel.renderRoot.querySelector('te-financial-chart')!;
    expect(nwChart).not.toBeNull();
    expect(nwChart.mode).toBe('multi-series');
    expect(nwChart.series.map((s) => s.key)).toEqual(['__grand_total__']);

    summaryPanel.reportKind = 'income-expense';
    summaryPanel.detailLevel = 'groups';
    summaryPanel.includeForecast = true;
    summaryPanel.includeSchedules = true;
    await summaryPanel.updateComplete;
    const ieChart = summaryPanel.renderRoot.querySelector('te-financial-chart')!;
    expect(ieChart.mode).toBe('multi-series');
    expect(ieChart.series.some((s) => s.key === 'expense')).toBe(true);

    // Router controller openForecastReport & openSavedReport produce mutually exclusive targets
    const router = new WorkspaceRouterController(
      createFakeHost(),
      '?view=home&demo=1&demoDate=2026-04-15',
    );
    router.openForecastReport();
    expect(router.activeView).toBe('reports');
    expect(router.forecastReportTarget?.seq).toBe(1);
    expect(router.savedReportTarget).toBeUndefined();

    router.openSavedReport(fix.savedForecastId);
    expect(router.activeView).toBe('reports');
    expect(router.savedReportTarget).toEqual({ reportId: fix.savedForecastId, seq: 1 });
    expect(router.forecastReportTarget).toBeUndefined();
  });

  it('exposes Forecast pivot toggles in <te-report-config-dialog>', async () => {
    const fix = createForecastTestLedger();
    const dlg = document.createElement('te-report-config-dialog') as TeReportConfigDialog;
    dlg.ledgerState = fix.state;
    dlg.referenceDate = '2026-04-15';
    dlg.initialDraft = {
      name: 'Forecast Pivot Test',
      comment: '',
      kind: 'net-worth',
      favorite: false,
      interval: 'month',
      groupBy: 'account',
      accountBalanceGroupBy: 'type',
      hideTransactions: false,
      detailLevel: 'all',
      chartType: 'line',
      showChart: true,
      convertCurrency: true,
      showRowTotals: false,
      showColumnTotals: true,
      includeUnused: false,
      skipZero: false,
      negateExpenses: false,
      includeForecast: true,
      includeSchedules: true,
      includeActuals: true,
      includeMovingAverage: false,
      forecastHistoryDays: 90,
      filter: {},
    };
    dlg.open = true;
    document.body.appendChild(dlg);
    mounted.push(dlg);
    await dlg.updateComplete;

    const incForecast = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="report-cfg-include-forecast"]',
    )!;
    const incSched = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="report-cfg-include-schedules"]',
    )!;
    const incActuals = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="report-cfg-include-actuals"]',
    )!;
    const incMa = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="report-cfg-include-moving-average"]',
    )!;

    expect(incForecast.checked).toBe(true);
    expect(incSched.checked).toBe(true);
    expect(incActuals.checked).toBe(true);
    expect(incMa.checked).toBe(false);

    // Toggling Moving Average automatically switches off Include Schedules & shows History Days input
    incMa.checked = true;
    incMa.dispatchEvent(new Event('change'));
    await dlg.updateComplete;
    expect(incSched.checked).toBe(false);
    expect(
      dlg.renderRoot.querySelector('[data-testid="report-cfg-forecast-history-days"]'),
    ).not.toBeNull();
  });
});
