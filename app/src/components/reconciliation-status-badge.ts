// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Lit render helpers for account reconciliation overdue / in-progress
 * indicators reused across `<te-home-view>` and `<te-accounts-view>`.
 */

import {
  formatReconciliationStatusTooltip,
  type AccountReconciliationStatus,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';

/**
 * Renders a compact `Due` (amber) or `In progress` (accent) pill with an explanatory
 * tooltip for accounts that are overdue for reconciliation or currently being reconciled.
 */
export function renderReconciliationStatusBadge(
  status: AccountReconciliationStatus | undefined,
  testId?: string,
): TemplateResult | typeof nothing {
  if (!status) return nothing;
  if (status.kind === 'in-progress') {
    const tip = formatReconciliationStatusTooltip(status);
    return html`<span
      class="te-badge te-badge-info"
      title=${tip}
      aria-label=${tip}
      data-testid=${testId ?? nothing}
      >In progress</span
    >`;
  }
  if (status.kind === 'overdue') {
    const tip = formatReconciliationStatusTooltip(status);
    return html`<span
      class="te-badge te-badge-warn"
      title=${tip}
      aria-label=${tip}
      data-testid=${testId ?? nothing}
      >Due</span
    >`;
  }
  return nothing;
}

/**
 * Renders a subtle dot indicator with an accessible label and tooltip for compact
 * balance-sheet rows (e.g., Home Assets & Liabilities Summary).
 */
export function renderReconciliationStatusDot(
  status: AccountReconciliationStatus | undefined,
  testId?: string,
): TemplateResult | typeof nothing {
  if (!status) return nothing;
  if (status.kind === 'in-progress') {
    const tip = formatReconciliationStatusTooltip(status);
    return html`<span
      class="te-status-dot te-status-dot-info"
      role="img"
      aria-label=${tip}
      title=${tip}
      style="margin-inline-start:6px"
      data-testid=${testId ?? nothing}
    ></span>`;
  }
  if (status.kind === 'overdue') {
    const tip = formatReconciliationStatusTooltip(status);
    return html`<span
      class="te-status-dot te-status-dot-warn"
      role="img"
      aria-label=${tip}
      title=${tip}
      style="margin-inline-start:6px"
      data-testid=${testId ?? nothing}
    ></span>`;
  }
  return nothing;
}
