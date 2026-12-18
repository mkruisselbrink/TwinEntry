// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-financial-chart>`. */

import { TeFinancialChart } from '../te-financial-chart.js';

/** Idempotently registers the `<te-financial-chart>` custom element in the global registry. */
export function defineTeFinancialChart(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-financial-chart')) {
    customElements.define('te-financial-chart', TeFinancialChart);
  }
}

defineTeFinancialChart();
