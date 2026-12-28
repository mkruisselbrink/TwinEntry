// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<ACCOUNTS>` (hierarchy, subaccount ordering,
 * loan KVP metadata, and reconciliation history).
 */

import {
  absRational,
  formatRational,
  parseNumericIdSuffix,
  tryParseRational,
  type Account,
  type AccountBalanceLimits,
  type AccountType,
  type IsoDate,
  type KmyXmlDialect,
  type Rational,
  type RawXmlChild,
  type RawXmlElement,
} from '@twinentry/core';
import {
  extractIsoDatePrefix,
  findRawAttrValue,
  mergeRawAttrs,
  preserveDateAttrIfEquivalent,
  tTag,
} from '../attrs.js';
import { ACCOUNT_TYPE_FROM_KMY, ACCOUNT_TYPE_TO_KMY } from '../enums.js';
import {
  deriveUuid,
  formatReconciliationHistoryKvp,
  parseLoanFromKvp,
  parseReconciliationHistoryKvp,
  syncLoanIntoKvp,
  syncUuidIntoKvp,
} from '../kvp.js';
import {
  appendEntityMetaChildren,
  buildSectionElement,
  parseEntityMeta,
} from '../xml-section-builder.js';
import { childElements, firstChildElement, getAttr } from '../xml-ast.js';

const BALANCE_LIMIT_KVP_KEYS = [
  'minBalanceEarly',
  'minBalanceAbsolute',
  'maxCreditEarly',
  'maxCreditAbsolute',
] as const;

function parseAccountBalanceLimits(
  kvp: Readonly<Record<string, string>>,
): AccountBalanceLimits | undefined {
  const minBalanceEarly = kvp.minBalanceEarly ? tryParseRational(kvp.minBalanceEarly) : null;
  const minBalanceAbsolute = kvp.minBalanceAbsolute
    ? tryParseRational(kvp.minBalanceAbsolute)
    : null;
  const rawMaxCreditEarly = kvp.maxCreditEarly ? tryParseRational(kvp.maxCreditEarly) : null;
  const rawMaxCreditAbsolute = kvp.maxCreditAbsolute
    ? tryParseRational(kvp.maxCreditAbsolute)
    : null;

  const maxCreditEarly = rawMaxCreditEarly ? absRational(rawMaxCreditEarly) : null;
  const maxCreditAbsolute = rawMaxCreditAbsolute ? absRational(rawMaxCreditAbsolute) : null;

  if (!minBalanceEarly && !minBalanceAbsolute && !maxCreditEarly && !maxCreditAbsolute) {
    return undefined;
  }

  return {
    ...(minBalanceEarly ? { minBalanceEarly } : {}),
    ...(minBalanceAbsolute ? { minBalanceAbsolute } : {}),
    ...(maxCreditEarly ? { maxCreditEarly } : {}),
    ...(maxCreditAbsolute ? { maxCreditAbsolute } : {}),
  };
}

function syncAccountBalanceLimitsIntoKvp(
  kvp: Record<string, string>,
  limits: AccountBalanceLimits | undefined,
): void {
  for (const key of BALANCE_LIMIT_KVP_KEYS) {
    delete kvp[key];
  }
  if (!limits) return;
  const assign = (
    key: (typeof BALANCE_LIMIT_KVP_KEYS)[number],
    val: Rational | undefined,
  ): void => {
    if (val !== undefined) {
      kvp[key] = formatRational(val);
    }
  };
  assign('minBalanceEarly', limits.minBalanceEarly);
  assign('minBalanceAbsolute', limits.minBalanceAbsolute);
  assign('maxCreditEarly', limits.maxCreditEarly);
  assign('maxCreditAbsolute', limits.maxCreditAbsolute);
}

export function parseAccountsSection(
  accountsEl: RawXmlElement | undefined,
  baseCurrencyId: string,
): { readonly accounts: Record<string, Account>; readonly maxAccount: number } {
  const accounts: Record<string, Account> = {};
  let maxAccount = 0;
  if (!accountsEl) return { accounts, maxAccount };

  for (const aEl of childElements(accountsEl, 'ACCOUNT')) {
    const id = getAttr(aEl, 'id');
    if (!id) continue;
    if (/^A\d+$/.test(id)) {
      maxAccount = Math.max(maxAccount, parseNumericIdSuffix(id));
    }
    const { kvp: aKvp, kmyMeta } = parseEntityMeta(aEl, new Set(['SUBACCOUNTS', 'KEYVALUEPAIRS']));
    const subAcctEl = firstChildElement(aEl, 'SUBACCOUNTS');
    const origSubOrder = subAcctEl
      ? childElements(subAcctEl, 'SUBACCOUNT')
          .map((s) => getAttr(s, 'id') ?? '')
          .filter(Boolean)
      : [];
    const typeCode = getAttr(aEl, 'type') ?? '9';
    const type: AccountType = ACCOUNT_TYPE_FROM_KMY[typeCode] ?? 'asset';
    const parentRaw = getAttr(aEl, 'parentaccount');
    const instRaw = getAttr(aEl, 'institution');
    const balanceLimits = parseAccountBalanceLimits(aKvp);
    const taxRaw = (aKvp['Tax'] ?? '').trim().toLowerCase();
    const taxRelated = taxRaw === 'yes' || taxRaw === '1' || taxRaw === 'true';
    const cleanKvp: Record<string, string> = { ...aKvp };
    for (const limitKey of BALANCE_LIMIT_KVP_KEYS) {
      delete cleanKvp[limitKey];
    }
    delete cleanKvp['Tax'];

    accounts[id] = {
      id,
      uuid: deriveUuid(id, aKvp),
      name: getAttr(aEl, 'name') ?? id,
      type,
      parentId: parentRaw && parentRaw.length > 0 ? parentRaw : null,
      institutionId: instRaw && instRaw.length > 0 ? instRaw : null,
      currencyId: getAttr(aEl, 'currency') || baseCurrencyId,
      openingDate: extractIsoDatePrefix(getAttr(aEl, 'opened')),
      number: getAttr(aEl, 'number') || undefined,
      description: getAttr(aEl, 'description') || undefined,
      closed: (aKvp['mm-closed'] ?? '').toLowerCase() === 'yes',
      favorite: (aKvp['PreferredAccount'] ?? '').toLowerCase() === 'yes',
      ...(taxRelated ? { taxRelated: true } : {}),
      brokerageAccountId: aKvp['kmm-brokerage-account'] || undefined,
      lastReconciledDate: extractIsoDatePrefix(getAttr(aEl, 'lastreconciled')),
      reconciliationHistory: parseReconciliationHistoryKvp(aKvp['reconciliationHistory']),
      ...(balanceLimits ? { balanceLimits } : {}),
      loan: type === 'loan' || type === 'asset-loan' ? parseLoanFromKvp(aKvp) : undefined,
      kmyMeta: {
        ...kmyMeta,
        kvp: Object.keys(cleanKvp).length > 0 ? cleanKvp : undefined,
        codecHints: origSubOrder.length > 0 ? { subAccountOrder: origSubOrder } : undefined,
      },
    };
  }
  return { accounts, maxAccount };
}

