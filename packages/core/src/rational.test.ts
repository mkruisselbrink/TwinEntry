// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  divRational,
  eqRational,
  formatDecimal,
  formatMoney,
  formatRational,
  mulRational,
  parseAmountExpression,
  parseRational,
  quantizeRational,
  rational,
  subRational,
} from './rational.js';

describe('Rational exact arithmetic & formatting', () => {
  it('canonicalizes signs and reduces fractions via gcd', () => {
    expect(formatRational(rational(-24690, 200))).toBe('-2469/20');
    expect(formatRational(rational(15, -25))).toBe('-3/5');
    expect(formatRational(rational(0, -999))).toBe('0/1');
    expect(() => rational(1, 0)).toThrow(RangeError);
  });

  it('parses KMyMoney N/D fractions and decimal literals bit-accurately', () => {
    expect(formatRational(parseRational('-12345/100'))).toBe('-2469/20');
    expect(formatRational(parseRational('13743/10000'))).toBe('13743/10000');
    expect(formatRational(parseRational('-123.45'))).toBe('-2469/20');
    expect(formatRational(parseRational('.0025'))).toBe('1/400');
    expect(formatRational(parseRational('+50'))).toBe('50/1');
  });

  it('preserves exact sum to zero across multi-currency and 3-way splits', () => {
    const oneThird = rational(100, 3);
    const total = addRational(addRational(oneThird, oneThird), oneThird);
    expect(formatRational(total)).toBe('100/1');
    expect(eqRational(subRational(total, rational(100, 1)), ZERO_RATIONAL)).toBe(true);

    const usdOut = parseRational('-100/1');
    const fxRate = parseRational('13743/10000');
    const cadShares = mulRational(usdOut, fxRate);
    expect(formatRational(cadShares)).toBe('-13743/100');
    expect(formatRational(divRational(cadShares, usdOut))).toBe('13743/10000');
  });

  it('quantizes and formats money across 2-decimal and 0-decimal currencies', () => {
    expect(formatDecimal(parseRational('-1234567/100'), 2)).toBe('-12,345.67');
    expect(formatMoney(parseRational('-1234567/100'), 'USD', 100)).toBe('-$12,345.67');
    expect(formatMoney(parseRational('15804/10'), 'JPY', 1)).toBe('¥1,580');
    expect(formatRational(quantizeRational(rational(100, 3), 100))).toBe('3333/100');
    expect(cmpRational(rational(2, 3), rational(3, 5))).toBe(1);
  });

  it('evaluates inline ledger calculator expressions using exact rationals', () => {
    const sum = parseAmountExpression('$1,200.50 + 49.25 - 10');
    expect(sum).not.toBeNull();
    expect(formatDecimal(sum!, 2)).toBe('1,239.75');

    const splitExpr = parseAmountExpression('(90 + 15) / 3');
    expect(splitExpr).not.toBeNull();
    expect(formatRational(splitExpr!)).toBe('35/1');

    expect(parseAmountExpression('10 / 0')).toBeNull();
    expect(parseAmountExpression('invalid')).toBeNull();
  });
});
