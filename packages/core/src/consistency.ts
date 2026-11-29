// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure ledger consistency audit (`checkLedgerConsistency`) and non-clobbering undoable
 * repair command builder (`buildConsistencyRepairCommand`) modeled after KMyMoney's
 * `Tools -> Consistency Check`.
 */

import type { IsoDate } from './calendar.js';
import { applyLedgerCommand } from './commands/normalize.js';
import type { LedgerCommandInput } from './commands/types.js';
import { auditEntityConsistency } from './consistency/entity-rules.js';
import { auditTransactionsPricesAndSchedules } from './consistency/transaction-rules.js';
import type {
  CheckLedgerConsistencyOptions,
  ConsistencyFinding,
  ConsistencyReport,
  RepairResolver,
} from './consistency/types.js';
import { isStandardRootAccountId, type LedgerState, type PriceEntry } from './entities.js';

export type {
  CheckLedgerConsistencyOptions,
  ConsistencyCategory,
  ConsistencyCheckedCounts,
  ConsistencyFinding,
  ConsistencyNavigationTarget,
  ConsistencyReport,
  ConsistencySeverity,
} from './consistency/types.js';

interface InternalConsistencyResult {
  readonly report: ConsistencyReport;
  readonly repairResolvers: ReadonlyMap<string, RepairResolver>;
}

function evaluateConsistency(
  state: LedgerState,
  options: CheckLedgerConsistencyOptions = {},
): InternalConsistencyResult {
  const findings: ConsistencyFinding[] = [];
  const repairResolvers = new Map<string, RepairResolver>();
  const addFinding = (finding: ConsistencyFinding, resolver?: RepairResolver): void => {
    findings.push(finding);
    if (finding.repairable && resolver) {
      repairResolvers.set(finding.id, resolver);
    }
  };

  auditEntityConsistency(state, addFinding);
  const { transactionCount, splitCount } = auditTransactionsPricesAndSchedules(
    state,
    options,
    addFinding,
  );

  let errorCount = 0;
  let warningCount = 0;
  let repairableCount = 0;
  for (const f of findings) {
    if (f.severity === 'error') errorCount++;
    else warningCount++;
    if (f.repairable) repairableCount++;
  }

  const nonRootAccounts = Object.keys(state.accounts).filter(
    (id) => !isStandardRootAccountId(id),
  ).length;

  return {
    report: {
      findings,
      errorCount,
      warningCount,
      repairableCount,
      checkedCounts: {
        accounts: nonRootAccounts,
        transactions: transactionCount,
        splits: splitCount,
        schedules: Object.keys(state.schedules).length,
        prices: state.prices.length,
      },
    },
    repairResolvers,
  };
}

/**
 * Audits `state` across double-entry split balance, entity referential integrity,
 * foreign-currency & security price coverage, scheduled transaction health, and
 * reconciliation statement dates.
 */
export function checkLedgerConsistency(
  state: LedgerState,
  options: CheckLedgerConsistencyOptions = {},
): ConsistencyReport {
  return evaluateConsistency(state, options).report;
}

function entityKeyForRepairCommand(cmd: LedgerCommandInput): string | null {
  switch (cmd.type) {
    case 'upsert-account':
      return cmd.account.id ? `account:${cmd.account.id}` : null;
    case 'upsert-payee':
      return cmd.payee.id ? `payee:${cmd.payee.id}` : null;
    case 'upsert-budget':
      return cmd.budget.id ? `budget:${cmd.budget.id}` : null;
    case 'upsert-report':
      return cmd.report.id ? `report:${cmd.report.id}` : null;
    case 'upsert-transaction':
      return cmd.transaction.id ? `tx:${cmd.transaction.id}` : null;
    case 'upsert-schedule':
      return cmd.schedule.id ? `schedule:${cmd.schedule.id}` : null;
    default:
      return null;
  }
}

/**
 * Builds a single undoable `LedgerCommandInput` (or `null` when nothing selected is
 * repairable) by sequentially applying each repair against a simulated working state so
 * multiple repairs targeting the same entity never clobber one another.
 */
export function buildConsistencyRepairCommand(
  state: LedgerState,
  options: {
    readonly findingIds?: ReadonlySet<string>;
    readonly asOfDate?: IsoDate;
  } = {},
): LedgerCommandInput | null {
  const { report, repairResolvers } = evaluateConsistency(state, { asOfDate: options.asOfDate });
  let workingState = state;
  const commands: LedgerCommandInput[] = [];
  const entityCmdIndex = new Map<string, number>();
  const priceBatch: PriceEntry[] = [];

  for (const finding of report.findings) {
    if (!finding.repairable) continue;
    if (options.findingIds && !options.findingIds.has(finding.id)) continue;
    const resolver = repairResolvers.get(finding.id);
    if (!resolver) continue;
    const cmd = resolver(workingState);
    if (!cmd) continue;
    workingState = applyLedgerCommand(workingState, cmd);
    if (cmd.type === 'upsert-price') {
      priceBatch.push(cmd.price);
    } else {
      const entityKey = entityKeyForRepairCommand(cmd);
      const prevIdx = entityKey ? entityCmdIndex.get(entityKey) : undefined;
      if (prevIdx !== undefined) {
        commands[prevIdx] = cmd;
      } else {
        if (entityKey) entityCmdIndex.set(entityKey, commands.length);
        commands.push(cmd);
      }
    }
  }

  if (priceBatch.length === 1 && commands.length === 0) {
    return { type: 'upsert-price', price: priceBatch[0] };
  }
  if (priceBatch.length > 0) {
    commands.push({ type: 'import-prices', prices: priceBatch });
  }
  if (commands.length === 0) return null;
  if (commands.length === 1) return commands[0];
  return {
    type: 'batch',
    label: 'Repair consistency issues',
    commands,
  };
}
