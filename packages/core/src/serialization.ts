// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless JSON serialization and deserialization for structures containing `Rational`
 * (`__teRational`) and raw `bigint` (`__teBigInt`) values.
 */

import { formatRational, parseRational, type Rational } from './rational.js';

const RATIONAL_JSON_TAG = '__teRational';

export function serializeWithRationals(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (
      v &&
      typeof v === 'object' &&
      'num' in v &&
      'denom' in v &&
      typeof (v as { num: unknown }).num === 'bigint' &&
      typeof (v as { denom: unknown }).denom === 'bigint'
    ) {
      return { [RATIONAL_JSON_TAG]: formatRational(v as Rational) };
    }
    if (typeof v === 'bigint') {
      return { __teBigInt: v.toString() };
    }
    return v;
  });
}

export function deserializeWithRationals<T>(json: string): T {
  return JSON.parse(json, (_key, v: unknown) => {
    if (v && typeof v === 'object') {
      if (
        RATIONAL_JSON_TAG in v &&
        typeof (v as Record<string, unknown>)[RATIONAL_JSON_TAG] === 'string'
      ) {
        return parseRational((v as Record<string, string>)[RATIONAL_JSON_TAG]);
      }
      if (
        '__teBigInt' in v &&
        typeof (v as Record<string, unknown>).__teBigInt === 'string'
      ) {
        return BigInt((v as Record<string, string>).__teBigInt);
      }
    }
    return v;
  }) as T;
}
