// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Normalizes caller intent (`LedgerCommandInput`) into a deterministic, pre-resolved
 * `ResolvedLedgerCommand` envelope, and applies resolved commands with zero side effects.
 */

import { generateEntityUuid } from '../defaults.js';
import {
  STANDARD_ACCOUNT_IDS,
  type Account,
  type Institution,
  type LedgerState,
  type LoanMetadata,
  type Payee,
  type SavedReportConfig,
  type ScheduledTransaction,
  type SecurityDef,
  type Tag,
  type Transaction,
} from '../entities.js';
import { buildInvestmentTrade } from '../investments.js';
import {
  buildLoanPaymentSplits,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
} from '../loans.js';
import { findPayeeByName, smallestFractionForCommodity } from '../lookup.js';
import { absRational, negRational } from '../rational.js';
import { applyEntityAtomicCommand } from './entity-reducers.js';
import {
  allocateEntityId,
  normalizeSplits,
  stripUndefinedProps,
} from './helpers.js';
import { applyTransactionOrScheduleAtomicCommand } from './transaction-schedule-reducers.js';
import {
  isResolvedLedgerCommand,
  type CommandCreatedIds,
  type LedgerCommand,
  type LedgerCommandInput,
  type NormalizeCommandOptions,
  type ResolvedAtomicCommand,
  type ResolvedLedgerCommand,
} from './types.js';

export function applyAtomicCommand(
  state: LedgerState,
  command: ResolvedAtomicCommand
): LedgerState {
  const entityResult = applyEntityAtomicCommand(state, command);
  if (entityResult !== null) {
    return entityResult;
  }
  return applyTransactionOrScheduleAtomicCommand(state, command);
}

/**
 * Pure, deterministic reducer: applies a pre-resolved `ResolvedLedgerCommand` with zero
 * calls to `crypto`, `Math.random`, or `Date`.
 */
export function applyResolvedLedgerCommand(
  state: LedgerState,
  command: ResolvedLedgerCommand
): LedgerState {
  let nextState = state;
  for (const action of command.actions) {
    nextState = applyAtomicCommand(nextState, action);
  }
  return nextState;
}

export interface NormalizedCommandExecution {
  readonly command: ResolvedLedgerCommand;
  readonly state: LedgerState;
  readonly createdIds: CommandCreatedIds;
}

/**
 * Normalizes `LedgerCommandInput` (or passes through an already-resolved `ResolvedLedgerCommand`)
 * against `initialState`, pre-allocating all entity IDs, UUIDs, and split IDs, and returning
 * both the resolved command and the resulting `LedgerState` + `createdIds`.
 */
