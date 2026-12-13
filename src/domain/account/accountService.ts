import type { Account, AccountType } from '../../types/account';
import type { LoanStatus, Transaction } from '../../types/transaction';
import {
  computeAccountTransactionDelta,
  getIncludedNetWorthAccountIds,
} from '../finance/balanceCalculator';
import type { MiddlewareRunner } from '../../types/middleware';
import type { AccountRepository } from '../../core/repositories/AccountRepository';
import type { TransactionRepository } from '../../core/repositories/TransactionRepository';
import { STORES } from '../../core/db/schema';
import { todayDate } from '../../utils/date';

export interface CreateAccountInput {
  name: string;
  note?: string;
  type: AccountType;
  initialBalance?: number;
  currency?: string;
  icon?: string;
  color?: string;
  includeInNetWorth?: boolean;
  creditLimit?: number;
  billingDay?: number;
  repaymentDay?: number;
  repaymentAccountId?: string;
  autoRepay?: boolean;
  autoRepayEnabledAt?: string;
}

export interface UpdateAccountInput {
  name?: string;
  note?: string;
  type?: AccountType;
  icon?: string;
  color?: string;
  includeInNetWorth?: boolean;
  creditLimit?: number;
  billingDay?: number;
  repaymentDay?: number;
  repaymentAccountId?: string;
  autoRepay?: boolean;
  autoRepayEnabledAt?: string;
}

export interface DeleteAccountOptions {
  force?: boolean;
  migrateToAccountId?: string;
}

const AUTO_REPAY_PREREQUISITE_ERROR = '开启自动还款需先设置出账日、还款日和关联还款账户';

function validateDayOfMonth(day: number | undefined, label: string): void {
  if (day === undefined) return;
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new Error(`${label}必须为 1 到 31 之间的整数`);
  }
}

export class AccountService {
  private acctRepo: AccountRepository;
  private txRepo?: TransactionRepository;
  private runMiddleware?: MiddlewareRunner;
  private onAttachmentPossiblyOrphaned?: (attachmentId: string) => Promise<void>;

  constructor(
    acctRepo: AccountRepository,
    txRepo?: TransactionRepository,
    runMiddleware?: MiddlewareRunner,
    onAttachmentPossiblyOrphaned?: (attachmentId: string) => Promise<void>
  ) {
    this.acctRepo = acctRepo;
    this.txRepo = txRepo;
    this.runMiddleware = runMiddleware;
    this.onAttachmentPossiblyOrphaned = onAttachmentPossiblyOrphaned;
  }

  async listAccounts(): Promise<Account[]> {
    return this.acctRepo.findAll();
  }

