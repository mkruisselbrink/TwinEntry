// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML parser and serializer for `<REPORT>` child filter elements
 * (`<DATES>`, `<ACCOUNT>`, `<ACCOUNTGROUP>`, `<CATEGORY>`, `<PAYEE>`, `<TAG>`,
 * `<TEXT>`, `<AMOUNT>`, `<STATE>`, `<TYPE>`, `<VALIDITY>`).
 */

import {
  formatRational,
  type AccountType,
  type IsoDate,
  type KmyXmlDialect,
  type RawXmlElement,
  type ReconcileState,
  type TransactionFilterSpec,
  type TransactionTypeFilter,
  type TransactionValidityFilter,
} from '@twinentry/core';
import {
  formatPreservingRational,
  normalizeIsoPrefix,
  parseStrictRationalAttr,
  tTag,
} from './../attrs.js';
import { getAttr } from './../xml-ast.js';
import {
  FILTER_TO_KMY_TYPE,
  FLAG_TO_KMY_STATE,
  KMY_ACCOUNT_GROUP_TO_TYPE,
  KMY_STATE_TO_FLAG,
  KMY_TYPE_TO_FILTER,
  TYPE_TO_KMY_ACCOUNT_GROUP,
} from './report-enums.js';

export function parseReportFilter(rEl: RawXmlElement): TransactionFilterSpec | undefined {
  let dateFrom: IsoDate | undefined;
  let dateTo: IsoDate | undefined;
  const accountIds: string[] = [];
  const accountGroups: AccountType[] = [];
  const categoryIds: string[] = [];
  const payeeIds: string[] = [];
  let includeNoPayee = false;
  const tagIds: string[] = [];
  let text: string | undefined;
  let textInvert: boolean | undefined;
  let textCaseSensitive: boolean | undefined;
  let textRegex: boolean | undefined;
  let minAmount: TransactionFilterSpec['minAmount'];
  let maxAmount: TransactionFilterSpec['maxAmount'];
  const reconcileStates: ReconcileState[] = [];
  const transactionTypes: TransactionTypeFilter[] = [];
  let validity: TransactionValidityFilter | undefined;

  const incTransfersAttr = getAttr(rEl, 'includestransfers');
  const includeTransfers =
    incTransfersAttr === '0' || incTransfersAttr === 'false'
      ? false
      : incTransfersAttr === '1' || incTransfersAttr === 'true'
        ? true
        : undefined;

  for (const child of rEl.children) {
    if (child.kind !== 'element') continue;
    const tag = child.tag.toUpperCase();
    if (tag === 'DATES') {
      const f = getAttr(child, 'from');
      const t = getAttr(child, 'to');
      if (f) dateFrom = normalizeIsoPrefix(f);
      if (t) dateTo = normalizeIsoPrefix(t);
    } else if (tag === 'ACCOUNT') {
      const id = getAttr(child, 'id');
      if (id) accountIds.push(id);
    } else if (tag === 'ACCOUNTGROUP') {
      const grp = (getAttr(child, 'group') ?? '').toLowerCase();
      if (grp in KMY_ACCOUNT_GROUP_TO_TYPE) {
        accountGroups.push(KMY_ACCOUNT_GROUP_TO_TYPE[grp]);
      }
    } else if (tag === 'CATEGORY') {
      const id = getAttr(child, 'id');
      if (id) categoryIds.push(id);
    } else if (tag === 'PAYEE') {
      const id = getAttr(child, 'id');
      if (id) payeeIds.push(id);
      else includeNoPayee = true;
    } else if (tag === 'TAG') {
      const id = getAttr(child, 'id');
      if (id) tagIds.push(id);
    } else if (tag === 'TEXT') {
      const p = getAttr(child, 'pattern');
      if (p) text = p;
      if (getAttr(child, 'inverttext') === '1') textInvert = true;
      const cs = getAttr(child, 'casesensitive') ?? getAttr(child, 'casesens');
      if (cs === '1') textCaseSensitive = true;
      const rx = getAttr(child, 'regex') ?? getAttr(child, 'treatasregexp');
      if (rx === '1') textRegex = true;
    } else if (tag === 'AMOUNT') {
      const f = getAttr(child, 'from');
      const t = getAttr(child, 'to');
      if (f) minAmount = parseStrictRationalAttr(f, 'REPORT/AMOUNT/@from');
      if (t) maxAmount = parseStrictRationalAttr(t, 'REPORT/AMOUNT/@to');
    } else if (tag === 'STATE') {
      const st = (getAttr(child, 'state') ?? '').toLowerCase();
      if (st in KMY_STATE_TO_FLAG) reconcileStates.push(KMY_STATE_TO_FLAG[st]);
    } else if (tag === 'TYPE') {
      const tp = (getAttr(child, 'type') ?? '').toLowerCase();
      if (tp in KMY_TYPE_TO_FILTER) {
        transactionTypes.push(KMY_TYPE_TO_FILTER[tp]);
      }
    } else if (tag === 'VALIDITY') {
      const v = (getAttr(child, 'validity') ?? '').toLowerCase();
      if (v === 'valid') validity = 'valid';
      else if (v === 'invalid') validity = 'unbalanced';
    }
  }

  const filter: TransactionFilterSpec = {
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
    ...(accountIds.length > 0 ? { accountIds } : {}),
    ...(accountGroups.length > 0 ? { accountGroups } : {}),
    ...(categoryIds.length > 0 ? { categoryIds } : {}),
    ...(payeeIds.length > 0 ? { payeeIds } : {}),
    ...(includeNoPayee ? { includeNoPayee: true } : {}),
    ...(tagIds.length > 0 ? { tagIds } : {}),
    ...(text ? { text } : {}),
    ...(textInvert ? { textInvert } : {}),
    ...(textCaseSensitive ? { textCaseSensitive } : {}),
    ...(textRegex ? { textRegex } : {}),
    ...(minAmount ? { minAmount } : {}),
    ...(maxAmount ? { maxAmount } : {}),
    ...(reconcileStates.length > 0 ? { reconcileStates } : {}),
    ...(transactionTypes.length > 0 ? { transactionTypes } : {}),
    ...(validity ? { validity } : {}),
    ...(includeTransfers !== undefined ? { includeTransfers } : {}),
  };
  return Object.keys(filter).length > 0 ? filter : undefined;
}

