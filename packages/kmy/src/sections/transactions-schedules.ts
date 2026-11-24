// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Parsing and dialect-preserving serialization for `<TRANSACTIONS>` and `<SCHEDULES>`.
 */

import {
  formatRational,
  parseNumericIdSuffix,
  type IsoDate,
  type KmyXmlDialect,
  type RawXmlChild,
  type RawXmlElement,
  type ScheduleFrequency,
  type ScheduledTransaction,
  type Split,
  type Transaction,
} from '@twinentry/core';
import {
  extractIsoDatePrefix,
  findRawAttrValue,
  formatPreservingRational,
  mergeRawAttrs,
  normalizeIsoPrefix,
  parseStrictRationalAttr,
  preserveDateAttrIfEquivalent,
  tTag,
} from '../attrs.js';
import {
  RECONCILE_FROM_KMY,
  RECONCILE_TO_KMY,
  SCHEDULE_OCCURRENCE_FROM_KMY,
  SCHEDULE_OCCURRENCE_TO_KMY,
  decodeScheduleType,
  decodeSplitAction,
  decodeWeekendOption,
  encodeScheduleType,
  encodeSplitAction,
  encodeWeekendOption,
} from '../enums.js';
import {
  buildKvpElement,
  deriveUuid,
  parseKvpElement,
  syncUuidIntoKvp,
} from '../kvp.js';
import { childElements, firstChildElement, getAttr } from '../xml-ast.js';

export function parseTransactionElement(
  txEl: RawXmlElement,
  fallbackDate: IsoDate = '1970-01-01',
  allowEmptyPostDate: boolean = false
): Transaction {
  const id = getAttr(txEl, 'id') ?? '';
  const rawPostDate = getAttr(txEl, 'postdate');
  const postDate =
    allowEmptyPostDate && (!rawPostDate || rawPostDate.trim() === '')
      ? ''
      : normalizeIsoPrefix(rawPostDate, fallbackDate);

  const rawEntryDate = getAttr(txEl, 'entrydate');
  const entryDate =
    rawEntryDate && rawEntryDate.trim().length > 0
      ? normalizeIsoPrefix(rawEntryDate, postDate || fallbackDate)
      : undefined;
  const commodity = getAttr(txEl, 'commodity') ?? 'USD';
  const memo = getAttr(txEl, 'memo');
  const bankId = getAttr(txEl, 'bankid');

  const kvp = parseKvpElement(firstChildElement(txEl, 'KEYVALUEPAIRS'));
  const splitsContainer = firstChildElement(txEl, 'SPLITS');
  const splitEls = splitsContainer ? childElements(splitsContainer, 'SPLIT') : [];

  const splits: Split[] = splitEls.map((spEl, idx) => {
    const spId = getAttr(spEl, 'id') ?? `S${String(idx + 1).padStart(4, '0')}`;
    const flagStr = getAttr(spEl, 'reconcileflag') ?? '0';
    const reconcileState = RECONCILE_FROM_KMY[flagStr] ?? 'not-reconciled';

    const recDateRaw = getAttr(spEl, 'reconciledate');
    const reconcileDate =
      recDateRaw && recDateRaw.trim().length > 0
        ? extractIsoDatePrefix(recDateRaw)
        : undefined;

    const rawAction = getAttr(spEl, 'action');
    const action = decodeSplitAction(rawAction);

    const ctxLabel = `transaction ${id || '<template>'} split ${spId}`;
    const value = parseStrictRationalAttr(getAttr(spEl, 'value'), `${ctxLabel} @value`, true);
    const rawShares = getAttr(spEl, 'shares');
    const shares =
      rawShares !== undefined && rawShares.trim() !== ''
        ? parseStrictRationalAttr(rawShares, `${ctxLabel} @shares`)
        : value;
    const priceRaw = getAttr(spEl, 'price');
    const price =
      priceRaw && priceRaw.trim().length > 0
        ? parseStrictRationalAttr(priceRaw, `${ctxLabel} @price`)
        : undefined;

    const tagIds = childElements(spEl, 'TAG')
      .map((t) => getAttr(t, 'id') ?? '')
      .filter(Boolean);
    const spKvp = parseKvpElement(firstChildElement(spEl, 'KEYVALUEPAIRS'));
    const extraChildren = childElements(spEl).filter(
      (c) => c.tag.toUpperCase() !== 'TAG' && c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
    );

    return {
      id: spId,
      accountId: getAttr(spEl, 'account') ?? '',
      payeeId: getAttr(spEl, 'payee') || undefined,
      tagIds,
      reconcileState,
      reconcileDate,
      value,
      shares,
      price,
      memo: getAttr(spEl, 'memo'),
      number: getAttr(spEl, 'number'),
      action,
      bankId: getAttr(spEl, 'bankid') || undefined,
      kmyMeta: {
        rawAttrs: spEl.attrs,
        kvp: Object.keys(spKvp).length > 0 ? spKvp : undefined,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
        codecHints: rawAction ? { rawSplitAction: rawAction } : undefined,
      },
    };
  });

  const extraTxChildren = childElements(txEl).filter(
    (c) => c.tag.toUpperCase() !== 'SPLITS' && c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
  );

  return {
    id,
    uuid: deriveUuid(id || 'tmpl', kvp),
    postDate,
    entryDate,
    commodity,
    memo,
    bankId: bankId || undefined,
    splits,
    kmyMeta: {
      rawAttrs: txEl.attrs,
      kvp: Object.keys(kvp).length > 0 ? kvp : undefined,
      extraChildren: extraTxChildren.length > 0 ? extraTxChildren : undefined,
    },
  };
}

