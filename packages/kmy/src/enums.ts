// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact KMyMoney 5.x (`mymoneyenums.h`) enumerations for account types, split reconcile
 * states (`'0'..'3'` including `'frozen'`), split actions (preserving unknown action strings),
 * schedule occurrence frequencies, schedule types, weekend options, and security types.
 */

import type {
  AccountType,
  ReconcileState,
  ScheduleFrequency,
  ScheduleType,
  SecurityType,
  SplitAction,
  WeekendOption,
} from '@twinentry/core';

export const ACCOUNT_TYPE_FROM_KMY: Readonly<Record<string, AccountType>> = {
  '1': 'checking',
  '2': 'savings',
  '3': 'cash',
  '4': 'credit-card',
  '5': 'loan',
  '6': 'certificate-dep',
  '7': 'investment',
  '8': 'money-market',
  '9': 'asset',
  '10': 'liability',
  '11': 'currency',
  '12': 'income',
  '13': 'expense',
  '14': 'asset-loan',
  '15': 'stock',
  '16': 'equity',
};

export const ACCOUNT_TYPE_TO_KMY: Readonly<Record<AccountType, string>> = {
  checking: '1',
  savings: '2',
  cash: '3',
  'credit-card': '4',
  loan: '5',
  'certificate-dep': '6',
  investment: '7',
  'money-market': '8',
  asset: '9',
  liability: '10',
  currency: '11',
  income: '12',
  expense: '13',
  'asset-loan': '14',
  stock: '15',
  equity: '16',
};

export const RECONCILE_FROM_KMY: Readonly<Record<string, ReconcileState>> = {
  '0': 'not-reconciled',
  '1': 'cleared',
  '2': 'reconciled',
  '3': 'frozen',
};

export const RECONCILE_TO_KMY: Readonly<Record<ReconcileState, string>> = {
  'not-reconciled': '0',
  cleared: '1',
  reconciled: '2',
  frozen: '3',
};

const KNOWN_ACTION_FROM_KMY: Readonly<Record<string, SplitAction>> = {
  '': '',
  Check: 'check',
  Deposit: 'deposit',
  Transfer: 'transfer',
  Withdrawal: 'withdrawal',
  ATM: 'atm',
  Amortization: 'amortization',
  Interest: 'interest',
  Buy: 'buy-shares',
  'Buy shares': 'buy-shares',
  Dividend: 'dividend',
  Reinvest: 'reinvest-dividend',
  'Reinvest dividend': 'reinvest-dividend',
  Yield: 'yield',
  IntIncome: 'interest-income',
  'Interest income': 'interest-income',
  ReturnOfCapital: 'return-of-capital',
  'Return of capital': 'return-of-capital',
  Add: 'add-shares',
  'Add shares': 'add-shares',
  Split: 'split-shares',
  'Split shares': 'split-shares',
};

const KNOWN_ACTION_TO_KMY: Readonly<Record<string, string>> = {
  '': '',
  check: 'Check',
  deposit: 'Deposit',
  transfer: 'Transfer',
  withdrawal: 'Withdrawal',
  atm: 'ATM',
  amortization: 'Amortization',
  interest: 'Interest',
  'buy-shares': 'Buy',
  dividend: 'Dividend',
  'reinvest-dividend': 'Reinvest',
  yield: 'Yield',
  'interest-income': 'IntIncome',
  'return-of-capital': 'ReturnOfCapital',
  'add-shares': 'Add',
  'split-shares': 'Split',
};

export function decodeSplitAction(rawAction: string | undefined): SplitAction {
  if (!rawAction) return '';
  return KNOWN_ACTION_FROM_KMY[rawAction] ?? rawAction;
}

export function encodeSplitAction(
  action: SplitAction | undefined,
  origRawAction?: string
): string {
  const normalized = action ?? '';
  if (origRawAction !== undefined && decodeSplitAction(origRawAction) === normalized) {
    return origRawAction;
  }
  return KNOWN_ACTION_TO_KMY[normalized] ?? normalized;
}

/**
 * Upstream `eMyMoney::Schedule::Occurrence` numeric codes and KMyMoney 5.2 string names:
 * 1=Once, 2=Daily, 4=Weekly, 8=Fortnightly, 16=EveryOtherWeek, 18=EveryHalfMonth,
 * 20=EveryThreeWeeks, 30=EveryThirtyDays, 32=Monthly, 64=EveryFourWeeks,
 * 126=EveryEightWeeks, 128=EveryOtherMonth, 256=EveryThreeMonths, 1024=TwiceYearly,
 * 2048=EveryOtherYear, 4096=Quarterly, 8192=EveryFourMonths, 16384=Yearly.
 */
