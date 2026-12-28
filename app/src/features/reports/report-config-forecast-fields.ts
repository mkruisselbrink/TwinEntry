// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit template renderer for Forecast pivot options (`Include Forecast`,
 * `Include Schedules`, `Include Actuals`, `Use Moving Average`, and `History Days`)
 * inside `<te-report-config-dialog>`.
 */

import { html, nothing, type TemplateResult } from 'lit';
import type { ReportConfigDraft } from './report-config-layout-fields.js';

/** Renders Forecast pivot configuration toggles for pivot-capable reports. */
export function renderReportConfigForecastFields(params: {
  readonly draft: ReportConfigDraft;
  readonly patchDraft: (patch: Partial<ReportConfigDraft>) => void;
}): TemplateResult | typeof nothing {
  const { draft, patchDraft } = params;
  const isPivotKind =
    draft.kind === 'income-expense' || draft.kind === 'net-worth' || draft.kind === 'forecast';
  if (!isPivotKind) return nothing;

  const includeForecast = Boolean(draft.includeForecast);
  const includeSchedules = Boolean(draft.includeSchedules);
  const includeActuals = draft.includeActuals !== false;
  const includeMovingAverage = Boolean(draft.includeMovingAverage);
  const historyDays = draft.forecastHistoryDays ?? 90;

  return html`
    <label class="check-item">
      <input
        type="checkbox"
        data-testid="report-cfg-include-forecast"
        .checked=${includeForecast}
        @change=${(e: Event) => {
          const checked = (e.currentTarget as HTMLInputElement).checked;
          if (checked) {
            patchDraft({
              includeForecast: true,
              ...(!includeSchedules && !includeMovingAverage ? { includeSchedules: true } : {}),
            });
          } else {
            patchDraft({
              includeForecast: false,
              includeSchedules: false,
              includeMovingAverage: false,
            });
          }
        }}
      />
      Include Forecast
    </label>
    <label class="check-item">
      <input
        type="checkbox"
        data-testid="report-cfg-include-schedules"
        .checked=${includeSchedules}
        @change=${(e: Event) => {
          const checked = (e.currentTarget as HTMLInputElement).checked;
          patchDraft(
            checked
              ? { includeForecast: true, includeSchedules: true, includeMovingAverage: false }
              : { includeSchedules: false },
          );
        }}
      />
      Include Schedules
    </label>
    <label class="check-item">
      <input
        type="checkbox"
        data-testid="report-cfg-include-actuals"
        .checked=${includeActuals}
        @change=${(e: Event) =>
          patchDraft({
            includeActuals: (e.currentTarget as HTMLInputElement).checked,
          })}
      />
      Include Actuals
    </label>
    <label class="check-item">
      <input
        type="checkbox"
        data-testid="report-cfg-include-moving-average"
        .checked=${includeMovingAverage}
        @change=${(e: Event) => {
          const checked = (e.currentTarget as HTMLInputElement).checked;
          patchDraft(
            checked
              ? { includeForecast: true, includeMovingAverage: true, includeSchedules: false }
              : { includeMovingAverage: false },
          );
        }}
      />
      Use Moving Average
    </label>
    ${
      includeMovingAverage
        ? html`
            <div class="field">
              <label for="te-rcfg-fc-history">Moving Average History (Days)</label>
              <input
                id="te-rcfg-fc-history"
                type="number"
                min="7"
                max="1095"
                step="1"
                class="te-input"
                data-testid="report-cfg-forecast-history-days"
                .value=${String(historyDays)}
                @input=${(e: Event) => {
                  const val = Math.max(
                    1,
                    Math.trunc(Number((e.currentTarget as HTMLInputElement).value) || 90),
                  );
                  patchDraft({ forecastHistoryDays: val });
                }}
              />
            </div>
          `
        : nothing
    }
  `;
}
