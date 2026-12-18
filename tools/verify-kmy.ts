// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Local zero-network KMyMoney round-trip verifier (`npm run verify:kmy -- <file.kmy>`).
 *
 * Reads a `.kmy` or `.xml` file from disk, parses it into `LedgerState`, validates
 * double-entry split balance & account rollups, re-serializes to XML, and verifies
 * structural XML AST equivalence without modifying the input file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { computeAccountBalances, formatMoney, validateTransactionSplits } from '@twinentry/core';
import {
  decodeKmyBytes,
  encodeKmyBytes,
  parseXmlDocument,
  serializeLedgerToKmyXml,
} from '@twinentry/kmy';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { diffXmlElements } from '@twinentry/kmy/testing';

async function verifyBytes(label: string, rawBytes: Uint8Array): Promise<boolean> {
  const { state, xmlText, wasCompressed } = await decodeKmyBytes(rawBytes);

  const imbalanced: string[] = [];
  for (const tx of Object.values(state.transactions)) {
    const res = validateTransactionSplits(tx.splits);
    if (!res.valid) {
      imbalanced.push(`${tx.id} (${tx.postDate}): ${res.reason}`);
    }
  }

  const reserializedXml = serializeLedgerToKmyXml(state);
  const origDoc = parseXmlDocument(xmlText);
  const nextDoc = parseXmlDocument(reserializedXml);
  const astDiffs = diffXmlElements(origDoc.root, nextDoc.root);

  const summary = computeAccountBalances(state);
  const baseCcy = summary.baseCurrencyId;

  console.log(`Verified: ${label}`);
  console.log(
    `  Format: ${wasCompressed ? 'gzip .kmy' : 'plain .xml'} (${state.fileMeta.xmlDialect}, base=${baseCcy})`,
  );
  console.log(
    `  Entities: ${Object.keys(state.accounts).length} accounts, ${Object.keys(state.transactions).length} transactions, ${Object.keys(state.schedules).length} schedules, ${Object.keys(state.securities).length} securities, ${state.prices.length} prices`,
  );
  console.log(
    `  Net Worth: ${formatMoney(summary.netWorth, baseCcy)} (Assets ${formatMoney(summary.totalAssets, baseCcy)}, Liabilities ${formatMoney(summary.totalLiabilities, baseCcy)})`,
  );

  if (imbalanced.length > 0) {
    console.error(`  Split imbalance warnings (${imbalanced.length}):`);
    for (const msg of imbalanced.slice(0, 10)) {
      console.error(`    - ${msg}`);
    }
  }

  if (astDiffs.length > 0) {
    console.error(`  Round-trip XML AST diffs (${astDiffs.length}):`);
    for (const d of astDiffs) {
      console.error(`    - ${d}`);
    }
    return false;
  }

  console.log('  Result: 100% lossless XML AST round-trip verified.');
  return true;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === '--demo') {
    const demoBytes = await encodeKmyBytes(createHouseholdDemoLedger(), {
      compress: true,
    });
    const ok = await verifyBytes('Built-in Maple Household Demo (.kmy)', demoBytes);
    process.exit(ok ? 0 : 1);
  }

  let allOk = true;
  for (const fileArg of args) {
    const resolved = path.resolve(fileArg);
    try {
      const bytes = new Uint8Array(fs.readFileSync(resolved));
      const ok = await verifyBytes(resolved, bytes);
      if (!ok) allOk = false;
    } catch (err) {
      allOk = false;
      console.error(
        `Failed to verify ${resolved}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  process.exit(allOk ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