  async createAccount(input: CreateAccountInput): Promise<Account> {
    if (!input.name || !input.name.trim()) {
      throw new Error('账户名称不能为空');
    }

    const isCredit = input.type === 'credit';
    if (isCredit) {
      validateDayOfMonth(input.billingDay, '每月出账日');
      validateDayOfMonth(input.repaymentDay, '每月还款日');
    }

    const wantAutoRepay = isCredit && Boolean(input.autoRepay);
    if (wantAutoRepay) {
      if (!input.billingDay || !input.repaymentDay || !input.repaymentAccountId) {
        throw new Error(AUTO_REPAY_PREREQUISITE_ERROR);
      }
      const linked = await this.acctRepo.findById(input.repaymentAccountId);
      if (!linked || linked.type === 'credit') {
        throw new Error('关联还款账户无效');
      }
    }

    return this.acctRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const acctRepo = this.acctRepo.withTransaction(tx);
        const txRepo = this.txRepo?.withTransaction(tx);
        const all = await acctRepo.findAll();
        const sortOrder =
          all.length > 0 ? Math.max(...all.map((a) => a.sortOrder)) + 1 : 1;

        const created = await acctRepo.create({
          name: input.name.trim(),
          note: input.note?.trim() || undefined,
          type: input.type,
          balance: input.initialBalance || 0,
          currency: input.currency || 'CNY',
          icon: input.icon || (isCredit ? 'credit-card' : 'wallet'),
          color: input.color,
          includeInNetWorth: input.includeInNetWorth ?? true,
          creditLimit: isCredit ? input.creditLimit : undefined,
          billingDay: isCredit ? input.billingDay : undefined,
          repaymentDay: isCredit ? input.repaymentDay : undefined,
          repaymentAccountId: isCredit ? input.repaymentAccountId : undefined,
          autoRepay: wantAutoRepay,
          autoRepayEnabledAt: wantAutoRepay
            ? input.autoRepayEnabledAt || todayDate()
            : undefined,
          sortOrder,
        });

        if (txRepo && input.initialBalance && input.initialBalance !== 0) {
          const today = todayDate();
          await txRepo.create({
            type: 'reconcile',
            amount: Math.abs(input.initialBalance),
            reconcileDiff: input.initialBalance,
            accountId: created.id,
            categoryId: 'cat_reconcile',
            date: today,
            note: input.initialBalance > 0 ? '初始余额' : '初始欠款',
          });
        }

        return created;
      }
    );
  }

  async updateAccount(id: string, patch: UpdateAccountInput): Promise<Account> {
    return this.acctRepo.runInTransaction([STORES.ACCOUNTS], async (tx) => {
      const acctRepo = this.acctRepo.withTransaction(tx);
      const existing = await acctRepo.findById(id);
      if (!existing) {
        throw new Error('账户不存在');
      }

      const updates: Partial<Account> = {};
      if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (!trimmed) {
          throw new Error('账户名称不能为空');
        }
        updates.name = trimmed;
      }
      if (patch.note !== undefined) updates.note = patch.note.trim() || undefined;
      if (patch.type !== undefined) updates.type = patch.type;
      if (patch.icon !== undefined) updates.icon = patch.icon;
      if (patch.color !== undefined) updates.color = patch.color;
      if (patch.includeInNetWorth !== undefined) updates.includeInNetWorth = patch.includeInNetWorth;

      const nextType = patch.type ?? existing.type;
      if (nextType !== 'credit') {
        updates.creditLimit = undefined;
        updates.billingDay = undefined;
        updates.repaymentDay = undefined;
        updates.repaymentAccountId = undefined;
        updates.autoRepay = false;
        updates.autoRepayEnabledAt = undefined;
      } else {
        if ('creditLimit' in patch) updates.creditLimit = patch.creditLimit;
        if ('billingDay' in patch) {
          validateDayOfMonth(patch.billingDay, '每月出账日');
          updates.billingDay = patch.billingDay;
        }
        if ('repaymentDay' in patch) {
          validateDayOfMonth(patch.repaymentDay, '每月还款日');
          updates.repaymentDay = patch.repaymentDay;
        }
        if ('repaymentAccountId' in patch) {
          updates.repaymentAccountId = patch.repaymentAccountId;
        }

        const nextBillingDay = 'billingDay' in patch ? patch.billingDay : existing.billingDay;
        const nextRepaymentDay = 'repaymentDay' in patch ? patch.repaymentDay : existing.repaymentDay;
        const nextRepaymentAccountId =
          'repaymentAccountId' in patch ? patch.repaymentAccountId : existing.repaymentAccountId;
        const hasCompleteAutoRepayConfig = Boolean(
          nextBillingDay && nextRepaymentDay && nextRepaymentAccountId && nextRepaymentAccountId !== id
        );

        if (patch.autoRepay === true) {
          if (!hasCompleteAutoRepayConfig) {
            throw new Error(AUTO_REPAY_PREREQUISITE_ERROR);
          }
          const linked = await acctRepo.findById(nextRepaymentAccountId!);
          if (!linked || linked.type === 'credit') {
            throw new Error('关联还款账户无效');
          }
          updates.autoRepay = true;
          updates.autoRepayEnabledAt =
            patch.autoRepayEnabledAt || existing.autoRepayEnabledAt || todayDate();
        } else if (patch.autoRepay === false) {
          updates.autoRepay = false;
          updates.autoRepayEnabledAt = undefined;
        } else if (existing.autoRepay) {
          if (!hasCompleteAutoRepayConfig) {
            updates.autoRepay = false;
            updates.autoRepayEnabledAt = undefined;
          } else if (!existing.autoRepayEnabledAt || 'autoRepayEnabledAt' in patch) {
            updates.autoRepayEnabledAt =
              patch.autoRepayEnabledAt || existing.autoRepayEnabledAt || todayDate();
          }
        }

        if (existing.type !== 'credit') {
          const allAccounts = await acctRepo.findAll();
          for (const acct of allAccounts) {
            if (acct.id !== id && acct.repaymentAccountId === id) {
              await acctRepo.update(acct.id, {
                repaymentAccountId: undefined,
                autoRepay: false,
                autoRepayEnabledAt: undefined,
              });
            }
          }
        }
      }

      return acctRepo.update(id, updates);
    });
  }

  async calculateNetWorth(): Promise<number> {
    const handler = async () => this.internalCalculateNetWorth();
    if (this.runMiddleware) {
      return this.runMiddleware('account:netWorth', {}, handler);
    }
    return handler();
  }

  private async internalCalculateNetWorth(): Promise<number> {
    const accounts = await this.acctRepo.findAll();
    const includedIds = getIncludedNetWorthAccountIds(accounts);
    return accounts.reduce(
      (acc, cur) => acc + (includedIds.has(cur.id) ? cur.balance : 0),
      0
    );
  }

  async deleteAccount(id: string, options: DeleteAccountOptions = {}): Promise<void> {
    const { force = false, migrateToAccountId } = options;
    const deletedTxs = await this.acctRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const acctRepo = this.acctRepo.withTransaction(tx);
        const txRepo = this.txRepo?.withTransaction(tx);
        const all = await acctRepo.findAll();
        if (all.length <= 1) {
          throw new Error('系统至少需保留一个资金账户');
        }

        if (migrateToAccountId !== undefined) {
          if (migrateToAccountId === id) {
            throw new Error('不能将账单转移至当前待删除账户');
          }
          const targetExists = all.some((acct) => acct.id === migrateToAccountId);
          if (!targetExists) {
            throw new Error('目标转移账户不存在');
          }
        }

        const removedTxs: Transaction[] = [];
        if (txRepo) {
          const allTxs = await txRepo.findAll();
          const txs = allTxs.filter((item) => item.accountId === id || item.toAccountId === id);

          if (txs.length > 0 && migrateToAccountId) {
            // Shifting each transaction's signed delta for `id` onto `migrateToAccountId`
            // conserves total net worth and cancels internal transfers between the two accounts.
            let targetBalanceDelta = 0;
            for (const item of txs) {
              targetBalanceDelta += computeAccountTransactionDelta(item, id);

              const isInternalTransfer =
                item.type === 'transfer' &&
                ((item.accountId === id && item.toAccountId === migrateToAccountId) ||
                  (item.accountId === migrateToAccountId && item.toAccountId === id));

              if (isInternalTransfer) {
                await txRepo.delete(item.id);
                removedTxs.push(item);
              } else {
                const txPatch: Partial<Transaction> = {};
                if (item.accountId === id) txPatch.accountId = migrateToAccountId;
                if (item.toAccountId === id) txPatch.toAccountId = migrateToAccountId;
                await txRepo.update(item.id, txPatch);
              }
            }

            if (targetBalanceDelta !== 0) {
              await acctRepo.adjustBalance(migrateToAccountId, targetBalanceDelta);
            }
          } else if (txs.length > 0) {
            if (!force) {
              throw new Error(`该账户下已有 ${txs.length} 条交易流水`);
            }
            const deletedIds = new Set(txs.map((item) => item.id));
            const survivingTxs = allTxs.filter((item) => !deletedIds.has(item.id));
            const loanDeductions = new Map<string, number>();
            const affectedOffsetExpenseIds = new Set<string>();

            for (const item of txs) {
              if (!item.isPlanned && item.type === 'transfer' && item.toAccountId) {
                if (item.accountId === id && item.toAccountId !== id) {
                  await acctRepo.adjustBalance(item.toAccountId, -item.amount);
                } else if (item.toAccountId === id && item.accountId !== id) {
                  await acctRepo.adjustBalance(item.accountId, item.amount);
                }
              }

              if (
                item.type === 'loan' &&
                item.loanRole === 'repayment' &&
                item.relatedLoanId &&
                !deletedIds.has(item.relatedLoanId)
              ) {
                loanDeductions.set(
                  item.relatedLoanId,
                  (loanDeductions.get(item.relatedLoanId) || 0) + item.amount
                );
              }

              if (
                item.type === 'income' &&
                item.offsetTransactionId &&
                !deletedIds.has(item.offsetTransactionId)
              ) {
                affectedOffsetExpenseIds.add(item.offsetTransactionId);
              }

              await txRepo.delete(item.id);
              removedTxs.push(item);
            }

            for (const [loanId, deducted] of loanDeductions) {
              const orig = await txRepo.findById(loanId);
              if (orig && orig.type === 'loan') {
                const nextRepaid = Math.max(0, (orig.repaidAmount || 0) - deducted);
                let nextStatus: LoanStatus = 'pending';
                if (nextRepaid >= orig.amount) {
                  nextStatus = 'settled';
                } else if (nextRepaid > 0) {
                  nextStatus = 'partially_repaid';
                }
                await txRepo.update(orig.id, {
                  repaidAmount: nextRepaid,
                  loanStatus: nextStatus,
                });
              }
            }

            for (const surviving of survivingTxs) {
              const txPatch: Partial<Transaction> = {};
              if (surviving.relatedLoanId && deletedIds.has(surviving.relatedLoanId)) {
                txPatch.relatedLoanId = undefined;
              }
              if (
                surviving.type === 'income' &&
                surviving.offsetTransactionId &&
                deletedIds.has(surviving.offsetTransactionId)
              ) {
                txPatch.offsetTransactionId = undefined;
              }
              if (Object.keys(txPatch).length > 0) {
                await txRepo.update(surviving.id, txPatch);
              }
            }

            for (const expId of affectedOffsetExpenseIds) {
              const exp = await txRepo.findById(expId);
              if (exp && exp.isReimbursable && exp.reimburseStatus === 'settled') {
                const hasOtherOffset = survivingTxs.some(
                  (t) => t.type === 'income' && t.offsetTransactionId === expId
                );
                if (!hasOtherOffset) {
                  await txRepo.update(exp.id, { reimburseStatus: 'pending' });
                }
              }
            }
          }
        }
        for (const acct of all) {
          if (acct.id !== id && acct.repaymentAccountId === id) {
            await acctRepo.update(acct.id, {
              repaymentAccountId: undefined,
              autoRepay: false,
              autoRepayEnabledAt: undefined,
            });
          }
        }
        await acctRepo.delete(id);
        return removedTxs;
      }
    );

    if (this.runMiddleware && deletedTxs.length > 0) {
      for (const deletedTx of deletedTxs) {
        await this.runMiddleware(
          'transaction:delete',
          { id: deletedTx.id, options: { unlinkOffsets: true }, deletedTx },
          async () => undefined
        );
      }
    }

    if (this.onAttachmentPossiblyOrphaned && deletedTxs.length > 0) {
      const attachmentIds = new Set<string>();
      for (const deletedTx of deletedTxs) {
        if (deletedTx.voucher?.attachmentId) {
          attachmentIds.add(deletedTx.voucher.attachmentId);
        }
      }
      for (const attachmentId of attachmentIds) {
        await this.onAttachmentPossiblyOrphaned(attachmentId);
      }
    }
  }
}
