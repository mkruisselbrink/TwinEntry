// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-dependency client-side OFX 1.x (SGML) & OFX 2.x (XML) / QFX bank & credit-card
 * statement parser producing exact `Rational` transaction candidates.
 */

import { isValidIsoDate, type IsoDate } from '../calendar.js';
import type { SplitAction } from '../entities.js';
import { formatRational } from '../rational.js';
import {
  buildDeterministicStatementBankId,
  parseStatementAmount,
  type ImportedStatementCandidate,
  type ParsedStatementResult,
} from './types.js';

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function isValidUnicodeCodePoint(code: number): boolean {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
}

function decodeOfxEntities(raw: string): string {
  if (!raw.includes('&')) return raw;
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? full;
  });
}

function extractOfxLeafTag(block: string, tagName: string): string {
  const rx = new RegExp(`<${tagName}(?:\\s[^>]*)?>([^<]*)`, 'i');
  const match = rx.exec(block);
  return match ? decodeOfxEntities(match[1].trim()) : '';
}

/**
 * Parses an OFX timestamp (`YYYYMMDD`, `YYYYMMDDHHMMSS.XXX[-5:EST]`, or `YYYY-MM-DD`)
 * directly from its civil date digits so local/UTC timezone offsets never shift the date.
 */
export function parseOfxDate(raw: string): IsoDate | null {
  const trimmed = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(trimmed);
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  const dashed = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (dashed && isValidIsoDate(dashed[1])) {
    return dashed[1];
  }
  return null;
}

function mapOfxTrnTypeToSplitAction(trnType: string): SplitAction | undefined {
  switch (trnType.trim().toUpperCase()) {
    case 'CHECK':
      return 'check';
    case 'DEP':
    case 'DIRECTDEP':
      return 'deposit';
    case 'ATM':
      return 'atm';
    case 'XFER':
      return 'transfer';
    case 'INT':
    case 'DIV':
      return 'interest';
    case 'DEBIT':
    case 'POS':
    case 'PAYMENT':
    case 'REPEATPMT':
    case 'SRVCHG':
    case 'FEE':
    case 'DIRECTDEBIT':
      return 'withdrawal';
    default:
      return undefined;
  }
}

function extractStmtTrnBlocks(ofxBody: string): string[] {
  const blocks: string[] = [];
  const openRx = /<STMTTRN(?:\s[^>]*)?>/gi;
  const starts: Array<{ readonly tagStart: number; readonly contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = openRx.exec(ofxBody)) !== null) {
    starts.push({ tagStart: m.index, contentStart: m.index + m[0].length });
  }

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i].contentStart;
    const maxEnd = i + 1 < starts.length ? starts[i + 1].tagStart : ofxBody.length;
    const slice = ofxBody.slice(start, maxEnd);
    const closeMatch = /<\/STMTTRN\s*>|<\/BANKTRANLIST\s*>/i.exec(slice);
    blocks.push(closeMatch ? slice.slice(0, closeMatch.index) : slice);
  }
  return blocks;
}

export function isLikelyOfxContent(filename: string, rawText: string): boolean {
  const lowerName = filename.trim().toLowerCase();
  if (lowerName.endsWith('.ofx') || lowerName.endsWith('.qfx')) return true;
  const head = rawText.slice(0, 2048);
  return /OFXHEADER\s*:|<OFX[\s>]|<STMTTRN[\s>]/i.test(head);
}

