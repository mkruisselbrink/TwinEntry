// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact arbitrary-precision rational arithmetic (`num / denom`) matching KMyMoney's
 * `MyMoneyMoney` / `AlkValue` representation so every transaction split, share count,
 * and exchange rate round-trips without floating-point drift.
 */

export interface Rational {
  readonly num: bigint;
  readonly denom: bigint;
}

export const ZERO_RATIONAL: Rational = Object.freeze({ num: 0n, denom: 1n });
export const ONE_RATIONAL: Rational = Object.freeze({ num: 1n, denom: 1n });

export function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x === 0n ? 1n : x;
}

export function rational(num: bigint | number, denom: bigint | number = 1n): Rational {
  const nRaw = typeof num === 'bigint' ? num : BigInt(Math.trunc(num));
  const dRaw = typeof denom === 'bigint' ? denom : BigInt(Math.trunc(denom));
  if (dRaw === 0n) {
    throw new RangeError('Rational denominator cannot be zero');
  }
  if (nRaw === 0n) {
    return ZERO_RATIONAL;
  }
  const sign = dRaw < 0n ? -1n : 1n;
  const n = nRaw * sign;
  const d = dRaw * sign;
  const g = gcdBigInt(n, d);
  return { num: n / g, denom: d / g };
}

export function formatRational(r: Rational): string {
  return `${r.num}/${r.denom}`;
}

export function parseRational(raw: string): Rational {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new SyntaxError('Cannot parse empty rational string');
  }

  const slashIdx = trimmed.indexOf('/');
  if (slashIdx >= 0) {
    const left = trimmed.slice(0, slashIdx).trim();
    const right = trimmed.slice(slashIdx + 1).trim();
    if (!/^[+-]?\d+$/.test(left) || !/^[+-]?\d+$/.test(right)) {
      throw new SyntaxError(`Invalid rational fraction: "${raw}"`);
    }
    return rational(BigInt(left), BigInt(right));
  }

  const decMatch = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed) ?? /^([+-])?\.(\d+)$/.exec(trimmed);
  if (!decMatch) {
    throw new SyntaxError(`Invalid rational or decimal literal: "${raw}"`);
  }

  if (trimmed.includes('.') && /^([+-])?\.(\d+)$/.test(trimmed)) {
    const signStr = decMatch[1] === '-' ? '-' : '';
    const fracDigits = decMatch[2];
    const scale = 10n ** BigInt(fracDigits.length);
    return rational(BigInt(`${signStr}${fracDigits}`), scale);
  }

  const signStr = decMatch[1] === '-' ? '-' : '';
  const wholeDigits = decMatch[2] ?? '0';
  const fracDigits = decMatch[3] ?? '';
  if (fracDigits.length === 0) {
    return rational(BigInt(`${signStr}${wholeDigits}`), 1n);
  }
  const scale = 10n ** BigInt(fracDigits.length);
  const combined = BigInt(`${signStr}${wholeDigits}${fracDigits}`);
  return rational(combined, scale);
}

export function tryParseRational(raw: string): Rational | null {
  try {
    return parseRational(raw);
  } catch {
    return null;
  }
}

export function addRational(a: Rational, b: Rational): Rational {
  if (a.num === 0n) return b;
  if (b.num === 0n) return a;
  if (a.denom === b.denom) {
    return rational(a.num + b.num, a.denom);
  }
  return rational(a.num * b.denom + b.num * a.denom, a.denom * b.denom);
}

export function subRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) return a;
  if (a.num === 0n) return { num: -b.num, denom: b.denom };
  if (a.denom === b.denom) {
    return rational(a.num - b.num, a.denom);
  }
  return rational(a.num * b.denom - b.num * a.denom, a.denom * b.denom);
}

export function mulRational(a: Rational, b: Rational): Rational {
  if (a.num === 0n || b.num === 0n) return ZERO_RATIONAL;
  return rational(a.num * b.num, a.denom * b.denom);
}

export function divRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) {
    throw new RangeError('Division by zero Rational');
  }
  if (a.num === 0n) return ZERO_RATIONAL;
  return rational(a.num * b.denom, a.denom * b.num);
}

export function negRational(r: Rational): Rational {
  return r.num === 0n ? ZERO_RATIONAL : { num: -r.num, denom: r.denom };
}

export function absRational(r: Rational): Rational {
  return r.num < 0n ? { num: -r.num, denom: r.denom } : r;
}

