import type { AccountRepository } from '../../core/repositories/AccountRepository';
import type { TransactionRepository } from '../../core/repositories/TransactionRepository';
import { STORES } from '../../core/db/schema';
import { isCreditAccount } from '../../types/account';
import type { StoredEntity } from '../../types/adapter';
import type { Transaction } from '../../types/transaction';
import { dayjs, todayDate } from '../../utils/date';
import {
  buildAutoRepayTransactionId,
  computeAutoRepayDueAmount,
  enumerateDueRepaymentCycles,
  hasAutoRepayRecordForCycle,
} from '../finance/creditAutoRepay';

const MAX_AUTO_REPAY_LOOKBACK_DAYS = 85;

export interface AutoRepayRunResult {
  createdCount: number;
  createdTransactions: Transaction[];
}

export class CreditAutoRepayService {
  private acctRepo: AccountRepository;
  private txRepo: TransactionRepository;
  private pendingChain: Promise<void> = Promise.resolve();

  constructor(acctRepo: AccountRepository, txRepo: TransactionRepository) {
    this.acctRepo = acctRepo;
    this.txRepo = txRepo;
  }

  runAutoRepayIfNeeded(asOfDate: string = todayDate()): Promise<AutoRepayRunResult> {
    const task = this.pendingChain.then(() => this.executeAutoRepay(asOfDate));
    this.pendingChain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  private async executeAutoRepay(asOfDate: string): Promise<AutoRepayRunResult> {
    const precheckAccounts = await this.acctRepo.findAll();
    const hasEligibleCredit = precheckAccounts.some(
      (acct) =>
        isCreditAccount(acct) &&
        !acct.isArchived &&
        acct.autoRepay &&
        acct.billingDay &&
        acct.repaymentDay &&
        acct.repaymentAccountId
    );
    if (!hasEligibleCredit) {
      return { createdCount: 0, createdTransactions: [] };
    }

    return this.txRepo.runInTransaction([STORES.ACCOUNTS, STORES.TRANSACTIONS], async (tx) => {
      const acctRepo = this.acctRepo.withTransaction(tx);
      const txRepo = this.txRepo.withTransaction(tx);
      const [accounts, rawTxs] = await Promise.all([acctRepo.findAll(), txRepo.findAllRaw()]);
      const activeTxs = rawTxs.filter((t) => !(t as Transaction & Partial<StoredEntity>).deletedAt);
      const acctMap = new Map(accounts.map((a) => [a.id, a]));
      const createdTransactions: Transaction[] = [];

      for (const acct of accounts) {
        if (
          !isCreditAccount(acct) ||
          acct.isArchived ||
          !acct.autoRepay ||
          !acct.billingDay ||
          !acct.repaymentDay ||
          !acct.repaymentAccountId
        ) {
          continue;
        }

        const repayAcct = acctMap.get(acct.repaymentAccountId);
        if (!repayAcct || repayAcct.isArchived || isCreditAccount(repayAcct) || repayAcct.id === acct.id) {
          continue;
        }

        const rawEnabledFrom = acct.autoRepayEnabledAt || asOfDate;
        const minLookbackDate = dayjs(asOfDate)
          .subtract(MAX_AUTO_REPAY_LOOKBACK_DAYS, 'day')
          .format('YYYY-MM-DD');
        const enabledFrom = rawEnabledFrom < minLookbackDate ? minLookbackDate : rawEnabledFrom;
        const cycles = enumerateDueRepaymentCycles({
          billingDay: acct.billingDay,
          repaymentDay: acct.repaymentDay,
          enabledFrom,
          asOfDate,
        });

        if (cycles.length === 0) continue;

        const acctTxs = activeTxs.filter((t) => t.accountId === acct.id || t.toAccountId === acct.id);
        let runningCreditBalance = acct.balance;

        for (const { repayDate, statementEndDate } of cycles) {
          if (hasAutoRepayRecordForCycle(rawTxs, acct.id, repayDate)) {
            continue;
          }

          const repayAmount = computeAutoRepayDueAmount({
            creditAccountId: acct.id,
            currentAccountBalance: runningCreditBalance,
            allAccountTxs: acctTxs,
            statementEndDate,
            repayDate,
          });

          if (repayAmount <= 0) {
            continue;
          }

          await acctRepo.adjustBalance(repayAcct.id, -repayAmount);
          await acctRepo.adjustBalance(acct.id, repayAmount);

          const createdTx = await txRepo.create({
            id: buildAutoRepayTransactionId(acct.id, repayDate),
            type: 'transfer',
            amount: repayAmount,
            accountId: repayAcct.id,
            toAccountId: acct.id,
            categoryId: 'cat_transfer',
            date: repayDate,
            note: `自动还款: ${acct.name}`,
            ext: {
              autoRepayCreditAccountId: acct.id,
              autoRepayDate: repayDate,
              autoRepayStatementDate: statementEndDate,
            },
          });

          rawTxs.push(createdTx);
          activeTxs.push(createdTx);
          acctTxs.push(createdTx);
          runningCreditBalance += repayAmount;
          createdTransactions.push(createdTx);
        }
      }

      return {
        createdCount: createdTransactions.length,
        createdTransactions,
      };
    });
  }
}
