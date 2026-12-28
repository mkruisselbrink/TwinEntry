// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` (`ReportViewController`) managing active report selection,
 * date range presets/fiscal calendar bounds, layout/chart options, config dialog drafts,
 * and CSV export for `<te-reports-view>`.
 */

import {
  buildPeriodBuckets,
  getLedgerDateBounds,
  isEmptyTransactionFilter,
  parseIsoDateParts,
  resolveAutoReportInterval,
  resolveEffectivePivotLayout,
  resolveFiscalOrCalendarYearRange,
  resolveReportRangePreset,
  type IsoDate,
  type LedgerDateBounds,
  type LedgerState,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type ResolvedReportDateRange,
  type SavedReportConfig,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { hydrateSavedReportConfig } from '@twinentry/kmy';
import type { PropertyValues, ReactiveController, ReactiveControllerHost } from 'lit';
import { downloadTextFile } from 'stagebus/utils';
import { emitLedgerCommand } from '../../state/command-event.js';
import {
  PRESET_TO_DATELOCK,
  buildReportConfigDraft,
  buildReportExportFilename,
  buildReportSummaryCsvText,
  buildUpsertReportCommand,
  computeSteppedFiscalYear,
  defaultGroupingForKind,
  defaultPresentationForKind,
  groupingFromDraft,
  groupingFromSavedReport,
  normalizeSavedReportFilter,
  persistFiscalMonth,
  presentationFromDraft,
  presentationFromSavedReport,
  readInitialFiscalMonth,
  resolveSavedReportDateRange,
  type ReportGroupingOptions,
  type ReportPresentationOptions,
} from './report-config-drafts.js';
import type { ReportConfigDraft } from './te-report-config-dialog.js';

/** Target payload for opening the Reconciliation Statement Report from a ledger or history dialog. */
export interface ReconciliationReportTarget {
  readonly accountId: string;
  readonly statementDate: IsoDate;
  readonly seq: number;
}

/** Target payload for opening the Budget vs. Actual Report for a specific budget. */
export interface BudgetReportTarget {
  readonly budgetId: string;
  readonly seq: number;
}

/** Target payload for opening Itemized Transactions pre-populated from Global Find Transactions. */
export interface PendingReportFilterTarget {
  readonly filter: TransactionFilterSpec;
  readonly seq: number;
}

/** Target payload for deep-linking directly to the built-in Cash Flow Forecast report. */
export interface ForecastReportTarget {
  readonly seq: number;
}

/** Target payload for deep-linking directly to a specific saved report (e.g. from Home Favorites). */
export interface SavedReportTarget {
  readonly reportId: string;
  readonly seq: number;
}

/** Host property snapshot passed from `<te-reports-view>` during `willUpdate`. */
export interface ReportViewInputs {
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly reconciliationTarget?: ReconciliationReportTarget;
  readonly budgetTarget?: BudgetReportTarget;
  readonly pendingFilterTarget?: PendingReportFilterTarget;
  readonly forecastTarget?: ForecastReportTarget;
  readonly savedReportTarget?: SavedReportTarget;
}

/**
 * Reactive controller owning report selection, date range presets, layout toggles,
 * saved-report config drafts, and CSV export for `<te-reports-view>`.
 */
export class ReportViewController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;

  public ledgerState!: LedgerState;
  public referenceDate: IsoDate = '';

  public reportKind: ReportKind = 'income-expense';
  public activeSavedReportId: string | null = null;
  public catalogCollapsed = false;
  public activePreset: ReportRangePresetId = 'ytd';
  public activeDateLock: string | undefined = 'yeartodate';
  public selectedYearStart: number | null = null;
  public fiscalStartMonth = 1;
  private fiscalMonthInitialized = false;
  private rangeInitialized = false;
  public openEndedStart = false;
  public openEndedEnd = false;
  public startDate: IsoDate = '';
  public endDate: IsoDate = '';
  public activeFilter: TransactionFilterSpec = {};
  public grouping: ReportGroupingOptions = defaultGroupingForKind();
  public presentation: ReportPresentationOptions = defaultPresentationForKind('income-expense');
  public configDialogOpen = false;
  public configDialogTab: 'layout' | 'filters' = 'layout';
  public configDialogDraft?: ReportConfigDraft;

  private lastPendingFilterSeq = 0;
  private lastForecastSeq = 0;
  private lastSavedReportSeq = 0;

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this.host = host;
    this.host.addController(this);
  }

  public hostConnected(): void {}

  public hostDisconnected(): void {}

  /** Synchronizes incoming host properties during `willUpdate`. */
  public syncInputs(inputs: ReportViewInputs, changed: PropertyValues): void {
    this.ledgerState = inputs.ledgerState;
    this.referenceDate = inputs.referenceDate;

    if (changed.has('reconciliationTarget') && inputs.reconciliationTarget) {
      this.activeSavedReportId = null;
      this.reportKind = 'reconciliation';
    }
    if (changed.has('budgetTarget') && inputs.budgetTarget) {
      this.activeSavedReportId = null;
      this.reportKind = 'budget-vs-actual';
    }
    if (
      changed.has('forecastTarget') &&
      inputs.forecastTarget &&
      inputs.forecastTarget.seq !== this.lastForecastSeq
    ) {
      this.lastForecastSeq = inputs.forecastTarget.seq;
      this.selectBuiltinReport('forecast', false);
    }
    if (
      changed.has('savedReportTarget') &&
      inputs.savedReportTarget &&
      inputs.savedReportTarget.seq !== this.lastSavedReportSeq
    ) {
      this.lastSavedReportSeq = inputs.savedReportTarget.seq;
      const targetRep = this.ledgerState?.reports?.[inputs.savedReportTarget.reportId];
      if (targetRep) {
        this.selectSavedReport(targetRep, false, false);
      }
    }
    if (
      changed.has('pendingFilterTarget') &&
      inputs.pendingFilterTarget &&
      inputs.pendingFilterTarget.seq !== this.lastPendingFilterSeq
    ) {
      this.lastPendingFilterSeq = inputs.pendingFilterTarget.seq;
      const incoming = inputs.pendingFilterTarget.filter;
      this.activeSavedReportId = null;
      this.reportKind = 'transactions';
      this.activeFilter = { ...incoming };
      this.openEndedStart = false;
      this.openEndedEnd = false;
      if (incoming.dateFrom || incoming.dateTo) {
        this.activePreset = 'custom';
        this.activeDateLock = 'userdefined';
        this.selectedYearStart = null;
        if (incoming.dateFrom) this.startDate = incoming.dateFrom;
        if (incoming.dateTo) this.endDate = incoming.dateTo;
      }
      this.openConfigDialog(
        'layout',
        {
          name: 'Custom Transaction Report',
          kind: 'transactions',
          filter: this.effectiveTransactionFilter(),
        },
        false,
        false,
      );
    }
    if (changed.has('ledgerState') && this.activeSavedReportId) {
      const prevState = changed.get('ledgerState') as LedgerState | undefined;
      const nextRep = this.ledgerState?.reports?.[this.activeSavedReportId];
      if (!nextRep) {
        this.activeSavedReportId = null;
      } else if (
        prevState?.reports?.[this.activeSavedReportId] &&
        prevState.reports[this.activeSavedReportId] !== nextRep
      ) {
        this.selectSavedReport(nextRep, true, false);
      }
    }
    if (!this.fiscalMonthInitialized && this.ledgerState) {
      this.fiscalStartMonth = readInitialFiscalMonth(this.ledgerState);
      this.fiscalMonthInitialized = true;
    }
    if (
      this.referenceDate &&
      (!this.rangeInitialized || (changed.has('referenceDate') && this.activePreset === 'ytd'))
    ) {
      this.rangeInitialized = true;
      this.applyRange(
        resolveReportRangePreset(
          'ytd',
          this.referenceDate,
          this.fiscalStartMonth,
          getLedgerDateBounds(this.ledgerState, this.referenceDate),
        ),
        undefined,
        false,
      );
    }
  }

  /** Returns hydrated saved reports from the active ledger state. */
  public getHydratedSavedReports(): SavedReportConfig[] {
    return Object.values(this.ledgerState?.reports ?? {}).map((r) => hydrateSavedReportConfig(r));
  }

  /** Returns the currently selected saved report config, if any. */
  public get activeSavedReport(): SavedReportConfig | undefined {
    if (!this.activeSavedReportId) return undefined;
    const raw = this.ledgerState?.reports?.[this.activeSavedReportId];
    return raw ? hydrateSavedReportConfig(raw) : undefined;
  }

  /** Computes ledger date bounds for the active book and reference date. */
  public dateBounds(): LedgerDateBounds {
    return getLedgerDateBounds(this.ledgerState, this.referenceDate);
  }

  /** Clamps and orders the active start and end ISO dates. */
  public safeDateRange(): { startDate: IsoDate; endDate: IsoDate } {
    const bounds = this.dateBounds();
    const rawStart = parseIsoDateParts(this.startDate) ? this.startDate : bounds.earliestDate;
    const rawEnd = parseIsoDateParts(this.endDate) ? this.endDate : bounds.latestDate;
    return rawStart <= rawEnd
      ? { startDate: rawStart, endDate: rawEnd }
      : { startDate: rawEnd, endDate: rawStart };
  }

  /** Resolves the effective period bucketing interval (`auto` -> concrete interval). */
  public effectiveInterval(): ReportInterval {
    if (this.grouping.intervalChoice !== 'auto') return this.grouping.intervalChoice;
    const { startDate, endDate } = this.safeDateRange();
    return resolveAutoReportInterval(
      startDate,
      endDate,
      this.reportKind === 'net-worth' || this.reportKind === 'forecast'
        ? 'net-worth'
        : 'income-expense',
    );
  }

  /** Resolves whether pivot reports display as 2D Pivot Grid or vertical Timeline Summary. */
  public effectiveTableLayout(): 'pivot' | 'timeline' {
    if (
      this.reportKind === 'forecast' &&
      !this.activeSavedReportId &&
      this.grouping.tableLayoutChoice === 'auto'
    ) {
      return 'timeline';
    }
    const { startDate, endDate } = this.safeDateRange();
    const colCount = buildPeriodBuckets(
      startDate,
      endDate,
      this.effectiveInterval(),
      this.fiscalStartMonth,
    ).length;
    return resolveEffectivePivotLayout({
      mode: this.grouping.tableLayoutChoice,
      columnCount: colCount,
      isSavedReport: Boolean(this.activeSavedReportId),
      detailLevel: this.grouping.detailLevel,
    });
  }

  /** Builds the active transaction filter including date bounds unless open-ended. */
  public effectiveTransactionFilter(): TransactionFilterSpec {
    return {
      ...this.activeFilter,
      dateFrom: this.openEndedStart ? undefined : this.startDate || this.activeFilter.dateFrom,
      dateTo: this.openEndedEnd ? undefined : this.endDate || this.activeFilter.dateTo,
    };
  }

  /** Returns `true` when non-date filter criteria are active. */
  public hasActiveNonDateFilter(): boolean {
    const { dateFrom: _df, dateTo: _dt, ...rest } = this.activeFilter;
    return !isEmptyTransactionFilter(rest);
  }

  /** Applies a resolved date range and optional KMyMoney date lock. */
  public applyRange(
    range: ResolvedReportDateRange,
    explicitDateLock?: string,
    requestUpdate = true,
  ): void {
    this.startDate = range.startDate;
    this.endDate = range.endDate;
    this.activePreset = range.preset;
    this.activeDateLock =
      explicitDateLock ??
      (range.preset !== 'custom' ? PRESET_TO_DATELOCK[range.preset] : 'userdefined');
    this.selectedYearStart = range.selectedYearStart;
    this.openEndedStart = false;
    this.openEndedEnd = false;
    this.rangeInitialized = true;
    if (requestUpdate) this.host.requestUpdate();
  }

  /** Applies a quick date-range preset (`this-month`, `ytd`, `last-12m`, etc.). */
  public selectRangePreset(preset: Exclude<ReportRangePresetId, 'year' | 'custom'>): void {
    this.applyRange(
      resolveReportRangePreset(
        preset,
        this.referenceDate,
        this.fiscalStartMonth,
        this.dateBounds(),
      ),
    );
  }

  /** Applies a specific calendar or fiscal year range. */
  public selectYearRange(startYear: number): void {
    this.applyRange(
      resolveFiscalOrCalendarYearRange(startYear, this.fiscalStartMonth, this.referenceDate),
    );
  }

  /** Steps the selected year forward or backward within available bounds. */
  public stepYearRange(delta: -1 | 1, availableYears: readonly number[]): void {
    const nextYear = computeSteppedFiscalYear({
      delta,
      availableYears,
      selectedYearStart: this.selectedYearStart,
      endDate: this.endDate,
      referenceDate: this.referenceDate,
      fiscalStartMonth: this.fiscalStartMonth,
    });
    if (nextYear !== null) this.selectYearRange(nextYear);
  }

  /** Applies user-entered custom start/end dates. */
  public applyCustomDates(startDate: IsoDate, endDate: IsoDate): void {
    this.applyRange({
      startDate,
      endDate,
      preset: 'custom',
      selectedYearStart: null,
    });
  }

  /** Updates the fiscal year start month and recalculates year-based ranges. */
  public handleFiscalMonthChange(month: number): void {
    this.fiscalStartMonth = month;
    persistFiscalMonth(month);
    const bounds = this.dateBounds();
    if (this.activePreset === 'year' && this.selectedYearStart !== null) {
      this.applyRange(
        resolveFiscalOrCalendarYearRange(this.selectedYearStart, month, this.referenceDate),
      );
      return;
    }
    if (this.activePreset === 'ytd' || this.activePreset === 'this-quarter') {
      this.applyRange(
        resolveReportRangePreset(this.activePreset, this.referenceDate, month, bounds),
      );
      return;
    }
    this.host.requestUpdate();
  }

  /** Switches to a built-in report kind and resets view options to defaults. */
  public selectBuiltinReport(kind: ReportKind, requestUpdate = true): void {
    this.activeSavedReportId = null;
    this.activeDateLock =
      this.activePreset !== 'custom' ? PRESET_TO_DATELOCK[this.activePreset] : 'userdefined';
    this.reportKind = kind;
    this.activeFilter = {};
    this.grouping = defaultGroupingForKind(this.grouping.groupBy, kind);
    this.presentation = defaultPresentationForKind(kind);
    this.openEndedStart = false;
    this.openEndedEnd = false;
    if (requestUpdate) this.host.requestUpdate();
  }

  /** Loads a saved report configuration into the view. */
  public selectSavedReport(
    rep: SavedReportConfig,
    preserveLayoutChoice = false,
    requestUpdate = true,
  ): void {
    const hydrated = hydrateSavedReportConfig(rep);
    this.activeSavedReportId = hydrated.id;
    this.reportKind = hydrated.kind;
    this.grouping = groupingFromSavedReport(
      hydrated,
      preserveLayoutChoice,
      this.grouping.tableLayoutChoice,
    );
    this.presentation = presentationFromSavedReport(hydrated);
    this.activeFilter = normalizeSavedReportFilter(this.ledgerState, hydrated);

    const resolved = resolveSavedReportDateRange({
      hydrated,
      referenceDate: this.referenceDate,
      fiscalStartMonth: this.fiscalStartMonth,
      bounds: this.dateBounds(),
    });
    this.applyRange(resolved.range, resolved.dateLock, false);
    this.openEndedStart = resolved.openEndedStart;
    this.openEndedEnd = resolved.openEndedEnd;
    if (requestUpdate) this.host.requestUpdate();
  }

  /** Deletes a saved report via ledger command and clears selection if active. */
  public deleteSavedReport(reportId: string): void {
    if (this.activeSavedReportId === reportId) {
      this.activeSavedReportId = null;
      this.host.requestUpdate();
    }
    emitLedgerCommand(this.host, { type: 'delete-report', reportId });
  }

  /** Opens `<te-report-config-dialog>` populated from current report state. */
  public openConfigDialog(
    tab: 'layout' | 'filters',
    overrides?: Partial<ReportConfigDraft>,
    forceNew = false,
    requestUpdate = true,
  ): void {
    this.configDialogTab = tab;
    this.configDialogDraft = buildReportConfigDraft({
      saved: forceNew ? undefined : this.activeSavedReport,
      activeDateLock: this.activeDateLock,
      activePreset: this.activePreset,
      reportKind: this.reportKind,
      effectiveInterval: this.effectiveInterval(),
      grouping: this.grouping,
      presentation: this.presentation,
      activeFilter: this.activeFilter,
      effectiveTransactionFilter: this.effectiveTransactionFilter(),
      overrides,
    });
    this.configDialogOpen = true;
    if (requestUpdate) this.host.requestUpdate();
  }

  /** Closes `<te-report-config-dialog>`. */
  public closeConfigDialog(): void {
    this.configDialogOpen = false;
    this.host.requestUpdate();
  }

  /** Applies a preview configuration draft without persisting to `.kmy`. */
  public handleApplyConfig(draft: ReportConfigDraft, requestUpdate = true): void {
    this.reportKind = draft.kind;
    this.grouping = groupingFromDraft(draft, this.grouping.tableLayoutChoice);
    this.presentation = presentationFromDraft(draft);
    this.activeFilter = { ...draft.filter };
    if (draft.filter.dateFrom || draft.filter.dateTo) {
      const bounds = this.dateBounds();
      this.activePreset = 'custom';
      this.activeDateLock = 'userdefined';
      this.selectedYearStart = null;
      this.startDate = draft.filter.dateFrom ?? bounds.earliestDate;
      this.endDate = draft.filter.dateTo ?? bounds.latestDate;
      this.openEndedStart = !draft.filter.dateFrom;
      this.openEndedEnd = !draft.filter.dateTo;
    } else {
      this.openEndedStart = false;
      this.openEndedEnd = false;
      this.activeDateLock = draft.dateLock;
    }
    if (requestUpdate) this.host.requestUpdate();
  }

  /** Applies and persists a saved report configuration via `upsert-report`. */
  public handleSaveConfig(draft: ReportConfigDraft, saveAsNew: boolean): void {
    this.handleApplyConfig(draft, false);
    const id = saveAsNew ? undefined : draft.id;
    const outcome = emitLedgerCommand(this.host, buildUpsertReportCommand(draft, saveAsNew));
    if (outcome?.ok) {
      const createdId = outcome.result?.createdIds.reportId ?? id;
      if (createdId) this.activeSavedReportId = createdId;
    }
    this.host.requestUpdate();
  }

  /** Toggles chart visibility on chart-capable reports. */
  public toggleChartVisible(): void {
    if (this.presentation.showChart && this.presentation.chartType !== 'none') {
      this.presentation = { ...this.presentation, showChart: false };
    } else {
      this.presentation = {
        ...this.presentation,
        showChart: true,
        chartType: this.presentation.chartType === 'none' ? 'bar' : this.presentation.chartType,
      };
    }
    this.host.requestUpdate();
  }

  /** Toggles favorite status on a saved report or opens Save As with favorite checked. */
  public toggleFavoriteCurrent(): void {
    const saved = this.activeSavedReport;
    if (saved) {
      emitLedgerCommand(this.host, {
        type: 'upsert-report',
        report: { ...saved, favorite: !saved.favorite },
      });
    } else {
      this.openConfigDialog('layout', { favorite: true }, true);
    }
  }

  /** Toggles the left catalog sidebar collapsed state. */
  public toggleCatalog(): void {
    this.catalogCollapsed = !this.catalogCollapsed;
    this.host.requestUpdate();
  }

  /** Clears active non-date filters. */
  public clearFilters(): void {
    this.activeFilter = {};
    this.host.requestUpdate();
  }

  /** Patches grouping options and requests host update. */
  public updateGrouping(patch: Partial<ReportGroupingOptions>): void {
    this.grouping = { ...this.grouping, ...patch };
    this.host.requestUpdate();
  }

  /** Downloads CSV for the active report using either `customCsv` or summary CSV builder. */
  public exportCsv(customCsv: string | null): void {
    const filename = buildReportExportFilename(
      this.activeSavedReport?.name,
      this.reportKind,
      this.endDate,
    );

    const tableLayout = this.effectiveTableLayout();
    if (
      this.reportKind === 'transactions' ||
      (this.reportKind === 'forecast' && tableLayout !== 'pivot')
    ) {
      if (customCsv !== null) {
        downloadTextFile(customCsv, filename, 'text/csv;charset=utf-8');
      }
      return;
    }

    const { startDate, endDate } = this.safeDateRange();
    const csv = buildReportSummaryCsvText({
      state: this.ledgerState,
      kind: this.reportKind,
      startDate,
      endDate,
      referenceDate: this.referenceDate,
      interval: this.effectiveInterval(),
      fiscalStartMonth: this.fiscalStartMonth,
      filter: this.hasActiveNonDateFilter() ? this.activeFilter : undefined,
      tableLayout,
      grouping: this.grouping,
      presentation: this.presentation,
    });
    if (csv) downloadTextFile(csv, filename, 'text/csv;charset=utf-8');
  }
}