function emptyTag(
  tagName: string,
  attrs: [string, string][],
  dialect: KmyXmlDialect,
): RawXmlElement {
  return {
    kind: 'element',
    tag: tTag(tagName, dialect),
    attrs,
    children: [],
    selfClosing: true,
  };
}

export function serializeReportFilterChildren(
  filter: TransactionFilterSpec | undefined,
  dialect: KmyXmlDialect,
  rawKvp?: Readonly<Record<string, string>>,
): RawXmlElement[] {
  if (!filter) return [];
  const children: RawXmlElement[] = [];

  if (filter.text || filter.textInvert) {
    const csAttr = rawKvp?.['__raw_text_cs_attr'] ?? 'casesensitive';
    const rxAttr = rawKvp?.['__raw_text_rx_attr'] ?? 'regex';
    const attrs: [string, string][] = [['pattern', filter.text ?? '']];
    if (filter.textCaseSensitive !== undefined) {
      attrs.push([csAttr, filter.textCaseSensitive ? '1' : '0']);
    }
    if (filter.textRegex !== undefined) {
      attrs.push([rxAttr, filter.textRegex ? '1' : '0']);
    }
    if (filter.textInvert) attrs.push(['inverttext', '1']);
    children.push(emptyTag('TEXT', attrs, dialect));
  }
  for (const tp of filter.transactionTypes ?? []) {
    children.push(emptyTag('TYPE', [['type', FILTER_TO_KMY_TYPE[tp]]], dialect));
  }
  for (const st of filter.reconcileStates ?? []) {
    children.push(emptyTag('STATE', [['state', FLAG_TO_KMY_STATE[st]]], dialect));
  }
  if (filter.validity && filter.validity !== 'any') {
    children.push(
      emptyTag(
        'VALIDITY',
        [['validity', filter.validity === 'valid' ? 'valid' : 'invalid']],
        dialect,
      ),
    );
  }
  if (filter.minAmount || filter.maxAmount) {
    const attrs: [string, string][] = [];
    if (filter.minAmount) {
      const rawFrom = rawKvp?.['__raw_amount_from'];
      attrs.push([
        'from',
        rawFrom
          ? formatPreservingRational(filter.minAmount, [['from', rawFrom]], 'from')
          : formatRational(filter.minAmount),
      ]);
    }
    if (filter.maxAmount) {
      const rawTo = rawKvp?.['__raw_amount_to'];
      attrs.push([
        'to',
        rawTo
          ? formatPreservingRational(filter.maxAmount, [['to', rawTo]], 'to')
          : formatRational(filter.maxAmount),
      ]);
    }
    children.push(emptyTag('AMOUNT', attrs, dialect));
  }
  for (const id of filter.payeeIds ?? []) {
    children.push(emptyTag('PAYEE', [['id', id]], dialect));
  }
  if (filter.includeNoPayee) {
    children.push(emptyTag('PAYEE', [], dialect));
  }
  for (const id of filter.tagIds ?? []) {
    children.push(emptyTag('TAG', [['id', id]], dialect));
  }
  for (const grp of filter.accountGroups ?? []) {
    children.push(emptyTag('ACCOUNTGROUP', [['group', TYPE_TO_KMY_ACCOUNT_GROUP[grp]]], dialect));
  }
  for (const id of filter.accountIds ?? []) {
    children.push(emptyTag('ACCOUNT', [['id', id]], dialect));
  }
  for (const id of filter.categoryIds ?? []) {
    children.push(emptyTag('CATEGORY', [['id', id]], dialect));
  }
  if (filter.dateFrom || filter.dateTo) {
    const attrs: [string, string][] = [];
    if (filter.dateFrom) attrs.push(['from', filter.dateFrom]);
    if (filter.dateTo) attrs.push(['to', filter.dateTo]);
    children.push(emptyTag('DATES', attrs, dialect));
  }
  return children;
}