export function normalizeAndApplyLedgerCommand(
  initialState: LedgerState,
  input: LedgerCommand,
  options: NormalizeCommandOptions = {}
): NormalizedCommandExecution {
  if (isResolvedLedgerCommand(input)) {
    const nextState = applyResolvedLedgerCommand(initialState, input);
    return {
      command:
        options.seq !== undefined && input.seq !== options.seq
          ? { ...input, seq: options.seq }
          : input,
      state: nextState,
      createdIds: extractCreatedIdsFromActions(input.actions),
    };
  }

  const nextUuid = options.uuidGenerator ?? generateEntityUuid;
  const actions: ResolvedAtomicCommand[] = [];
  let createdIds: CommandCreatedIds = {};
  let workingState = initialState;

  const pushAndApply = (action: ResolvedAtomicCommand): void => {
    workingState = applyAtomicCommand(workingState, action);
    actions.push(action);
  };

  const normalizeOne = (cmd: LedgerCommandInput): void => {
    switch (cmd.type) {
      case 'batch': {
        for (const sub of cmd.commands) {
          normalizeOne(sub);
        }
        return;
      }

      case 'upsert-account': {
        const alloc = allocateEntityId(
          workingState.accounts,
          workingState.fileMeta.nextCounters.account,
          'A',
          cmd.account.id,
          cmd.account.uuid
        );
        const resolved = stripUndefinedProps<Account>({
          ...alloc.existing,
          ...cmd.account,
          id: alloc.id,
          uuid: cmd.account.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({ type: 'upsert-account', account: resolved, isInsert: alloc.isInsert });
        createdIds = { ...createdIds, accountId: resolved.id };
        return;
      }

      case 'delete-account':
      case 'toggle-account-favorite':
      case 'delete-institution':
      case 'delete-payee':
      case 'merge-payees':
      case 'delete-tag':
      case 'upsert-currency':
      case 'upsert-price':
      case 'import-prices':
      case 'delete-price':
      case 'delete-transaction':
      case 'set-split-reconcile-state':
      case 'finish-reconciliation':
      case 'delete-latest-reconciliation':
      case 'delete-schedule':
      case 'skip-schedule-occurrence':
      case 'delete-report': {
        pushAndApply(stripUndefinedProps(cmd) as ResolvedAtomicCommand);
        return;
      }

      case 'upsert-institution': {
        const alloc = allocateEntityId(
          workingState.institutions,
          workingState.fileMeta.nextCounters.institution,
          'I',
          cmd.institution.id,
          cmd.institution.uuid
        );
        const resolved = stripUndefinedProps<Institution>({
          ...alloc.existing,
          ...cmd.institution,
          id: alloc.id,
          uuid: cmd.institution.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({
          type: 'upsert-institution',
          institution: resolved,
          isInsert: alloc.isInsert,
        });
        createdIds = { ...createdIds, institutionId: resolved.id };
        return;
      }

      case 'upsert-payee': {
        const alloc = allocateEntityId(
          workingState.payees,
          workingState.fileMeta.nextCounters.payee,
          'P',
          cmd.payee.id,
          cmd.payee.uuid
        );
        const resolved = stripUndefinedProps<Payee>({
          ...alloc.existing,
          ...cmd.payee,
          id: alloc.id,
          uuid: cmd.payee.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({ type: 'upsert-payee', payee: resolved, isInsert: alloc.isInsert });
        createdIds = { ...createdIds, payeeId: resolved.id };
        return;
      }

      case 'upsert-tag': {
        const alloc = allocateEntityId(
          workingState.tags,
          workingState.fileMeta.nextCounters.tag,
          'G',
          cmd.tag.id,
          cmd.tag.uuid
        );
        const resolved = stripUndefinedProps<Tag>({
          ...alloc.existing,
          ...cmd.tag,
          id: alloc.id,
          uuid: cmd.tag.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({ type: 'upsert-tag', tag: resolved, isInsert: alloc.isInsert });
        createdIds = { ...createdIds, tagId: resolved.id };
        return;
      }

      case 'upsert-security': {
        const alloc = allocateEntityId(
          workingState.securities,
          workingState.fileMeta.nextCounters.security,
          'E',
          cmd.security.id,
          cmd.security.uuid
        );
        const resolved = stripUndefinedProps<SecurityDef>({
          ...alloc.existing,
          ...cmd.security,
          id: alloc.id,
          uuid: cmd.security.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({
          type: 'upsert-security',
          security: resolved,
          isInsert: alloc.isInsert,
        });
        createdIds = { ...createdIds, securityId: resolved.id };
        return;
      }

      case 'upsert-transaction': {
        let autoPayeeId: string | undefined;
        const trimmedPayee = cmd.newPayeeName?.trim();
        if (trimmedPayee) {
          const matched = findPayeeByName(workingState, trimmedPayee);
          if (matched) {
            autoPayeeId = matched.id;
          } else {
            normalizeOne({ type: 'upsert-payee', payee: { name: trimmedPayee } });
            autoPayeeId = createdIds.payeeId;
          }
        }

        if (cmd.impliedPrices && cmd.impliedPrices.length > 0) {
          normalizeOne({ type: 'import-prices', prices: cmd.impliedPrices });
        }

        const alloc = allocateEntityId(
          workingState.transactions,
          workingState.fileMeta.nextCounters.transaction,
          'T',
          cmd.transaction.id,
          cmd.transaction.uuid,
          18
        );

        const splitsInput = autoPayeeId
          ? cmd.transaction.splits.map((sp) =>
              sp.payeeId ? sp : { ...sp, payeeId: autoPayeeId }
            )
          : cmd.transaction.splits;

        const resolvedTx = stripUndefinedProps<Transaction>({
          ...alloc.existing,
          ...cmd.transaction,
          id: alloc.id,
          uuid: cmd.transaction.uuid ?? alloc.existing?.uuid ?? nextUuid(),
          entryDate:
            cmd.transaction.entryDate ??
            alloc.existing?.entryDate ??
            cmd.transaction.postDate,
          splits: normalizeSplits(splitsInput),
        });

        pushAndApply({
          type: 'upsert-transaction',
          transaction: resolvedTx,
          isInsert: alloc.isInsert,
        });
        createdIds = { ...createdIds, transactionId: resolvedTx.id };
        return;
      }

      case 'upsert-schedule': {
        const alloc = allocateEntityId(
          workingState.schedules,
          workingState.fileMeta.nextCounters.schedule,
          'SCH',
          cmd.schedule.id,
          cmd.schedule.uuid
        );
        const tmpl = cmd.schedule.templateTransaction;
        const normalizedTemplate = stripUndefinedProps<Transaction>({
          ...tmpl,
          id: tmpl.id ?? '',
          uuid: tmpl.uuid || nextUuid(),
          splits: normalizeSplits(tmpl.splits),
        });
        const resolved = stripUndefinedProps<ScheduledTransaction>({
          ...alloc.existing,
          ...cmd.schedule,
          id: alloc.id,
          uuid: cmd.schedule.uuid ?? alloc.existing?.uuid ?? nextUuid(),
          templateTransaction: normalizedTemplate,
        });
        pushAndApply({
          type: 'upsert-schedule',
          schedule: resolved,
          isInsert: alloc.isInsert,
        });
        createdIds = { ...createdIds, scheduleId: resolved.id };
        return;
      }

      case 'enter-schedule-occurrence': {
        const sch = workingState.schedules[cmd.scheduleId];
        if (!sch) return;

        const dynamicLoanSplits =
          !cmd.overrideSplits && sch.type === 'loan-payment'
            ? buildLoanPaymentSplits(workingState, sch, cmd.postDate)
            : null;
        const rawSplits =
          cmd.overrideSplits ?? dynamicLoanSplits ?? sch.templateTransaction.splits;

        const allocTx = allocateEntityId(
          workingState.transactions,
          workingState.fileMeta.nextCounters.transaction,
          'T',
          undefined,
          undefined,
          18
        );
        const resolvedTx = stripUndefinedProps<Transaction>({
          id: allocTx.id,
          uuid: nextUuid(),
          postDate: cmd.postDate,
          entryDate: cmd.postDate,
          commodity: sch.templateTransaction.commodity,
          memo: cmd.overrideMemo ?? sch.templateTransaction.memo,
          splits: normalizeSplits(
            rawSplits.map((sp) => ({
              ...sp,
              reconcileState: 'not-reconciled',
              reconcileDate: undefined,
            }))
          ),
        });

        pushAndApply({
          type: 'enter-schedule-occurrence',
          scheduleId: sch.id,
          rawDueDate: cmd.rawDueDate,
          postDate: cmd.postDate,
          transaction: resolvedTx,
        });
        createdIds = { ...createdIds, transactionId: resolvedTx.id };
        return;
      }

      case 'upsert-report': {
        const alloc = allocateEntityId(
          workingState.reports,
          workingState.fileMeta.nextCounters.report,
          'R',
          cmd.report.id,
          cmd.report.uuid
        );
        const resolved = stripUndefinedProps<SavedReportConfig>({
          ...alloc.existing,
          ...cmd.report,
          id: alloc.id,
          uuid: cmd.report.uuid ?? alloc.existing?.uuid ?? nextUuid(),
        });
        pushAndApply({ type: 'upsert-report', report: resolved, isInsert: alloc.isInsert });
        createdIds = { ...createdIds, reportId: resolved.id };
        return;
      }

      case 'record-investment-trade': {
        const built = buildInvestmentTrade(workingState, cmd.spec);
        let stockAccountId = built.existingStockAccountId;
        if (!stockAccountId && built.stockAccountToCreate) {
          normalizeOne({ type: 'upsert-account', account: built.stockAccountToCreate });
          stockAccountId = createdIds.accountId;
        }
        if (!stockAccountId) {
          throw new Error('Failed to allocate stock sub-account for investment trade.');
        }
        if (built.impliedPrice) {
          normalizeOne({ type: 'upsert-price', price: built.impliedPrice });
        }
        normalizeOne({
          type: 'upsert-transaction',
          transaction: built.buildTransaction(stockAccountId),
        });
        return;
      }

      case 'create-amortized-loan': {
        const { spec } = cmd;
        const name = spec.name.trim();
        if (!name) {
          throw new Error('Loan account name is required.');
        }
        const acctType = spec.accountType ?? 'loan';
        const ccy = spec.currencyId ?? workingState.fileMeta.baseCurrencyId;
        const sf = smallestFractionForCommodity(workingState, ccy);
        const py = spec.paymentsPerYear ?? 12;
        const freq = spec.paymentFrequency ?? 'monthly';

        const periodicPayment = computeLoanPeriodicPayment(
          spec.principalAmount,
          spec.annualRatePercent,
          spec.termMonths,
          py,
          sf
        );
        const firstBreakdown = computeLoanAmortizationBreakdown(
          spec.principalAmount,
          spec.annualRatePercent,
          periodicPayment,
          py,
          sf
        );

        // Pre-allocate both the loan account ID and schedule ID so loan.scheduleId links cleanly
        const loanAlloc = allocateEntityId(
          workingState.accounts,
          workingState.fileMeta.nextCounters.account,
          'A',
          undefined,
          undefined
        );
        const schAlloc = allocateEntityId(
          workingState.schedules,
          workingState.fileMeta.nextCounters.schedule,
          'SCH',
          undefined,
          undefined
        );

        normalizeOne({
          type: 'upsert-account',
          account: {
            id: loanAlloc.id,
            name,
            type: acctType,
            parentId:
              acctType === 'asset-loan'
                ? STANDARD_ACCOUNT_IDS.asset
                : STANDARD_ACCOUNT_IDS.liability,
            institutionId: spec.institutionId ?? null,
            currencyId: ccy,
            openingDate: spec.openingDate,
            closed: false,
            favorite: false,
            loan: stripUndefinedProps<LoanMetadata>({
              interestRatePercent: spec.annualRatePercent,
              interestRateType: 'fixed',
              termMonths: spec.termMonths,
              periodicPayment,
              compoundingFrequency: py,
              interestCategoryId: spec.interestCategoryId,
              scheduleId: schAlloc.id,
              borrower: spec.borrower?.trim() || undefined,
            }),
          },
        });

        if (spec.disbursementAccountId && spec.principalAmount.num !== 0n) {
          const absP = absRational(spec.principalAmount);
          const loanInitVal = acctType === 'loan' ? negRational(absP) : absP;
          normalizeOne({
            type: 'upsert-transaction',
            transaction: {
              postDate: spec.openingDate,
              entryDate: spec.openingDate,
              commodity: ccy,
              memo: `${name} — Initial loan principal`,
              splits: [
                {
                  accountId: loanAlloc.id,
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: loanInitVal,
                  shares: loanInitVal,
                },
                {
                  accountId: spec.disbursementAccountId,
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: negRational(loanInitVal),
                  shares: negRational(loanInitVal),
                },
              ],
            },
          });
        }

        normalizeOne({
          type: 'upsert-schedule',
          schedule: {
            id: schAlloc.id,
            name: `${name} Payment`,
            type: 'loan-payment',
            occurrence: freq,
            occurrenceMultiplier: 1,
            startDate: spec.firstDueDate,
            nextDueDate: spec.firstDueDate,
            weekendOption: 'move-after',
            fixed: false,
            autoEnter: false,
            finished: false,
            recordedDates: [],
            templateTransaction: {
              id: '',
              uuid: nextUuid(),
              postDate: spec.firstDueDate,
              commodity: ccy,
              memo: `${name} scheduled payment`,
              splits: [
                {
                  id: 'S0001',
                  accountId: spec.paymentAccountId,
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: negRational(firstBreakdown.totalPayment),
                  shares: negRational(firstBreakdown.totalPayment),
                },
                {
                  id: 'S0002',
                  accountId: loanAlloc.id,
                  action: 'amortization',
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: firstBreakdown.principalPortion,
                  shares: firstBreakdown.principalPortion,
                },
                {
                  id: 'S0003',
                  accountId: spec.interestCategoryId,
                  action: 'interest',
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: firstBreakdown.interestPortion,
                  shares: firstBreakdown.interestPortion,
                },
              ],
            },
          },
        });
        createdIds = { ...createdIds, accountId: loanAlloc.id, scheduleId: schAlloc.id };
        return;
      }
    }
  };

  normalizeOne(input);

  const resolvedCommand: ResolvedLedgerCommand = stripUndefinedProps({
    __resolved: true,
    commandId: options.commandId ?? nextUuid(),
    seq: options.seq,
    actions,
  });

  return {
    command: resolvedCommand,
    state: workingState,
    createdIds,
  };
}

function extractCreatedIdsFromActions(
  actions: readonly ResolvedAtomicCommand[]
): CommandCreatedIds {
  let ids: CommandCreatedIds = {};
  for (const act of actions) {
    switch (act.type) {
      case 'upsert-account':
        ids = { ...ids, accountId: act.account.id };
        break;
      case 'upsert-institution':
        ids = { ...ids, institutionId: act.institution.id };
        break;
      case 'upsert-payee':
        ids = { ...ids, payeeId: act.payee.id };
        break;
      case 'upsert-tag':
        ids = { ...ids, tagId: act.tag.id };
        break;
      case 'upsert-security':
        ids = { ...ids, securityId: act.security.id };
        break;
      case 'upsert-transaction':
        ids = { ...ids, transactionId: act.transaction.id };
        break;
      case 'enter-schedule-occurrence':
        ids = { ...ids, transactionId: act.transaction.id };
        break;
      case 'upsert-schedule':
        ids = { ...ids, scheduleId: act.schedule.id };
        break;
      case 'upsert-report':
        ids = { ...ids, reportId: act.report.id };
        break;
    }
  }
  return ids;
}

export function normalizeLedgerCommand(
  state: LedgerState,
  input: LedgerCommand,
  options: NormalizeCommandOptions = {}
): ResolvedLedgerCommand {
  return normalizeAndApplyLedgerCommand(state, input, options).command;
}

/**
 * Applies either a pre-resolved `ResolvedLedgerCommand` (100% pure, deterministic) or a
 * raw `LedgerCommandInput` (normalizing it first).
 */
export function applyLedgerCommand(
  state: LedgerState,
  command: LedgerCommand,
  options?: NormalizeCommandOptions
): LedgerState {
  if (isResolvedLedgerCommand(command)) {
    return applyResolvedLedgerCommand(state, command);
  }
  return normalizeAndApplyLedgerCommand(state, command, options).state;
}