export function serializeTransactionElement(
  tx: Transaction,
  dialect: KmyXmlDialect
): RawXmlElement {
  const splitEls: RawXmlElement[] = tx.splits.map((sp) => {
    const rawAttrs = sp.kmyMeta?.rawAttrs;
    const flagStr = RECONCILE_TO_KMY[sp.reconcileState] ?? '0';
    const origActionStr =
      sp.kmyMeta?.codecHints?.rawSplitAction ?? findRawAttrValue(rawAttrs, 'action');
    const mappedAction = encodeSplitAction(sp.action, origActionStr);

    const attrs = mergeRawAttrs(
      rawAttrs,
      [
        ['payee', sp.payeeId ?? ''],
        [
          'reconciledate',
          preserveDateAttrIfEquivalent(sp.reconcileDate, rawAttrs, 'reconciledate', ''),
        ],
        ['shares', formatPreservingRational(sp.shares, rawAttrs, 'shares')],
        ['action', mappedAction],
        ['bankid', sp.bankId ?? ''],
        ['number', sp.number ?? ''],
        ['reconcileflag', flagStr],
        ['memo', sp.memo ?? ''],
        ['value', formatPreservingRational(sp.value, rawAttrs, 'value')],
        [
          'price',
          sp.price
            ? formatPreservingRational(sp.price, rawAttrs, 'price')
            : rawAttrs?.some(([k]) => k.toLowerCase() === 'price')
              ? ''
              : undefined,
        ],
        ['id', sp.id],
        ['account', sp.accountId],
      ],
      new Set(['price'])
    );

    const children: RawXmlChild[] = [];
    for (const tagId of sp.tagIds) {
      children.push({
        kind: 'element',
        tag: tTag('TAG', dialect),
        attrs: [['id', tagId]],
        children: [],
        selfClosing: true,
      });
    }
    if (sp.kmyMeta?.kvp && Object.keys(sp.kmyMeta.kvp).length > 0) {
      const kvpNode = buildKvpElement(sp.kmyMeta.kvp, dialect);
      if (kvpNode) children.push(kvpNode);
    }
    for (const extra of sp.kmyMeta?.extraChildren ?? []) {
      children.push(extra);
    }

    return {
      kind: 'element',
      tag: tTag('SPLIT', dialect),
      attrs,
      children,
      selfClosing: children.length === 0,
    };
  });

  const txKvp = syncUuidIntoKvp(tx.id, tx.uuid, tx.kmyMeta?.kvp);
  const txChildren: RawXmlChild[] = [
    {
      kind: 'element',
      tag: tTag('SPLITS', dialect),
      attrs: [],
      children: splitEls,
    },
  ];
  const kvpNode = buildKvpElement(txKvp, dialect);
  if (kvpNode) txChildren.push(kvpNode);
  for (const extra of tx.kmyMeta?.extraChildren ?? []) {
    txChildren.push(extra);
  }

  const rawAttrs = tx.kmyMeta?.rawAttrs;
  const origPostDate = findRawAttrValue(rawAttrs, 'postdate');
  const postDateOut =
    tx.postDate === ''
      ? ''
      : origPostDate && extractIsoDatePrefix(origPostDate) === tx.postDate
        ? origPostDate
        : tx.postDate;

  const origEntryDate = findRawAttrValue(rawAttrs, 'entrydate');
  const entryDateOut = tx.entryDate
    ? origEntryDate && extractIsoDatePrefix(origEntryDate) === tx.entryDate
      ? origEntryDate
      : tx.entryDate
    : (origEntryDate ?? tx.postDate);

  const txAttrs = mergeRawAttrs(
    rawAttrs,
    [
      ['postdate', postDateOut],
      ['memo', tx.memo ?? ''],
      ['id', tx.id],
      ['commodity', tx.commodity],
      ['entrydate', entryDateOut],
      ['bankid', tx.bankId],
    ],
    new Set(['bankid'])
  );

  return {
    kind: 'element',
    tag: tTag('TRANSACTION', dialect),
    attrs: txAttrs,
    children: txChildren,
  };
}

