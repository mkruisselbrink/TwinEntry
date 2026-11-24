// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact arbitrary-precision rational arithmetic (`num / denom`) matching KMyMoney's
 * `MyMoneyMoney` / `AlkValue` representation so every transaction split, share count,
 * loan annuity calculation, and exchange rate stays free of IEEE-754 float drift.
 */

export interface Rational {
  readonly num: bigint;
  readonly denom: bigint;
}

export interface CurrencyFormatSpec {
  readonly id: string;
  readonly symbol?: string;
  readonly smallestAccountFraction?: number;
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

function toSafeBigIntInteger(val: bigint | number, label: string): bigint {
  if (typeof val === 'bigint') return val;
  if (!Number.isSafeInteger(val)) {
    throw new RangeError(`Rational ${label} must be a bigint or safe integer, got ${val}`);
  }
  return BigInt(val);
}

export function rational(num: bigint | number, denom: bigint | number = 1n): Rational {
  const nRaw = toSafeBigIntInteger(num, 'numerator');
  const dRaw = toSafeBigIntInteger(denom, 'denominator');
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

export function normalizeRational(r: Rational): Rational {
  return rational(r.num, r.denom);
}

export function formatRational(r: Rational): string {
  const norm = r.denom > 0n ? r : normalizeRational(r);
  return `${norm.num}/${norm.denom}`;
}

/**
 * Normalizes a localized numeric token (`"1,234.56"`, `"1.234,56"`, `"1,50"`, `"1,234"`)
 * into canonical `"1234.56"` ASCII decimal syntax.
 */
export function normalizeLocalizedDecimalToken(raw: string): string {
  const s = raw.trim();
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');

  if (hasDot && hasComma) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastComma > lastDot) {
      // European "1.234,56" -> strip '.' thousands, convert ',' to '.'
      return s.replace(/\./g, '').replace(',', '.');
    }
    // Anglo "1,234.56" -> strip ',' thousands
    return s.replace(/,/g, '');
  }

  if (hasComma && !hasDot) {
    // Check strict thousands grouping: e.g. "1,234" or "12,345,678"
    if (/^[+-]?\d{1,3}(?:,\d{3})+$/.test(s)) {
      return s.replace(/,/g, '');
    }
    // Single comma decimal separator: e.g. "1,50", "0,5", "12500,75"
    const commaCount = (s.match(/,/g) ?? []).length;
    if (commaCount === 1) {
      return s.replace(',', '.');
    }
    return s.replace(/,/g, '');
  }

  return s;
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

  const normalized = normalizeLocalizedDecimalToken(trimmed);
  const leadingDot = /^([+-])?\.(\d+)$/.exec(normalized);
  if (leadingDot) {
    const signStr = leadingDot[1] === '-' ? '-' : '';
    const fracDigits = leadingDot[2];
    const scale = 10n ** BigInt(fracDigits.length);
    return rational(BigInt(`${signStr}${fracDigits}`), scale);
  }

  const decMatch = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!decMatch) {
    throw new SyntaxError(`Invalid rational or decimal literal: "${raw}"`);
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
  if (a.num === 0n) return normalizeRational(b);
  if (b.num === 0n) return normalizeRational(a);
  if (a.denom === b.denom) {
    return rational(a.num + b.num, a.denom);
  }
  return rational(a.num * b.denom + b.num * a.denom, a.denom * b.denom);
}

export function subRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) return normalizeRational(a);
  if (a.num === 0n) return rational(-b.num, b.denom);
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

export function powRational(base: Rational, exponent: number): Rational {
  if (!Number.isSafeInteger(exponent) || exponent < 0) {
    throw new RangeError(`powRational exponent must be a non-negative integer, got ${exponent}`);
  }
  if (exponent === 0) return ONE_RATIONAL;
  if (base.num === 0n) return ZERO_RATIONAL;
  const norm = normalizeRational(base);
  const expBig = BigInt(exponent);
  return {
    num: norm.num ** expBig,
    denom: norm.denom ** expBig,
  };
}

export function negRational(r: Rational): Rational {
  return r.num === 0n ? ZERO_RATIONAL : rational(-r.num, r.denom);
}

export function absRational(r: Rational): Rational {
  const norm = r.denom < 0n ? normalizeRational(r) : r;
  return norm.num < 0n ? { num: -norm.num, denom: norm.denom } : norm;
}