export function serializeAccountsSection(
  accounts: Readonly<Record<string, Account>>,
  subAccountsMap: ReadonlyMap<string, readonly string[]>,
  createdDate: IsoDate,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const accountIds = Object.keys(accounts);
  return buildSectionElement(
    'ACCOUNTS',
    dialect,
    accountIds.map((id) => {
      const acct = accounts[id];
      const rawAttrs = acct.kmyMeta?.rawAttrs;
      const kvp = syncUuidIntoKvp(acct.id, acct.uuid, acct.kmyMeta?.kvp);
      const savedSubOrder = acct.kmyMeta?.codecHints?.subAccountOrder ?? [];

      if (acct.closed) {
        kvp['mm-closed'] = kvp['mm-closed'] ?? 'yes';
      } else {
        delete kvp['mm-closed'];
      }
      if (acct.favorite) {
        kvp['PreferredAccount'] = kvp['PreferredAccount'] ?? 'Yes';
      } else {
        delete kvp['PreferredAccount'];
      }
      if (acct.taxRelated === true) {
        kvp['Tax'] = 'Yes';
      } else {
        delete kvp['Tax'];
      }
      if (acct.brokerageAccountId) {
        kvp['kmm-brokerage-account'] = acct.brokerageAccountId;
      } else {
        delete kvp['kmm-brokerage-account'];
      }

      const origRecHistRaw = acct.kmyMeta?.kvp?.['reconciliationHistory'];
      const recHistStr = formatReconciliationHistoryKvp(acct.reconciliationHistory, origRecHistRaw);
      if (recHistStr) {
        kvp['reconciliationHistory'] = recHistStr;
      } else {
        delete kvp['reconciliationHistory'];
      }
      if (recHistStr !== origRecHistRaw) {
        const histDates = Object.keys(acct.reconciliationHistory ?? {}).sort();
        if (histDates.length > 0 && acct.reconciliationHistory) {
          const latestBal = acct.reconciliationHistory[histDates[histDates.length - 1]];
          kvp['lastStatementBalance'] = formatRational(latestBal);
        } else {
          delete kvp['lastStatementBalance'];
        }
      }
      if (acct.loan) {
        syncLoanIntoKvp(kvp, acct.loan, acct.openingDate ?? createdDate);
      }
      syncAccountBalanceLimitsIntoKvp(kvp, acct.balanceLimits);

      const rawSubIds = subAccountsMap.get(id) ?? [];
      const subIds =
        savedSubOrder.length > 0
          ? [
              ...savedSubOrder.filter((sid) => rawSubIds.includes(sid)),
              ...rawSubIds.filter((sid) => !savedSubOrder.includes(sid)),
            ]
          : rawSubIds;

      const children: RawXmlChild[] = [];
      if (subIds.length > 0) {
        children.push({
          kind: 'element',
          tag: tTag('SUBACCOUNTS', dialect),
          attrs: [],
          children: subIds.map((subId) => ({
            kind: 'element',
            tag: tTag('SUBACCOUNT', dialect),
            attrs: [['id', subId]],
            children: [],
            selfClosing: true,
          })),
        });
      }
      appendEntityMetaChildren(children, kvp, acct.kmyMeta?.extraChildren, dialect, 'extras-first');

      return {
        kind: 'element',
        tag: tTag('ACCOUNT', dialect),
        attrs: mergeRawAttrs(rawAttrs, [
          ['parentaccount', acct.parentId ?? ''],
          [
            'lastreconciled',
            preserveDateAttrIfEquivalent(acct.lastReconciledDate, rawAttrs, 'lastreconciled', ''),
          ],
          ['lastmodified', findRawAttrValue(rawAttrs, 'lastmodified') ?? ''],
          ['institution', acct.institutionId ?? ''],
          ['number', acct.number ?? ''],
          ['opened', preserveDateAttrIfEquivalent(acct.openingDate, rawAttrs, 'opened', '')],
          ['currency', acct.currencyId],
          ['type', ACCOUNT_TYPE_TO_KMY[acct.type]],
          ['id', acct.id],
          ['name', acct.name],
          ['description', acct.description ?? ''],
        ]),
        children,
        selfClosing: children.length === 0,
      };
    }),
  );
}