export function parseTransactionsSection(
  transactionsEl: RawXmlElement | undefined,
  createdDate: IsoDate
): { readonly transactions: Record<string, Transaction>; readonly maxTransaction: number } {
  const transactions: Record<string, Transaction> = {};
  let maxTransaction = 0;
  if (!transactionsEl) return { transactions, maxTransaction };

  for (const tEl of childElements(transactionsEl, 'TRANSACTION')) {
    const tx = parseTransactionElement(tEl, createdDate, false);
    if (!tx.id) continue;
    maxTransaction = Math.max(maxTransaction, parseNumericIdSuffix(tx.id));
    transactions[tx.id] = tx;
  }
  return { transactions, maxTransaction };
}

export function serializeTransactionsSection(
  transactions: Readonly<Record<string, Transaction>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const txIds = Object.keys(transactions);
  return {
    kind: 'element',
    tag: tTag('TRANSACTIONS', dialect),
    attrs: [['count', String(txIds.length)]],
    children: txIds.map((id) => serializeTransactionElement(transactions[id], dialect)),
  };
}

export function parseSchedulesSection(
  schedulesEl: RawXmlElement | undefined,
  createdDate: IsoDate,
  baseCurrencyId: string
): { readonly schedules: Record<string, ScheduledTransaction>; readonly maxSchedule: number } {
  const schedules: Record<string, ScheduledTransaction> = {};
  let maxSchedule = 0;
  if (!schedulesEl) return { schedules, maxSchedule };

  for (const schEl of childElements(schedulesEl, 'SCHEDULED_TX')) {
    const id = getAttr(schEl, 'id');
    if (!id) continue;
    maxSchedule = Math.max(maxSchedule, parseNumericIdSuffix(id));
    const schKvp = parseKvpElement(firstChildElement(schEl, 'KEYVALUEPAIRS'));
    const txEl = firstChildElement(schEl, 'TRANSACTION');
    const tmplTx = txEl
      ? parseTransactionElement(txEl, createdDate, true)
      : {
          id: '',
          uuid: `tmpl:${id}`,
          postDate: createdDate,
          commodity: baseCurrencyId,
          splits: [],
        };

    const paymentsEl = firstChildElement(schEl, 'PAYMENTS');
    const recordedDates = paymentsEl
      ? childElements(paymentsEl, 'PAYMENT')
          .map((p) => getAttr(p, 'date'))
          .filter((d): d is string => Boolean(d))
          .map((d) => normalizeIsoPrefix(d, createdDate))
      : [];

    const schType = decodeScheduleType(getAttr(schEl, 'type'));
    const occRaw = getAttr(schEl, 'occurence') ?? getAttr(schEl, 'occurrence') ?? '32';
    const occurrence: ScheduleFrequency =
      SCHEDULE_OCCURRENCE_FROM_KMY[occRaw.toLowerCase()] ?? 'monthly';
    const multRaw =
      getAttr(schEl, 'occurenceMultiplier') ??
      getAttr(schEl, 'occurrenceMultiplier') ??
      '1';
    const weekendOption = decodeWeekendOption(getAttr(schEl, 'weekendOption'));

    const startDate = normalizeIsoPrefix(getAttr(schEl, 'startDate'), createdDate);
    const endDate = extractIsoDatePrefix(getAttr(schEl, 'endDate'));
    const lastPaymentDate = extractIsoDatePrefix(getAttr(schEl, 'lastPayment'));
    const lastDayInMonthAttr = getAttr(schEl, 'lastDayInMonth');
    const lastDayInMonth =
      lastDayInMonthAttr !== undefined ? lastDayInMonthAttr === '1' : undefined;

    const rawTxPostDate = txEl ? getAttr(txEl, 'postdate') : undefined;
    const hasExplicitNextDueDate = Boolean(
      rawTxPostDate && rawTxPostDate.trim().length > 0
    );
    const nextDueDate = hasExplicitNextDueDate
      ? normalizeIsoPrefix(rawTxPostDate, startDate)
      : startDate;

    const isFinished =
      !hasExplicitNextDueDate ||
      (occurrence === 'once' && Boolean(lastPaymentDate)) ||
      Boolean(
        endDate &&
          ((lastPaymentDate !== undefined && lastPaymentDate >= endDate) ||
            nextDueDate > endDate)
      );

    const childTagOrder = childElements(schEl).map((c) => c.tag.toUpperCase());
    const paymentsBeforeTransaction =
      childTagOrder.indexOf('PAYMENTS') >= 0 &&
      childTagOrder.indexOf('TRANSACTION') >= 0 &&
      childTagOrder.indexOf('PAYMENTS') < childTagOrder.indexOf('TRANSACTION');

    const extraChildren = childElements(schEl).filter(
      (c) =>
        c.tag.toUpperCase() !== 'TRANSACTION' &&
        c.tag.toUpperCase() !== 'PAYMENTS' &&
        c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
    );

    schedules[id] = {
      id,
      uuid: deriveUuid(id, schKvp),
      name: getAttr(schEl, 'name') ?? id,
      type: schType,
      occurrence,
      occurrenceMultiplier: Math.max(1, Number(multRaw) || 1),
      startDate,
      endDate,
      nextDueDate,
      lastPaymentDate,
      weekendOption,
      lastDayInMonth,
      fixed: getAttr(schEl, 'fixed') === '1',
      autoEnter: getAttr(schEl, 'autoEnter') === '1',
      finished: isFinished,
      recordedDates,
      templateTransaction: {
        ...tmplTx,
        postDate: nextDueDate,
      },
      kmyMeta: {
        rawAttrs: schEl.attrs,
        kvp: Object.keys(schKvp).length > 0 ? schKvp : undefined,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
        codecHints:
          paymentsBeforeTransaction || !hasExplicitNextDueDate
            ? {
                paymentsBeforeTransaction: paymentsBeforeTransaction || undefined,
                emptyTemplatePostDate: !hasExplicitNextDueDate || undefined,
              }
            : undefined,
      },
    };
  }

  return { schedules, maxSchedule };
}