export function cmpRational(a: Rational, b: Rational): -1 | 0 | 1 {
  const na = a.denom < 0n ? normalizeRational(a) : a;
  const nb = b.denom < 0n ? normalizeRational(b) : b;
  const lhs = na.num * nb.denom;
  const rhs = nb.num * na.denom;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

export function eqRational(a: Rational, b: Rational): boolean {
  return cmpRational(a, b) === 0;
}

export function isZeroRational(r: Rational): boolean {
  return r.num === 0n;
}

export function isNegativeRational(r: Rational): boolean {
  return (r.denom < 0n ? -r.num : r.num) < 0n;
}

export function isPositiveRational(r: Rational): boolean {
  return (r.denom < 0n ? -r.num : r.num) > 0n;
}

export function sumRationals(items: Iterable<Rational>): Rational {
  let acc = ZERO_RATIONAL;
  for (const item of items) {
    acc = addRational(acc, item);
  }
  return acc;
}

export function roundToMinorUnits(r: Rational, smallestFraction: number = 100): bigint {
  const norm = r.denom < 0n ? normalizeRational(r) : r;
  const sf = BigInt(Math.max(1, Math.trunc(smallestFraction)));
  const scaledNum = norm.num * sf;
  const absScaled = scaledNum < 0n ? -scaledNum : scaledNum;
  const roundedAbs = (absScaled * 2n + norm.denom) / (2n * norm.denom);
  return scaledNum < 0n ? -roundedAbs : roundedAbs;
}

export function quantizeRational(r: Rational, smallestFraction: number = 100): Rational {
  const sf = BigInt(Math.max(1, Math.trunc(smallestFraction)));
  return rational(roundToMinorUnits(r, smallestFraction), sf);
}

/**
 * Computes decimal display digits for `smallestFraction` using exact integer arithmetic
 * rather than floating-point `Math.log10`.
 */
export function decimalsForSmallestFraction(smallestFraction: number): number {
  const target = Math.max(1, Math.trunc(smallestFraction));
  if (target <= 1) return 0;
  let digits = 0;
  let power = 1;
  while (power < target && digits < 12) {
    power *= 10;
    digits++;
  }
  return digits;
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
  const norm = r.denom < 0n ? normalizeRational(r) : r;
  const places = Math.max(0, Math.min(12, Math.trunc(decimals)));
  const scale = 10n ** BigInt(places);
  const absNum = norm.num < 0n ? -norm.num : norm.num;
  const rounded = (absNum * scale * 2n + norm.denom) / (2n * norm.denom);
  const isNeg = norm.num < 0n && rounded > 0n;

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

const FALLBACK_CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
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
  currencyOrCode: string | CurrencyFormatSpec = 'USD',
  explicitSmallestFraction?: number
): string {
  const code = typeof currencyOrCode === 'string' ? currencyOrCode : currencyOrCode.id;
  const defaultSf =
    typeof currencyOrCode === 'object' && currencyOrCode.smallestAccountFraction
      ? currencyOrCode.smallestAccountFraction
      : code === 'JPY'
        ? 1
        : 100;
  const sf = explicitSmallestFraction ?? defaultSf;
  const decimals = decimalsForSmallestFraction(sf);
  const absStr = formatDecimal(absRational(r), decimals, {
    groupThousands: true,
    signDisplay: 'never',
  });
  const roundedMinor = roundToMinorUnits(r, sf);
  const negPrefix = roundedMinor < 0n ? '-' : '';

  let sym =
    typeof currencyOrCode === 'object' && currencyOrCode.symbol
      ? currencyOrCode.symbol
      : FALLBACK_CURRENCY_SYMBOLS[code];
  if (!sym) {
    sym = `${code} `;
  } else if (/^[A-Za-z]{2,4}$/.test(sym)) {
    sym = `${sym} `;
  }

  return `${negPrefix}${sym}${absStr}`;
}

/**
 * Parses user ledger input supporting currency prefixes, localized decimal commas (`"1,50"`,
 * `"1.234,56"`), Anglo thousands commas (`"1,234.56"`), accounting negatives (`"(12.50)"`),
 * exact `N/D` fractions, and inline `+ - * / ( )` calculator expressions.
 */
export function parseAmountExpression(raw: string): Rational | null {
  const strippedCurrency = raw
    .replace(/[$€£¥]/g, '')
    .replace(/\b[A-Z]{2,3}\$/g, '')
    .replace(/\b[A-Z]{3}\b/g, '')
    .trim();
  if (!strippedCurrency) return null;

  // Accounting-style parenthesized negative literal: e.g. "(12.50)" or "(1,50)" with no binary operators inside
  const acctNegMatch = /^\(\s*([0-9.,]+)\s*\)$/.exec(strippedCurrency);
  if (acctNegMatch) {
    const inner = tryParseRational(acctNegMatch[1]);
    return inner ? negRational(absRational(inner)) : null;
  }

  // Normalize each numeric literal token (preserving localized decimal commas vs thousands)
  const normalizedExpr = strippedCurrency.replace(/[0-9][0-9.,]*/g, (numTok) =>
    normalizeLocalizedDecimalToken(numTok)
  );

  const tokens = normalizedExpr.match(/(\d+\.\d+|\.\d+|\d+|[+\-*/()])/g);
  if (!tokens || tokens.join('') !== normalizedExpr.replace(/\s+/g, '')) {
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
 * Converts `Rational` to IEEE-754 `number` strictly for visual chart pixel scaling.
 */
export function rationalToApproxNumber(r: Rational): number {
  if (r.num === 0n) return 0;
  const norm = r.denom < 0n ? normalizeRational(r) : r;
  const scaled = (norm.num * 1_000_000n) / norm.denom;
  return Number(scaled) / 1_000_000;
}