export function cmpRational(a: Rational, b: Rational): -1 | 0 | 1 {
  const lhs = a.num * b.denom;
  const rhs = b.num * a.denom;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

export function eqRational(a: Rational, b: Rational): boolean {
  return a.num === b.num && a.denom === b.denom;
}

export function isZeroRational(r: Rational): boolean {
  return r.num === 0n;
}

export function isNegativeRational(r: Rational): boolean {
  return r.num < 0n;
}

export function isPositiveRational(r: Rational): boolean {
  return r.num > 0n;
}

export function sumRationals(items: Iterable<Rational>): Rational {
  let acc = ZERO_RATIONAL;
  for (const item of items) {
    acc = addRational(acc, item);
  }
  return acc;
}

/**
 * Converts `r` to integer minor units of `1 / smallestFraction` using symmetric
 * half-away-from-zero rounding.
 */
export function roundToMinorUnits(r: Rational, smallestFraction: number = 100): bigint {
  const sf = BigInt(Math.max(1, Math.trunc(smallestFraction)));
  const scaledNum = r.num * sf;
  const absScaled = scaledNum < 0n ? -scaledNum : scaledNum;
  const roundedAbs = (absScaled * 2n + r.denom) / (2n * r.denom);
  return scaledNum < 0n ? -roundedAbs : roundedAbs;
}

export function quantizeRational(r: Rational, smallestFraction: number = 100): Rational {
  const sf = BigInt(Math.max(1, Math.trunc(smallestFraction)));
  return rational(roundToMinorUnits(r, smallestFraction), sf);
}

export function decimalsForSmallestFraction(smallestFraction: number): number {
  if (smallestFraction <= 1) return 0;
  return Math.max(0, Math.round(Math.log10(smallestFraction)));
}

export interface FormatDecimalOptions {
  readonly groupThousands?: boolean;
  readonly signDisplay?: 'auto' | 'always' | 'never';
  readonly trimTrailingZeros?: boolean;
}

export function formatDecimal(
  r: Rational,
  decimals: number = 2,
  options: FormatDecimalOptions = {}
): string {
  const places = Math.max(0, Math.min(12, Math.trunc(decimals)));
  const scale = 10n ** BigInt(places);
  const absNum = r.num < 0n ? -r.num : r.num;
  const rounded = (absNum * scale * 2n + r.denom) / (2n * r.denom);
  const isNeg = r.num < 0n && rounded > 0n;

  const whole = rounded / scale;
  const frac = rounded % scale;
  const wholeRaw = whole.toString();
  const wholeFormatted =
    options.groupThousands === false
      ? wholeRaw
      : wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  let fracStr = places > 0 ? frac.toString().padStart(places, '0') : '';
  if (options.trimTrailingZeros && fracStr.length > 0) {
    fracStr = fracStr.replace(/0+$/, '');
  }

  let prefix = '';
  const signMode = options.signDisplay ?? 'auto';
  if (signMode === 'never') {
    prefix = '';
  } else if (isNeg) {
    prefix = '-';
  } else if (signMode === 'always' && rounded > 0n) {
    prefix = '+';
  }

  return fracStr.length > 0
    ? `${prefix}${wholeFormatted}.${fracStr}`
    : `${prefix}${wholeFormatted}`;
}

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CAD: 'CA$',
  AUD: 'A$',
  CHF: 'CHF ',
};

export function formatMoney(
  r: Rational,
  currencyCode: string = 'USD',
  smallestFraction: number = currencyCode === 'JPY' ? 1 : 100
): string {
  const decimals = decimalsForSmallestFraction(smallestFraction);
  const absStr = formatDecimal(absRational(r), decimals, {
    groupThousands: true,
    signDisplay: 'never',
  });
  const roundedMinor = roundToMinorUnits(r, smallestFraction);
  const negPrefix = roundedMinor < 0n ? '-' : '';
  const sym = CURRENCY_SYMBOLS[currencyCode] ?? `${currencyCode} `;
  return `${negPrefix}${sym}${absStr}`;
}

/**
 * Parses user ledger input supporting currency prefixes, thousands commas, exact `N/D`
 * fractions, and inline `+ - * / ( )` calculator expressions (`"12.50 + 3.25"`).
 */
export function parseAmountExpression(raw: string): Rational | null {
  const cleaned = raw
    .replace(/[$€£¥,]/g, '')
    .replace(/\b[A-Z]{3}\b/g, '')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned.match(/(\d+\.\d+|\.\d+|\d+|[+\-*/()])/g);
  if (!tokens || tokens.join('') !== cleaned.replace(/\s+/g, '')) {
    return null;
  }

  let pos = 0;

  const parseExpr = (): Rational | null => {
    let left = parseTerm();
    if (!left) return null;
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++];
      const right = parseTerm();
      if (!right) return null;
      left = op === '+' ? addRational(left, right) : subRational(left, right);
    }
    return left;
  };

  const parseTerm = (): Rational | null => {
    let left = parseFactor();
    if (!left) return null;
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++];
      const right = parseFactor();
      if (!right) return null;
      if (op === '/' && right.num === 0n) return null;
      left = op === '*' ? mulRational(left, right) : divRational(left, right);
    }
    return left;
  };

  const parseFactor = (): Rational | null => {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos];
    if (tok === '+' || tok === '-') {
      pos++;
      const inner = parseFactor();
      if (!inner) return null;
      return tok === '-' ? negRational(inner) : inner;
    }
    if (tok === '(') {
      pos++;
      const inner = parseExpr();
      if (!inner || tokens[pos] !== ')') return null;
      pos++;
      return inner;
    }
    pos++;
    return tryParseRational(tok);
  };

  const result = parseExpr();
  return pos === tokens.length ? result : null;
}

/**
 * Converts `Rational` to IEEE-754 `number` strictly for visual chart coordinate scaling.
 */
export function rationalToApproxNumber(r: Rational): number {
  if (r.num === 0n) return 0;
  const scaled = (r.num * 1_000_000n) / r.denom;
  return Number(scaled) / 1_000_000;
}