export const SCHEDULE_OCCURRENCE_FROM_KMY: Readonly<Record<string, ScheduleFrequency>> = {
  '1': 'once',
  once: 'once',
  '2': 'daily',
  daily: 'daily',
  '4': 'weekly',
  weekly: 'weekly',
  '8': 'every-other-week',
  fortnightly: 'every-other-week',
  '16': 'every-other-week',
  'every-other-week': 'every-other-week',
  '18': 'every-half-month',
  'every-half-month': 'every-half-month',
  '20': 'every-three-weeks',
  'every-three-weeks': 'every-three-weeks',
  '30': 'every-thirty-days',
  'every-thirty-days': 'every-thirty-days',
  '32': 'monthly',
  monthly: 'monthly',
  '64': 'every-four-weeks',
  'every-four-weeks': 'every-four-weeks',
  '126': 'every-eight-weeks',
  'every-eight-weeks': 'every-eight-weeks',
  '128': 'every-two-months',
  'every-other-month': 'every-two-months',
  'every-two-months': 'every-two-months',
  '256': 'every-three-months',
  'every-three-months': 'every-three-months',
  '4096': 'every-three-months',
  quarterly: 'every-three-months',
  '512': 'every-four-months',
  '8192': 'every-four-months',
  'every-four-months': 'every-four-months',
  '1024': 'twice-yearly',
  'twice-yearly': 'twice-yearly',
  '2048': 'every-other-year',
  'every-other-year': 'every-other-year',
  '16384': 'yearly',
  yearly: 'yearly',
};

export const SCHEDULE_OCCURRENCE_TO_KMY: Readonly<Record<ScheduleFrequency, string>> = {
  once: '1',
  daily: '2',
  weekly: '4',
  'every-other-week': '16',
  'every-half-month': '18',
  'every-three-weeks': '20',
  'every-thirty-days': '30',
  monthly: '32',
  'every-four-weeks': '64',
  'every-eight-weeks': '126',
  'every-two-months': '128',
  'every-three-months': '256',
  'every-four-months': '8192',
  'twice-yearly': '1024',
  yearly: '16384',
  'every-other-year': '2048',
};

export function decodeScheduleType(raw: string | undefined): ScheduleType {
  switch (raw) {
    case '2':
    case 'deposit':
      return 'deposit';
    case '4':
    case 'transfer':
      return 'transfer';
    case '5':
    case 'loan-payment':
      return 'loan-payment';
    default:
      return 'bill';
  }
}

export function encodeScheduleType(type: ScheduleType, origRaw?: string): string {
  if (origRaw !== undefined && decodeScheduleType(origRaw) === type) {
    return origRaw;
  }
  switch (type) {
    case 'deposit':
      return '2';
    case 'transfer':
      return '4';
    case 'loan-payment':
      return '5';
    case 'bill':
      return '1';
  }
}

export function decodeWeekendOption(raw: string | undefined): WeekendOption {
  switch (raw) {
    case '0':
    case 'move-before':
      return 'move-before';
    case '1':
    case 'move-after':
      return 'move-after';
    default:
      return 'move-nothing';
  }
}

export function encodeWeekendOption(opt: WeekendOption, origRaw?: string): string {
  if (origRaw !== undefined && decodeWeekendOption(origRaw) === opt) {
    return origRaw;
  }
  switch (opt) {
    case 'move-before':
      return '0';
    case 'move-after':
      return '1';
    case 'move-nothing':
      return '2';
  }
}

export function decodeSecurityType(raw: string | undefined): SecurityType {
  switch (raw) {
    case '1':
      return 'mutual-fund';
    case '2':
      return 'bond';
    case '3':
      return 'currency';
    case '4':
      return 'none';
    default:
      return 'stock';
  }
}

export function encodeSecurityType(type: SecurityType): string {
  switch (type) {
    case 'mutual-fund':
      return '1';
    case 'bond':
      return '2';
    case 'currency':
      return '3';
    case 'none':
      return '4';
    case 'stock':
      return '0';
  }
}
