// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Command-sourcing types separating caller intent (`LedgerCommandInput`) from normalized,
 * deterministic, JSON-serializable events (`ResolvedLedgerCommand`).
 */

import type { IsoDate } from '../calendar.js';
import type {
  Account,
  Budget,
  CurrencyDef,
  Institution,
  Payee,
  PriceEntry,
  ReconcileState,
  SavedReportConfig,
  ScheduleFrequency,
  ScheduledTransaction,
  SecurityDef,
  Split,
  Tag,
  Transaction,
  TransactionTemplate,
} from '../entities.js';
import type { InvestmentTradeSpec } from '../investments.js';
import type { Rational } from '../rational.js';

export type SplitInput = Omit<Split, 'id'> & { readonly id?: string };

export type TransactionInput = Omit<Transaction, 'id' | 'uuid' | 'splits'> & {
  readonly id?: string;
  readonly uuid?: string;
  readonly splits: readonly SplitInput[];
};

export interface LoanAdditionalSplitInput {
  readonly accountId: string;
  readonly amount: Rational;
  readonly memo?: string;
}

export interface CreateAmortizedLoanSpec {
  readonly name: string;
  readonly accountType?: 'loan' | 'asset-loan';
  readonly currencyId?: string;
  readonly institutionId?: string | null;
  readonly openingDate: IsoDate;
  readonly principalAmount: Rational;
  readonly annualRatePercent: Rational;
  readonly interestRateType?: 'fixed' | 'variable';
  readonly interestRateHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly termMonths: number;
  readonly finalPayment?: Rational;
  readonly periodicPaymentOverride?: Rational;
  readonly interestCalculation?: 'payment-received' | 'payment-due';
  readonly paymentFrequency?: ScheduleFrequency;
  readonly paymentsPerYear?: number;
  readonly firstDueDate: IsoDate;
  readonly paymentAccountId: string;
  readonly interestCategoryId: string;
  readonly disbursementAccountId?: string;
  readonly additionalSplits?: readonly LoanAdditionalSplitInput[];
  readonly borrower?: string;
}

export interface UpdateAmortizedLoanSpec {
  readonly accountId: string;
  readonly name: string;
  readonly institutionId?: string | null;
  readonly annualRatePercent: Rational;
  readonly interestRateType: 'fixed' | 'variable';
  readonly interestRateHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly termMonths?: number;
  readonly periodicPayment: Rational;
  readonly finalPayment?: Rational;
  readonly compoundingFrequency?: number;
  readonly interestCalculation?: 'payment-received' | 'payment-due';
  readonly interestCategoryId: string;
  readonly paymentAccountId?: string;
  readonly paymentFrequency?: ScheduleFrequency;
  readonly nextDueDate?: IsoDate;
  readonly additionalSplits?: readonly LoanAdditionalSplitInput[];
  readonly borrower?: string;
}

