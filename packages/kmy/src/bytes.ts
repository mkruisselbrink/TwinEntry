// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Binary `.kmy` (gzip) / `.xml` byte decoding and encoding with XML declaration
 * charset detection (`encoding="..."`) and strict `TextDecoder(..., { fatal: true })`.
 */

import type { LedgerState } from '@twinentry/core';
import { parseKmyXmlString, serializeLedgerToKmyXml } from './document.js';
import { gunzipBytes, gzipBytes, isGzipBytes } from './gzip.js';

function sniffXmlEncoding(xmlBytes: Uint8Array): string {
  const headLen = Math.min(xmlBytes.byteLength, 256);
  let ascii = '';
  for (let i = 0; i < headLen; i++) {
    ascii += String.fromCharCode(xmlBytes[i]);
  }
  const m = /^<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']+)["']/i.exec(ascii.trimStart());
  return m?.[1]?.trim() || 'utf-8';
}

function decodeXmlBytesStrict(xmlBytes: Uint8Array): string {
  const declared = sniffXmlEncoding(xmlBytes);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(declared, { fatal: true });
  } catch {
    throw new RangeError(`Unsupported XML character encoding "${declared}"`);
  }
  return decoder.decode(xmlBytes);
}

export async function decodeKmyBytes(bytes: Uint8Array): Promise<{
  readonly state: LedgerState;
  readonly xmlText: string;
  readonly wasCompressed: boolean;
}> {
  const wasCompressed = isGzipBytes(bytes);
  const xmlBytes = wasCompressed ? await gunzipBytes(bytes) : bytes;
  const xmlText = decodeXmlBytesStrict(xmlBytes);
  return {
    state: parseKmyXmlString(xmlText),
    xmlText,
    wasCompressed,
  };
}

export async function encodeKmyBytes(
  state: LedgerState,
  options: { readonly compress?: boolean } = {},
): Promise<Uint8Array> {
  const xmlText = serializeLedgerToKmyXml(state);
  const rawBytes = new TextEncoder().encode(xmlText);
  return options.compress === false ? rawBytes : gzipBytes(rawBytes);
}
