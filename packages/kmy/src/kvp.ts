// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * `<KEYVALUEPAIRS>` parsing, serialization, UUID round-trip conventions, reconciliation
 * history encoding, and loan KVP metadata mapping.
 */

import {
  ZERO_RATIONAL,
  eqRational,
  formatRational,
  tryParseRational,
  type IsoDate,
  type KmyXmlDialect,
  type LoanMetadata,
  type Rational,
  type RawXmlElement,
} from '@twinentry/core';
import { formatPreservingRational, tTag } from './attrs.js';
import { childElements, getAttr } from './xml-ast.js';

export function parseKvpElement(container: RawXmlElement | undefined): Record<string, string> {
  const kvp: Record<string, string> = {};
  if (!container) return kvp;
  for (const pair of childElements(container, 'PAIR')) {
    const k = getAttr(pair, 'key');
    const v = getAttr(pair, 'value') ?? '';
    if (k !== undefined) {
      kvp[k] = v;
    }
  }
  return kvp;
}

export function buildKvpElement(
  kvp: Readonly<Record<string, string>>,
  dialect: KmyXmlDialect,
): RawXmlElement | null {
  const entries = Object.entries(kvp);
  if (entries.length === 0) return null;
  return {
    kind: 'element',
    tag: tTag('KEYVALUEPAIRS', dialect),
    attrs: [],
    children: entries.map(([k, v]) => ({
      kind: 'element',
      tag: tTag('PAIR', dialect),
      attrs: [
        ['key', k],
        ['value', v],
      ],
      children: [],
      selfClosing: true,
    })),
  };
}

export function deriveUuid(id: string, kvp: Readonly<Record<string, string>>): string {
  return kvp['te-uuid'] || `kmy:${id}`;
}

export function syncUuidIntoKvp(
  _id: string,
  uuid: string,
  baseKvp: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const kvp = { ...(baseKvp ?? {}) };
  if (
    uuid &&
    !uuid.startsWith('kmy:') &&
    !uuid.startsWith('tmpl') &&
    !uuid.startsWith('std-root-') &&
    !uuid.startsWith('demo-uuid-')
  ) {
    kvp['te-uuid'] = uuid;
  }
  return kvp;
}