export function parseOfxStatement(rawText: string): ParsedStatementResult {
  const warnings: string[] = [];
  const ofxStartIdx = rawText.search(/<OFX[\s>]/i);
  const body = ofxStartIdx >= 0 ? rawText.slice(ofxStartIdx) : rawText;

  // Extract account header metadata outside `<BANKTRANLIST>`
  const headerWithoutTxList = body.replace(/<BANKTRANLIST[\s\S]*?<\/BANKTRANLIST>/gi, '');
  const currencyId = extractOfxLeafTag(headerWithoutTxList, 'CURDEF').toUpperCase() || undefined;

  const acctFromMatch =
    /<(?:BANKACCTFROM|CCACCTFROM)[\s>]([\s\S]*?)(?:<\/(?:BANKACCTFROM|CCACCTFROM)>|<BANKTRANLIST|<LEDGERBAL)/i.exec(
      body,
    );
  const accountNumber = acctFromMatch
    ? extractOfxLeafTag(acctFromMatch[1], 'ACCTID') || undefined
    : extractOfxLeafTag(headerWithoutTxList, 'ACCTID') || undefined;

  const ledgerBalMatch =
    /<LEDGERBAL[\s>]([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL|<\/STMTRS|<\/CCSTMTRS|$)/i.exec(body);
  const ledgerBalance = ledgerBalMatch
    ? (parseStatementAmount(extractOfxLeafTag(ledgerBalMatch[1], 'BALAMT')) ?? undefined)
    : undefined;
  const balanceAsOfDate = ledgerBalMatch
    ? (parseOfxDate(extractOfxLeafTag(ledgerBalMatch[1], 'DTASOF')) ?? undefined)
    : undefined;

  const trnBlocks = extractStmtTrnBlocks(body);
  const candidates: ImportedStatementCandidate[] = [];
  const sameDayAmountCounts = new Map<string, number>();
  let skippedCount = 0;

  for (let i = 0; i < trnBlocks.length; i++) {
    let block = trnBlocks[i];

    // Extract nested <PAYEE>...</PAYEE> name if present before stripping sub-blocks
    let nestedPayeeName = '';
    const payeeBlockMatch = /<PAYEE(?:\s[^>]*)?>([\s\S]*?)<\/PAYEE\s*>/i.exec(block);
    if (payeeBlockMatch) {
      nestedPayeeName = extractOfxLeafTag(payeeBlockMatch[1], 'NAME');
      block =
        block.slice(0, payeeBlockMatch.index) +
        block.slice(payeeBlockMatch.index + payeeBlockMatch[0].length);
    }

    // Strip optional <CURRENCY> / <ORIGCURRENCY> sub-blocks so inner tags don't collide
    block = block.replace(/<(?:ORIG)?CURRENCY(?:\s[^>]*)?>[\s\S]*?<\/(?:ORIG)?CURRENCY\s*>/gi, '');

    const rawDate = extractOfxLeafTag(block, 'DTPOSTED') || extractOfxLeafTag(block, 'DTUSER');
    const postDate = parseOfxDate(rawDate);
    if (!postDate) {
      skippedCount++;
      warnings.push(`Skipped OFX entry #${i + 1}: invalid or missing <DTPOSTED> "${rawDate}".`);
      continue;
    }

    const rawAmt = extractOfxLeafTag(block, 'TRNAMT');
    const amount = parseStatementAmount(rawAmt);
    if (!amount) {
      skippedCount++;
      warnings.push(`Skipped OFX entry #${i + 1} (${postDate}): invalid <TRNAMT> "${rawAmt}".`);
      continue;
    }

    const trnType = extractOfxLeafTag(block, 'TRNTYPE');
    const fitId = extractOfxLeafTag(block, 'FITID');
    const checkNum = extractOfxLeafTag(block, 'CHECKNUM');
    const refNum = extractOfxLeafTag(block, 'REFNUM');
    const number = checkNum || (trnType.toUpperCase() === 'CHECK' ? refNum : '');
    const rawPayee = extractOfxLeafTag(block, 'NAME') || nestedPayeeName;
    const rawMemo = extractOfxLeafTag(block, 'MEMO');

    const seqKey = `${postDate}|${formatRational(amount)}`;
    const nextSeq = (sameDayAmountCounts.get(seqKey) ?? 0) + 1;
    sameDayAmountCounts.set(seqKey, nextSeq);

    const bankId =
      fitId ||
      buildDeterministicStatementBankId(
        'OFX',
        postDate,
        amount,
        nextSeq,
        rawPayee,
        rawMemo,
        number,
      );

    candidates.push({
      index: candidates.length,
      postDate,
      amount,
      rawPayee,
      rawMemo,
      number,
      bankId,
      action: mapOfxTrnTypeToSplitAction(trnType),
    });
  }

  if (trnBlocks.length === 0) {
    warnings.push('No <STMTTRN> bank transaction records were found in the OFX/QFX file.');
  }

  return {
    format: 'ofx',
    currencyId,
    accountNumber,
    ledgerBalance,
    balanceAsOfDate,
    candidates,
    skippedCount,
    warnings,
  };
}
