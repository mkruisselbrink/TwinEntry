// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Customizable Home Dashboard widget ordering & visibility persistence under
 * `localStorage` `'twin-entry:home-widgets:v1'`.
 */

import { readStorageJson, writeStorageJson, type StorageLike } from 'stagebus/state';

export const HOME_WIDGETS_STORAGE_KEY = 'twin-entry:home-widgets:v1';

export type HomeWidgetId =
  | 'net-worth-summary'
  | 'preferred-accounts'
  | 'upcoming-schedules'
  | 'favorite-reports'
  | 'budget-overruns'
  | 'cash-flow-summary'
  | 'net-worth-forecast';

export interface HomeWidgetConfig {
  readonly id: HomeWidgetId;
  readonly enabled: boolean;
}

export interface HomeWidgetMeta {
  readonly id: HomeWidgetId;
  readonly title: string;
  readonly description: string;
}

export const HOME_WIDGET_METADATA: Readonly<Record<HomeWidgetId, HomeWidgetMeta>> = Object.freeze({
  'net-worth-summary': {
    id: 'net-worth-summary',
    title: 'Assets & Liabilities Summary',
    description: 'Hierarchical asset, liability, and Net Worth overview in base currency.',
  },
  'preferred-accounts': {
    id: 'preferred-accounts',
    title: 'Preferred Accounts',
    description: 'Quick-access balances and reconciliation badges for starred (★) accounts.',
  },
  'upcoming-schedules': {
    id: 'upcoming-schedules',
    title: 'Upcoming & Overdue Scheduled Payments',
    description: 'Scheduled bills, deposits, and loan payments due in your preview horizon.',
  },
  'favorite-reports': {
    id: 'favorite-reports',
    title: '★ Favorite Reports',
    description: 'One-click shortcuts to your starred saved reports.',
  },
  'budget-overruns': {
    id: 'budget-overruns',
    title: 'Current-Month Budget & Overruns',
    description: 'Month-to-date spending vs. budget and categories exceeding limits.',
  },
  'cash-flow-summary': {
    id: 'cash-flow-summary',
    title: 'Current-Month Cash Flow Summary',
    description:
      'Liquidity-only inflows, outflows, and net cash flow excluding internal transfers.',
  },
  'net-worth-forecast': {
    id: 'net-worth-forecast',
    title: 'Account / Net Worth Forecast Summary',
    description: '90-day projected Net Worth trajectory and balance limit alerts.',
  },
});

export const DEFAULT_HOME_WIDGETS: readonly HomeWidgetConfig[] = Object.freeze([
  { id: 'net-worth-summary', enabled: true },
  { id: 'preferred-accounts', enabled: true },
  { id: 'upcoming-schedules', enabled: true },
  { id: 'favorite-reports', enabled: true },
  { id: 'budget-overruns', enabled: true },
  { id: 'cash-flow-summary', enabled: true },
  { id: 'net-worth-forecast', enabled: true },
]);

const VALID_WIDGET_IDS = new Set<HomeWidgetId>(DEFAULT_HOME_WIDGETS.map((w) => w.id));

interface PersistedHomeWidgetsPayload {
  readonly version: 1;
  readonly widgets: readonly HomeWidgetConfig[];
}

function sanitizeHomeWidgets(raw: unknown): readonly HomeWidgetConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_HOME_WIDGETS;
  const seen = new Set<HomeWidgetId>();
  const ordered: HomeWidgetConfig[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<HomeWidgetConfig>;
    if (typeof rec.id === 'string' && VALID_WIDGET_IDS.has(rec.id as HomeWidgetId)) {
      const id = rec.id as HomeWidgetId;
      if (seen.has(id)) continue;
      seen.add(id);
      ordered.push({ id, enabled: rec.enabled === undefined ? true : Boolean(rec.enabled) });
    }
  }

  for (const def of DEFAULT_HOME_WIDGETS) {
    if (!seen.has(def.id)) {
      ordered.push({ ...def });
    }
  }
  return ordered;
}

/** Loads the ordered list of Home Dashboard widget preferences from `localStorage`. */
export function loadHomeWidgets(
  storage?: Pick<StorageLike, 'getItem'> | null,
): readonly HomeWidgetConfig[] {
  const parsed = readStorageJson<Partial<PersistedHomeWidgetsPayload> | unknown[]>(
    HOME_WIDGETS_STORAGE_KEY,
    storage,
  );
  if (!parsed) return DEFAULT_HOME_WIDGETS;
  if (Array.isArray(parsed)) return sanitizeHomeWidgets(parsed);
  if (parsed.version === 1) return sanitizeHomeWidgets(parsed.widgets);
  return DEFAULT_HOME_WIDGETS;
}

/** Persists `widgets` (sanitized and deduplicated) to `localStorage`. */
export function saveHomeWidgets(
  widgets: readonly HomeWidgetConfig[],
  storage?: Pick<StorageLike, 'setItem'> | null,
): readonly HomeWidgetConfig[] {
  const clean = sanitizeHomeWidgets(widgets);
  writeStorageJson(HOME_WIDGETS_STORAGE_KEY, { version: 1, widgets: clean }, storage);
  return clean;
}

/** Toggles visibility of a single Home widget by `id`. */
export function toggleHomeWidget(
  widgets: readonly HomeWidgetConfig[],
  id: HomeWidgetId,
  enabled?: boolean,
): readonly HomeWidgetConfig[] {
  return widgets.map((w) => (w.id === id ? { ...w, enabled: enabled ?? !w.enabled } : w));
}

/** Moves a Home widget up or down in display order. */
export function moveHomeWidget(
  widgets: readonly HomeWidgetConfig[],
  id: HomeWidgetId,
  direction: 'up' | 'down',
): readonly HomeWidgetConfig[] {
  const idx = widgets.findIndex((w) => w.id === id);
  if (idx < 0) return widgets;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= widgets.length) return widgets;
  const next = [...widgets];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}
