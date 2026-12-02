import type { Account, AccountType } from '../../types/account';
import { getIncludedNetWorthAccountIds } from '../finance/balanceCalculator';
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

  constructor(
    acctRepo: AccountRepository,
    txRepo?: TransactionRepository,
    runMiddleware?: MiddlewareRunner
  ) {
    this.acctRepo = acctRepo;
    this.txRepo = txRepo;
    this.runMiddleware = runMiddleware;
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
    const existing = await this.acctRepo.findById(id);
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
        const linked = await this.acctRepo.findById(nextRepaymentAccountId!);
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
    }

    return this.acctRepo.update(id, updates);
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

  async deleteAccount(id: string, force: boolean = false): Promise<void> {
    return this.acctRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const acctRepo = this.acctRepo.withTransaction(tx);
        const txRepo = this.txRepo?.withTransaction(tx);
        const all = await acctRepo.findAll();
        if (all.length <= 1) {
          throw new Error('系统至少需保留一个资金账户');
        }

        if (txRepo) {
          const txs = await txRepo.findByAccount(id);
          if (txs.length > 0) {
            if (!force) {
              throw new Error(`该账户下已有 ${txs.length} 条交易流水`);
            }
            for (const item of txs) {
              await txRepo.delete(item.id);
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
      }
    );
  }
}