export function parseReconciliationHistoryKvp(
  raw: string | undefined,
): Record<IsoDate, Rational> | undefined {
  if (!raw || !raw.trim()) return undefined;
  const out: Record<IsoDate, Rational> = {};
  for (const part of raw.split(';')) {
    const [dateStr, valStr] = part.split(':');
    if (dateStr && valStr) {
      const r = tryParseRational(valStr);
      if (r) out[dateStr.trim()] = r;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function formatReconciliationHistoryKvp(
  history: Readonly<Record<IsoDate, Rational>> | undefined,
  origRaw?: string,
): string | undefined {
  if (!history || Object.keys(history).length === 0) {
    if (origRaw && !parseReconciliationHistoryKvp(origRaw)) {
      return origRaw;
    }
    return undefined;
  }
  if (origRaw) {
    const parsedOrig = parseReconciliationHistoryKvp(origRaw);
    if (parsedOrig) {
      const curKeys = Object.keys(history).sort();
      const origKeys = Object.keys(parsedOrig).sort();
      if (
        curKeys.length === origKeys.length &&
        curKeys.every((k, i) => k === origKeys[i] && eqRational(history[k], parsedOrig[k]))
      ) {
        return origRaw;
      }
    }
  }
  const origParts = new Map<string, string>();
  if (origRaw) {
    for (const part of origRaw.split(';')) {
      const [d, v] = part.split(':');
      if (d && v) origParts.set(d.trim(), v.trim());
    }
  }
  return Object.keys(history)
    .sort()
    .map((date) => {
      const current = history[date];
      const prevStr = origParts.get(date);
      if (prevStr) {
        const parsed = tryParseRational(prevStr);
        if (parsed && eqRational(parsed, current)) {
          return `${date}:${prevStr}`;
        }
      }
      return `${date}:${formatRational(current)}`;
    })
    .join(';');
}

export function parseLoanFromKvp(kvp: Readonly<Record<string, string>>): LoanMetadata | undefined {
  const periodicStr = kvp['periodic-payment'];
  const irEntries = Object.entries(kvp)
    .filter(([k]) => k.startsWith('ir-') && k.length > 3)
    .sort(([a], [b]) => a.localeCompare(b));

  if (!periodicStr && irEntries.length === 0 && !kvp['interest-account']) {
    return undefined;
  }

  const interestRateHistory: Record<IsoDate, Rational> = {};
  for (const [k, v] of irEntries) {
    const dateKey = k.slice(3);
    const parsed = tryParseRational(v);
    if (dateKey && parsed) {
      interestRateHistory[dateKey] = parsed;
    }
  }
  const latestIrEntry = irEntries[irEntries.length - 1];
  const calcRaw = kvp['interest-calculation'];
  const interestCalculation =
    calcRaw === '0' ? 'payment-received' : calcRaw === '1' ? 'payment-due' : undefined;

  return {
    interestRatePercent: latestIrEntry
      ? (tryParseRational(latestIrEntry[1]) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL,
    interestRateType: kvp['fixed-interest'] === 'no' ? 'variable' : 'fixed',
    interestRateHistory:
      Object.keys(interestRateHistory).length > 0 ? interestRateHistory : undefined,
    termMonths: kvp['term'] ? parseInt(kvp['term'], 10) : undefined,
    periodicPayment: periodicStr ? (tryParseRational(periodicStr) ?? ZERO_RATIONAL) : ZERO_RATIONAL,
    finalPayment: kvp['final-payment']
      ? (tryParseRational(kvp['final-payment']) ?? undefined)
      : undefined,
    compoundingFrequency: kvp['compounding'] ? parseInt(kvp['compounding'], 10) : undefined,
    interestCalculation,
    interestCategoryId: kvp['interest-account'] || undefined,
    scheduleId: kvp['schedule'] || undefined,
    borrower: kvp['payee'] || undefined,
  };
}

export function syncLoanIntoKvp(
  kvp: Record<string, string>,
  loan: LoanMetadata,
  fallbackIrDate: IsoDate,
): void {
  kvp['periodic-payment'] = formatPreservingRational(
    loan.periodicPayment,
    [['periodic-payment', kvp['periodic-payment'] ?? '']],
    'periodic-payment',
  );
  kvp['fixed-interest'] = loan.interestRateType === 'variable' ? 'no' : 'yes';
  if (loan.termMonths !== undefined) {
    kvp['term'] = String(loan.termMonths);
  } else {
    delete kvp['term'];
  }
  if (loan.compoundingFrequency !== undefined) {
    kvp['compounding'] = String(loan.compoundingFrequency);
  } else {
    delete kvp['compounding'];
  }
  if (loan.finalPayment && loan.finalPayment.num > 0n) {
    kvp['final-payment'] = formatPreservingRational(
      loan.finalPayment,
      [['final-payment', kvp['final-payment'] ?? '']],
      'final-payment',
    );
  } else {
    // Preserve untouched KMyMoney Loan Wizard `final-payment="0/1"` sentinel when already zero
    const existingFp = kvp['final-payment'];
    const parsedFp = existingFp ? tryParseRational(existingFp) : null;
    if (!parsedFp || parsedFp.num !== 0n) {
      delete kvp['final-payment'];
    }
  }
  if (loan.interestCalculation) {
    kvp['interest-calculation'] = loan.interestCalculation === 'payment-due' ? '1' : '0';
  } else {
    delete kvp['interest-calculation'];
  }
  if (loan.interestCategoryId) {
    kvp['interest-account'] = loan.interestCategoryId;
  } else {
    delete kvp['interest-account'];
  }
  if (loan.scheduleId) {
    kvp['schedule'] = loan.scheduleId;
  } else {
    delete kvp['schedule'];
  }
  if (loan.borrower) {
    kvp['payee'] = loan.borrower;
  } else {
    delete kvp['payee'];
  }

  const history = loan.interestRateHistory;
  if (history && Object.keys(history).length > 0) {
    const desiredKeys = new Set(Object.keys(history).map((d) => `ir-${d}`));
    for (const existingKey of Object.keys(kvp)) {
      if (existingKey.startsWith('ir-') && !desiredKeys.has(existingKey)) {
        delete kvp[existingKey];
      }
    }
    for (const date of Object.keys(history).sort()) {
      const irKey = `ir-${date}`;
      kvp[irKey] = formatPreservingRational(history[date], [[irKey, kvp[irKey] ?? '']], irKey);
    }
  } else {
    const existingIrKeys = Object.keys(kvp)
      .filter((k) => k.startsWith('ir-'))
      .sort();
    const irKey = existingIrKeys[existingIrKeys.length - 1] ?? `ir-${fallbackIrDate}`;
    kvp[irKey] = formatPreservingRational(
      loan.interestRatePercent,
      [[irKey, kvp[irKey] ?? '']],
      irKey,
    );
  }
}
