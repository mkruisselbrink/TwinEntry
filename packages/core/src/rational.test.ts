// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  decimalsForSmallestFraction,
  divRational,
  eqRational,
  formatDecimal,
  formatMoney,
  formatRational,
  mulRational,
  parseAmountExpression,
  parseRational,
  powRational,
  quantizeRational,
  rational,
  subRational,
} from './rational.js';

describe('Rational exact arithmetic & formatting', () => {
  it('canonicalizes signs, reduces fractions via gcd, and rejects non-integer floats', () => {
    expect(formatRational(rational(-24690, 200))).toBe('-2469/20');
    expect(formatRational(rational(15, -25))).toBe('-3/5');
    expect(formatRational(rational(0, -999))).toBe('0/1');
    expect(() => rational(1, 0)).toThrow(RangeError);
    expect(() => rational(0.5, 1)).toThrow(RangeError);
    expect(() => rational(1, 2.5)).toThrow(RangeError);
    expect(() => rational(Number.NaN, 1)).toThrow(RangeError);

    // Unnormalized Rational objects still compare accurately
    expect(eqRational({ num: 2n, denom: -4n }, rational(-1, 2))).toBe(true);
    expect(cmpRational({ num: -1n, denom: -2n }, rational(1, 3))).toBe(1);
    expect(formatRational(powRational(rational(3, 2), 4))).toBe('81/16');
  });

  it('parses KMyMoney N/D fractions, Anglo thousands, and European decimal commas bit-accurately', () => {
    expect(formatRational(parseRational('-12345/100'))).toBe('-2469/20');
    expect(formatRational(parseRational('13743/10000'))).toBe('13743/10000');
    expect(formatRational(parseRational('-123.45'))).toBe('-2469/20');
    expect(formatRational(parseRational('.0025'))).toBe('1/400');
    expect(formatRational(parseRational('+50'))).toBe('50/1');
    expect(formatRational(parseRational('1,234'))).toBe('1234/1');
    expect(formatRational(parseRational('1,234.56'))).toBe('30864/25');
    expect(formatRational(parseRational('1,50'))).toBe('3/2');
    expect(formatRational(parseRational('1.234,56'))).toBe('30864/25');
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

  it('quantizes and formats money across CurrencyFormatSpec, 2-decimal, 3-decimal & 0-decimal currencies', () => {
    expect(decimalsForSmallestFraction(1)).toBe(0);
    expect(decimalsForSmallestFraction(100)).toBe(2);
    expect(decimalsForSmallestFraction(1000)).toBe(3);
    expect(decimalsForSmallestFraction(10000)).toBe(4);

    expect(formatDecimal(parseRational('-1234567/100'), 2)).toBe('-12,345.67');
    expect(formatMoney(parseRational('-1234567/100'), 'USD', 100)).toBe('-$12,345.67');
    expect(formatMoney(parseRational('15804/10'), 'JPY', 1)).toBe('¥1,580');
    expect(
      formatMoney(parseRational('42500/1000'), {
        id: 'KWD',
        symbol: 'KD ',
        smallestAccountFraction: 1000,
      }),
    ).toBe('KD 42.500');
    expect(formatRational(quantizeRational(rational(100, 3), 100))).toBe('3333/100');
    expect(cmpRational(rational(2, 3), rational(3, 5))).toBe(1);
  });

  it('evaluates inline ledger calculator expressions, localized decimals, and accounting negatives', () => {
    const sum = parseAmountExpression('$1,200.50 + 49.25 - 10');
    expect(sum).not.toBeNull();
    expect(formatDecimal(sum!, 2)).toBe('1,239.75');

    const splitExpr = parseAmountExpression('(90 + 15) / 3');
    expect(splitExpr).not.toBeNull();
    expect(formatRational(splitExpr!)).toBe('35/1');

    const euroComma = parseAmountExpression('€1.200,50 + 1,50');
    expect(euroComma).not.toBeNull();
    expect(formatDecimal(euroComma!, 2)).toBe('1,202.00');

    const accountingNeg = parseAmountExpression('($12.50)');
    expect(accountingNeg).not.toBeNull();
    expect(formatRational(accountingNeg!)).toBe('-25/2');

    expect(parseAmountExpression('10 / 0')).toBeNull();
    expect(parseAmountExpression('invalid')).toBeNull();
  });
});