export function serializeSchedulesSection(
  schedules: Readonly<Record<string, ScheduledTransaction>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const schIds = Object.keys(schedules);
  return {
    kind: 'element',
    tag: tTag('SCHEDULES', dialect),
    attrs: [['count', String(schIds.length)]],
    children: schIds.map((id) => {
      const sch = schedules[id];
      const rawAttrs = sch.kmyMeta?.rawAttrs;
      const typeStr = encodeScheduleType(sch.type, findRawAttrValue(rawAttrs, 'type'));
      const weekendStr = encodeWeekendOption(
        sch.weekendOption,
        findRawAttrValue(rawAttrs, 'weekendOption')
      );

      const occAttrKey =
        rawAttrs?.find(([k]) => k.toLowerCase() === 'occurrence')?.[0] ?? 'occurence';
      const multAttrKey =
        rawAttrs?.find(([k]) => k.toLowerCase() === 'occurrencemultiplier')?.[0] ??
        'occurenceMultiplier';
      const origOccVal = findRawAttrValue(rawAttrs, occAttrKey);
      const occVal =
        origOccVal !== undefined &&
        (SCHEDULE_OCCURRENCE_FROM_KMY[origOccVal.toLowerCase()] ?? 'monthly') ===
          sch.occurrence
          ? origOccVal
          : SCHEDULE_OCCURRENCE_TO_KMY[sch.occurrence];

      const hints = sch.kmyMeta?.codecHints;
      const paymentsFirst = Boolean(hints?.paymentsBeforeTransaction);
      const emptyTxPostDate = Boolean(hints?.emptyTemplatePostDate) && sch.finished;

      const tmplWithNextDate: Transaction = {
        ...sch.templateTransaction,
        postDate: emptyTxPostDate ? '' : sch.nextDueDate,
      };
      const serializedTmplTx = serializeTransactionElement(tmplWithNextDate, dialect);
      const paymentsNode: RawXmlElement = {
        kind: 'element',
        tag: tTag('PAYMENTS', dialect),
        attrs: [],
        children: sch.recordedDates.map((d) => ({
          kind: 'element',
          tag: tTag('PAYMENT', dialect),
          attrs: [['date', d]],
          children: [],
          selfClosing: true,
        })),
        selfClosing: sch.recordedDates.length === 0,
      };
      const children: RawXmlChild[] = paymentsFirst
        ? [paymentsNode, serializedTmplTx]
        : [serializedTmplTx, paymentsNode];
      for (const extra of sch.kmyMeta?.extraChildren ?? []) {
        children.push(extra);
      }
      const schKvp = syncUuidIntoKvp(sch.id, sch.uuid, sch.kmyMeta?.kvp);
      const kvpNode = buildKvpElement(schKvp, dialect);
      if (kvpNode) children.push(kvpNode);

      const lastDayUpdate: readonly [string, string | undefined] =
        sch.lastDayInMonth !== undefined
          ? ['lastDayInMonth', sch.lastDayInMonth ? '1' : '0']
          : ['lastDayInMonth', findRawAttrValue(rawAttrs, 'lastDayInMonth')];

      return {
        kind: 'element',
        tag: tTag('SCHEDULED_TX', dialect),
        attrs: mergeRawAttrs(
          rawAttrs,
          [
            ['id', sch.id],
            ['name', sch.name],
            ['type', typeStr],
            [occAttrKey, occVal],
            [multAttrKey, String(sch.occurrenceMultiplier)],
            ['paymentType', findRawAttrValue(rawAttrs, 'paymentType') ?? '1'],
            [
              'startDate',
              preserveDateAttrIfEquivalent(sch.startDate, rawAttrs, 'startDate') ??
                sch.startDate,
            ],
            ['endDate', preserveDateAttrIfEquivalent(sch.endDate, rawAttrs, 'endDate', '')],
            ['fixed', sch.fixed ? '1' : '0'],
            ['autoEnter', sch.autoEnter ? '1' : '0'],
            lastDayUpdate,
            [
              'lastPayment',
              preserveDateAttrIfEquivalent(
                sch.lastPaymentDate,
                rawAttrs,
                'lastPayment',
                ''
              ),
            ],
            ['weekendOption', weekendStr],
          ],
          new Set(['lastDayInMonth'])
        ),
        children,
      };
    }),
  };
}

// Keep formatRational imported cleanly for future split value diagnostics
void formatRational;