export type LedgerCommandInput =
  | {
      readonly type: 'upsert-account';
      readonly account: Omit<Account, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-account'; readonly accountId: string }
  | { readonly type: 'toggle-account-favorite'; readonly accountId: string }
  | {
      readonly type: 'upsert-institution';
      readonly institution: Omit<Institution, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-institution'; readonly institutionId: string }
  | {
      readonly type: 'upsert-payee';
      readonly payee: Omit<Payee, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-payee'; readonly payeeId: string }
  | {
      readonly type: 'merge-payees';
      readonly targetPayeeId: string;
      readonly sourcePayeeIds: readonly string[];
    }
  | {
      readonly type: 'upsert-tag';
      readonly tag: Omit<Tag, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-tag'; readonly tagId: string; readonly reassignToTagId?: string }
  | { readonly type: 'upsert-currency'; readonly currency: CurrencyDef }
  | {
      readonly type: 'upsert-security';
      readonly security: Omit<SecurityDef, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-security'; readonly securityId: string }
  | { readonly type: 'upsert-price'; readonly price: PriceEntry }
  | { readonly type: 'import-prices'; readonly prices: readonly PriceEntry[] }
  | {
      readonly type: 'delete-price';
      readonly fromId: string;
      readonly toId: string;
      readonly date: IsoDate;
    }
  | {
      readonly type: 'upsert-transaction';
      readonly transaction: TransactionInput;
      /** Optional payee name resolved or created atomically for splits lacking an explicit `payeeId`. */
      readonly newPayeeName?: string;
      readonly impliedPrices?: readonly PriceEntry[];
    }
  | { readonly type: 'delete-transaction'; readonly transactionId: string }
  | {
      readonly type: 'set-split-reconcile-state';
      readonly transactionId: string;
      readonly splitId: string;
      readonly reconcileState: ReconcileState;
      readonly reconcileDate?: IsoDate;
    }
  | {
      readonly type: 'finish-reconciliation';
      readonly accountId: string;
      readonly statementDate: IsoDate;
      readonly endingBalance: Rational;
    }
  | {
      readonly type: 'delete-latest-reconciliation';
      readonly accountId: string;
    }
  | {
      readonly type: 'upsert-schedule';
      readonly schedule: Omit<ScheduledTransaction, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-schedule'; readonly scheduleId: string }
  | {
      readonly type: 'enter-schedule-occurrence';
      readonly scheduleId: string;
      readonly rawDueDate: IsoDate;
      readonly postDate: IsoDate;
      readonly overrideSplits?: readonly SplitInput[];
      readonly overrideMemo?: string;
      /** Optional single-occurrence extra principal for `loan-payment` schedules. */
      readonly extraPrincipal?: Rational;
    }
  | {
      readonly type: 'skip-schedule-occurrence';
      readonly scheduleId: string;
      readonly rawDueDate: IsoDate;
    }
  | {
      readonly type: 'upsert-report';
      readonly report: Omit<SavedReportConfig, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-report'; readonly reportId: string }
  | {
      readonly type: 'upsert-budget';
      readonly budget: Omit<Budget, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-budget'; readonly budgetId: string }
  | { readonly type: 'record-investment-trade'; readonly spec: InvestmentTradeSpec }
  | { readonly type: 'create-amortized-loan'; readonly spec: CreateAmortizedLoanSpec }
  | { readonly type: 'update-amortized-loan'; readonly spec: UpdateAmortizedLoanSpec }
  | {
      readonly type: 'accept-imported-transactions';
      readonly transactionIds: readonly string[];
    }
  | {
      readonly type: 'manual-match-transactions';
      readonly accountId: string;
      readonly transactionIds: readonly [string, string];
    }
  | {
      readonly type: 'unmatch-transaction';
      readonly transactionId: string;
      readonly accountId?: string;
    }
  | {
      readonly type: 'void-transaction';
      readonly transactionId: string;
      readonly voidDate?: IsoDate;
      readonly memo?: string;
    }
  | {
      readonly type: 'unvoid-transaction';
      readonly transactionId: string;
    }
  | {
      readonly type: 'move-transaction-account';
      readonly transactionId: string;
      readonly fromAccountId: string;
      readonly toAccountId: string;
    }
  | {
      readonly type: 'upsert-transaction-template';
      readonly template: Omit<TransactionTemplate, 'id' | 'uuid'> & {
        readonly id?: string;
        readonly uuid?: string;
      };
    }
  | { readonly type: 'delete-transaction-template'; readonly templateId: string }
  | {
      readonly type: 'batch';
      readonly commands: readonly LedgerCommandInput[];
      readonly label?: string;
    };

export type ResolvedAtomicCommand =
  | {
      readonly type: 'upsert-account';
      readonly account: Account;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-account'; readonly accountId: string }
  | { readonly type: 'toggle-account-favorite'; readonly accountId: string }
  | {
      readonly type: 'upsert-institution';
      readonly institution: Institution;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-institution'; readonly institutionId: string }
  | {
      readonly type: 'upsert-payee';
      readonly payee: Payee;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-payee'; readonly payeeId: string }
  | {
      readonly type: 'merge-payees';
      readonly targetPayeeId: string;
      readonly sourcePayeeIds: readonly string[];
    }
  | {
      readonly type: 'upsert-tag';
      readonly tag: Tag;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-tag'; readonly tagId: string; readonly reassignToTagId?: string }
  | { readonly type: 'upsert-currency'; readonly currency: CurrencyDef }
  | {
      readonly type: 'upsert-security';
      readonly security: SecurityDef;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-security'; readonly securityId: string }
  | { readonly type: 'upsert-price'; readonly price: PriceEntry }
  | { readonly type: 'import-prices'; readonly prices: readonly PriceEntry[] }
  | {
      readonly type: 'delete-price';
      readonly fromId: string;
      readonly toId: string;
      readonly date: IsoDate;
    }
  | {
      readonly type: 'upsert-transaction';
      readonly transaction: Transaction;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-transaction'; readonly transactionId: string }
  | {
      readonly type: 'set-split-reconcile-state';
      readonly transactionId: string;
      readonly splitId: string;
      readonly reconcileState: ReconcileState;
      readonly reconcileDate?: IsoDate;
    }
  | {
      readonly type: 'finish-reconciliation';
      readonly accountId: string;
      readonly statementDate: IsoDate;
      readonly endingBalance: Rational;
    }
  | {
      readonly type: 'delete-latest-reconciliation';
      readonly accountId: string;
    }
  | {
      readonly type: 'upsert-schedule';
      readonly schedule: ScheduledTransaction;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-schedule'; readonly scheduleId: string }
  | {
      readonly type: 'enter-schedule-occurrence';
      readonly scheduleId: string;
      readonly rawDueDate: IsoDate;
      readonly postDate: IsoDate;
      readonly transaction: Transaction;
    }
  | {
      readonly type: 'skip-schedule-occurrence';
      readonly scheduleId: string;
      readonly rawDueDate: IsoDate;
    }
  | {
      readonly type: 'upsert-report';
      readonly report: SavedReportConfig;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-report'; readonly reportId: string }
  | {
      readonly type: 'upsert-budget';
      readonly budget: Budget;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-budget'; readonly budgetId: string }
  | {
      readonly type: 'upsert-transaction-template';
      readonly template: TransactionTemplate;
      readonly isInsert: boolean;
    }
  | { readonly type: 'delete-transaction-template'; readonly templateId: string };

export interface ResolvedLedgerCommand {
  readonly __resolved: true;
  readonly commandId: string;
  readonly seq?: number;
  readonly actions: readonly ResolvedAtomicCommand[];
}

export type LedgerCommand = LedgerCommandInput | ResolvedLedgerCommand;

export interface CommandCreatedIds {
  readonly accountId?: string;
  readonly institutionId?: string;
  readonly payeeId?: string;
  readonly tagId?: string;
  readonly securityId?: string;
  readonly transactionId?: string;
  readonly scheduleId?: string;
  readonly reportId?: string;
  readonly budgetId?: string;
  readonly templateId?: string;
}

export interface NormalizeCommandOptions {
  readonly uuidGenerator?: () => string;
  readonly commandId?: string;
  readonly seq?: number;
}

export function isResolvedLedgerCommand(command: LedgerCommand): command is ResolvedLedgerCommand {
  return Boolean(
    command &&
    typeof command === 'object' &&
    '__resolved' in command &&
    command.__resolved === true,
  );
}
