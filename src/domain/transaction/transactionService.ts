import type {
  Transaction,
  TransactionType,
  LoanRole,
  LoanStatus,
  VoucherAttachment,
} from '../../types/transaction';
import type { MiddlewareRunner } from '../../types/middleware';
import type { TransactionAdapter } from '../../types/adapter';
import type { TransactionRepository } from '../../core/repositories/TransactionRepository';
import type { AccountRepository } from '../../core/repositories/AccountRepository';
import type { CategoryRepository } from '../../core/repositories/CategoryRepository';
import { STORES } from '../../core/db/schema';
import { todayDate, currentYearMonth } from '../../utils/date';
import { computePendingInstallments, type ActiveInstallment } from '../finance/amortization';
import { buildOffsetMap } from '../finance/balanceCalculator';
import { isPlannedTransaction, resolveIsPlannedForDate } from '../finance/plannedTransaction';

export interface CreateTransactionInput {
  type: TransactionType;
  amount: number;
  accountId: string;
  categoryId: string;
  toAccountId?: string;
  date: string;
  note?: string;
  tags?: string[];
  createdAt?: string;

  loanParty?: string;
  loanDirection?: 'lend' | 'borrow';
  loanRole?: LoanRole;
  relatedLoanId?: string;

  isReimbursable?: boolean;
  reimburseTarget?: string;

  offsetTransactionId?: string;

  voucher?: VoucherAttachment;

  ext?: Record<string, unknown>;
}

export interface ReconcileInput {
  accountId: string;
  targetBalance: number;
  date: string;
  note?: string;
}

export interface PendingSettlementSummary {
  lendPendingAmount: number;
  reimbPendingAmount: number;
  borrowPendingAmount: number;
  installmentPendingAmount: number;
  netPendingAmount: number;
  pendingLoans: Transaction[];
  pendingReimbursements: Transaction[];
  pendingInstallments: ActiveInstallment[];
  excludedTransactionIds?: string[];
}

export function computePendingSettlementSummary(
  all: Transaction[],
  options?: {
    currentMonth?: string;
    includedAccountIds?: Set<string>;
  }
): PendingSettlementSummary {
  const includedIds = options?.includedAccountIds;
  const isIncluded = (tx: Transaction) => !includedIds || includedIds.has(tx.accountId);

  let lendPendingAmount = 0;
  let reimbPendingAmount = 0;
  let borrowPendingAmount = 0;

  const pendingLoans: Transaction[] = [];
  const pendingReimbursements: Transaction[] = [];
  const excludedTransactionIds: string[] = [];

  for (const t of all) {
    if (isPlannedTransaction(t)) continue;

    if (t.isReimbursable && t.reimburseStatus === 'pending') {
      pendingReimbursements.push(t);
      if (isIncluded(t)) {
        reimbPendingAmount += t.amount;
      } else {
        excludedTransactionIds.push(t.id);
      }
    }

    if (t.type === 'loan' && t.loanRole === 'origin' && t.loanStatus !== 'settled') {
      const remaining = Math.max(0, t.amount - (t.repaidAmount || 0));
      if (remaining > 0) {
        pendingLoans.push(t);
        if (isIncluded(t)) {
          if (t.loanDirection === 'lend') {
            lendPendingAmount += remaining;
          } else if (t.loanDirection === 'borrow') {
            borrowPendingAmount += remaining;
          }
        } else {
          excludedTransactionIds.push(t.id);
        }
      }
    }
  }

    const filteredAll = all.filter((t) => !isPlannedTransaction(t));
  const offsetMap = buildOffsetMap(filteredAll);
  const { installments } = computePendingInstallments(
    filteredAll,
    options?.currentMonth || currentYearMonth(),
    offsetMap
  );

  let installmentPendingAmount = 0;
  for (const inst of installments) {
    if (isIncluded(inst.transaction)) {
      installmentPendingAmount += inst.remainingDebt;
    } else {
      excludedTransactionIds.push(inst.transaction.id);
    }
  }

  const netPendingAmount =
    lendPendingAmount + reimbPendingAmount - (borrowPendingAmount + installmentPendingAmount);

  return {
    lendPendingAmount,
    reimbPendingAmount,
    borrowPendingAmount,
    installmentPendingAmount,
    netPendingAmount,
    pendingLoans,
    pendingReimbursements,
    pendingInstallments: installments,
    excludedTransactionIds,
  };
}

export class TransactionService {
  private txRepo: TransactionRepository;
  private acctRepo: AccountRepository;
  private catRepo: CategoryRepository;
  private runMiddleware?: MiddlewareRunner;
  private onAttachmentPossiblyOrphaned?: (attachmentId: string) => Promise<void>;

  constructor(
    txRepo: TransactionRepository,
    acctRepo: AccountRepository,
    catRepo: CategoryRepository,
    runMiddleware?: MiddlewareRunner,
    onAttachmentPossiblyOrphaned?: (attachmentId: string) => Promise<void>
  ) {
    this.txRepo = txRepo;
    this.acctRepo = acctRepo;
    this.catRepo = catRepo;
    this.runMiddleware = runMiddleware;
    this.onAttachmentPossiblyOrphaned = onAttachmentPossiblyOrphaned;
  }

  private executeMiddleware<P, R>(
    hookName: string,
    payload: P,
    handler: (payload: P) => Promise<R>
  ): Promise<R> {
    if (this.runMiddleware) {
      return this.runMiddleware(hookName, payload, handler);
    }
    return handler(payload);
  }

  async listTransactions(): Promise<Transaction[]> {
    return this.txRepo.findAll({ orderBy: 'date', orderDirection: 'desc' });
  }

  async recordTransaction(input: CreateTransactionInput): Promise<Transaction> {
    return this.executeMiddleware(
      'transaction:record',
      { input },
      async ({ input: finalInput }) => this.internalRecordTransaction(finalInput)
    );
  }

  private scopedRepos(tx?: TransactionAdapter): {
    txRepo: TransactionRepository;
    acctRepo: AccountRepository;
    catRepo: CategoryRepository;
  } {
    if (!tx) {
      return {
        txRepo: this.txRepo,
        acctRepo: this.acctRepo,
        catRepo: this.catRepo,
      };
    }
    return {
      txRepo: this.txRepo.withTransaction(tx),
      acctRepo: this.acctRepo.withTransaction(tx),
      catRepo: this.catRepo.withTransaction(tx),
    };
  }

  private async validateTransactionReferences(
    input: CreateTransactionInput,
    tx?: TransactionAdapter
  ): Promise<void> {
    this.validateTransactionInput(input);
    const { acctRepo, catRepo } = this.scopedRepos(tx);

    const fromAccount = await acctRepo.findById(input.accountId);
    if (!fromAccount) {
      throw new Error(`账户不存在: ${input.accountId}`);
    }

    if (input.categoryId && !['cat_transfer', 'cat_reconcile'].includes(input.categoryId)) {
      const cat = await catRepo.findById(input.categoryId);
      if (!cat) {
        throw new Error(`分类不存在: ${input.categoryId}`);
      }
      if ((input.type === 'expense' || input.type === 'income') && cat.type !== input.type) {
        throw new Error('分类类型与交易收支类型不匹配');
      }
    }

    if (input.type === 'transfer') {
      if (!input.toAccountId) {
        throw new Error('转账必须指定目标账户');
      }
      if (input.toAccountId === input.accountId) {
        throw new Error('转入账户与转出账户不能相同');
      }
      const toAccount = await acctRepo.findById(input.toAccountId);
      if (!toAccount) {
        throw new Error(`目标转入账户不存在: ${input.toAccountId}`);
      }
    }
  }

  private resolveLoanMetadata(
    type: TransactionType,
    categoryId: string,
    direction?: 'lend' | 'borrow',
    role?: LoanRole
  ): { loanDirection?: 'lend' | 'borrow'; loanRole?: LoanRole } {
    if (type !== 'loan') {
      return { loanDirection: undefined, loanRole: undefined };
    }
    let loanDirection = direction;
    let loanRole = role;
    if (!loanDirection || !loanRole) {
      if (categoryId === 'cat_lend_out' || categoryId === 'lend_out') {
        loanDirection = 'lend';
        loanRole = 'origin';
      } else if (categoryId === 'cat_borrow_in' || categoryId === 'borrow_in') {
        loanDirection = 'borrow';
        loanRole = 'origin';
      } else if (categoryId === 'cat_loan_repay' || categoryId === 'loan_repay') {
        loanDirection = 'lend';
        loanRole = 'repayment';
      } else if (categoryId === 'cat_debt_clear' || categoryId === 'debt_clear') {
        loanDirection = 'borrow';
        loanRole = 'repayment';
      }
    }
    return { loanDirection, loanRole };
  }

  private async applyAccountAndLoanEffects(
    txData: Pick<
      Transaction,
      | 'type'
      | 'amount'
      | 'accountId'
      | 'toAccountId'
      | 'reconcileDiff'
      | 'loanDirection'
      | 'loanRole'
      | 'relatedLoanId'
      | 'isPlanned'
    >,
    sign: 1 | -1,
    tx?: TransactionAdapter
  ): Promise<void> {
    if (txData.isPlanned) return;
    const { acctRepo, txRepo } = this.scopedRepos(tx);
    if (txData.type === 'expense') {
      await acctRepo.adjustBalance(txData.accountId, -sign * txData.amount);
    } else if (txData.type === 'income') {
      await acctRepo.adjustBalance(txData.accountId, sign * txData.amount);
    } else if (txData.type === 'transfer') {
      await acctRepo.adjustBalance(txData.accountId, -sign * txData.amount);
      if (txData.toAccountId) {
        await acctRepo.adjustBalance(txData.toAccountId, sign * txData.amount);
      }
    } else if (txData.type === 'reconcile' && txData.reconcileDiff !== undefined) {
      await acctRepo.adjustBalance(txData.accountId, sign * txData.reconcileDiff);
    } else if (txData.type === 'loan') {
      if (txData.loanDirection === 'lend' && txData.loanRole === 'origin') {
        await acctRepo.adjustBalance(txData.accountId, -sign * txData.amount);
      } else if (txData.loanDirection === 'borrow' && txData.loanRole === 'origin') {
        await acctRepo.adjustBalance(txData.accountId, sign * txData.amount);
      } else if (txData.loanDirection === 'lend' && txData.loanRole === 'repayment') {
        await acctRepo.adjustBalance(txData.accountId, sign * txData.amount);
      } else if (txData.loanDirection === 'borrow' && txData.loanRole === 'repayment') {
        await acctRepo.adjustBalance(txData.accountId, -sign * txData.amount);
      }

      if (txData.loanRole === 'repayment' && txData.relatedLoanId) {
        const orig = await txRepo.findById(txData.relatedLoanId);
        if (orig && orig.type === 'loan') {
          const nextRepaid = Math.max(0, (orig.repaidAmount || 0) + sign * txData.amount);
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
    }
  }

  private async executeRecordTransaction(
    input: CreateTransactionInput,
    tx?: TransactionAdapter
  ): Promise<Transaction> {
    await this.validateTransactionReferences(input, tx);
    const { txRepo } = this.scopedRepos(tx);

    const { loanDirection, loanRole } = this.resolveLoanMetadata(
      input.type,
      input.categoryId,
      input.loanDirection,
      input.loanRole
    );
    const loanStatus: LoanStatus | undefined =
      input.type === 'loan' && loanRole === 'origin' ? 'pending' : undefined;
    const repaidAmount: number | undefined =
      input.type === 'loan' && loanRole === 'origin' ? 0 : undefined;
    const isPlanned = resolveIsPlannedForDate(input.date, input.type);

    await this.applyAccountAndLoanEffects(
      {
        type: input.type,
        amount: input.amount,
        accountId: input.accountId,
        toAccountId: input.toAccountId,
        loanDirection,
        loanRole,
        relatedLoanId: input.relatedLoanId,
        isPlanned,
      },
      1,
      tx
    );

    return txRepo.create({
      type: input.type,
      amount: input.amount,
      accountId: input.accountId,
      categoryId: input.categoryId,
      toAccountId: input.toAccountId,
      date: input.date,
      isPlanned,
      note: input.note?.trim(),
      tags: input.tags,
      loanParty: input.loanParty?.trim(),
      loanDirection,
      loanRole,
      relatedLoanId: input.relatedLoanId,
      loanStatus,
      repaidAmount,
      isReimbursable: Boolean(input.isReimbursable),
      reimburseTarget: input.reimburseTarget?.trim(),
      reimburseStatus: input.isReimbursable ? 'pending' : undefined,
      offsetTransactionId: input.type === 'income' ? input.offsetTransactionId : undefined,
      voucher: input.voucher,
      ext: input.ext,
      createdAt: input.createdAt,
    });
  }

  private async internalRecordTransaction(input: CreateTransactionInput): Promise<Transaction> {
    return this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.CATEGORIES, STORES.TRANSACTIONS],
      (tx) => this.executeRecordTransaction(input, tx)
    );
  }

  async reconcileAccount(input: ReconcileInput): Promise<{ transaction?: Transaction; diff: number }> {
    return this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const { acctRepo, txRepo } = this.scopedRepos(tx);
        const account = await acctRepo.findById(input.accountId);
        if (!account) {
          throw new Error(`账户不存在: ${input.accountId}`);
        }

        const diff = input.targetBalance - account.balance;
        if (diff === 0) {
          return { diff: 0 };
        }

        await acctRepo.setBalance(input.accountId, input.targetBalance);

        const created = await txRepo.create({
          type: 'reconcile',
          amount: Math.abs(diff),
          reconcileDiff: diff,
          accountId: input.accountId,
          categoryId: 'cat_reconcile',
          date: input.date,
          note: input.note || (diff > 0 ? '平账调增' : '平账调减'),
        });

        return { transaction: created, diff };
      }
    );
  }

  async settleReimbursement(
    txId: string,
    receiveAccountId: string,
    settleDate?: string
  ): Promise<Transaction> {
    const orig = await this.txRepo.findById(txId);
    if (!orig || !orig.isReimbursable) {
      throw new Error(`报销交易不存在或非待报销交易: ${txId}`);
    }
    if (orig.reimburseStatus === 'settled') {
      throw new Error('该笔报销已结算');
    }

    const allCats = await this.catRepo.findAll();
    const incomeCats = allCats.filter((c) => c.type === 'income');
    const resolvedIncomeCatId =
      incomeCats.find((c) => c.id === 'cat_other_in')?.id ??
      incomeCats.find((c) => !c.isArchived && c.name.trim() === '其他')?.id ??
      incomeCats.find((c) => c.name.trim() === '其他')?.id ??
      incomeCats.find((c) => !c.isArchived)?.id ??
      incomeCats[0]?.id ??
      'cat_other_in';

    const today = settleDate || todayDate();
    const incomeInput: CreateTransactionInput = {
      type: 'income',
      amount: orig.amount,
      accountId: receiveAccountId,
      categoryId: resolvedIncomeCatId,
      date: today,
      note: `报销到账: ${orig.note || orig.reimburseTarget || '垫付款项'}`,
      offsetTransactionId: orig.id,
    };

    return this.executeMiddleware(
      'transaction:record',
      { input: incomeInput },
      async ({ input: finalInput }) =>
        this.txRepo.runInTransaction(
          [STORES.ACCOUNTS, STORES.CATEGORIES, STORES.TRANSACTIONS],
          async (tx) => {
            const { txRepo } = this.scopedRepos(tx);
            const freshOrig = await txRepo.findById(txId);
            if (!freshOrig || !freshOrig.isReimbursable) {
              throw new Error(`报销交易不存在或非待报销交易: ${txId}`);
            }
            if (freshOrig.reimburseStatus === 'settled') {
              throw new Error('该笔报销已结算');
            }
            await txRepo.update(freshOrig.id, {
              reimburseStatus: 'settled',
            });
            return this.executeRecordTransaction(
              { ...finalInput, amount: freshOrig.amount },
              tx
            );
          }
        )
    );
  }

  async settleLoanOrigin(
    originLoanId: string,
    settleAccountId: string,
    settleDate?: string
  ): Promise<Transaction> {
    const orig = await this.txRepo.findById(originLoanId);
    if (!orig || orig.type !== 'loan' || orig.loanRole !== 'origin') {
      throw new Error(`原始借贷记录不存在: ${originLoanId}`);
    }

    const remaining = orig.amount - (orig.repaidAmount || 0);
    if (remaining <= 0) {
      throw new Error('该笔借贷已完全结清');
    }

    const today = settleDate || todayDate();
    const categoryId = orig.loanDirection === 'lend' ? 'cat_loan_repay' : 'cat_debt_clear';
    const repayInput: CreateTransactionInput = {
      type: 'loan',
      amount: remaining,
      accountId: settleAccountId,
      categoryId,
      loanDirection: orig.loanDirection,
      loanRole: 'repayment',
      relatedLoanId: orig.id,
      date: today,
      note: `全额结清: ${orig.note || orig.loanParty || '借贷尾款'}`,
    };

    return this.executeMiddleware(
      'transaction:record',
      { input: repayInput },
      async ({ input: finalInput }) =>
        this.txRepo.runInTransaction(
          [STORES.ACCOUNTS, STORES.CATEGORIES, STORES.TRANSACTIONS],
          async (tx) => {
            const { txRepo } = this.scopedRepos(tx);
            const freshOrig = await txRepo.findById(originLoanId);
            if (!freshOrig || freshOrig.type !== 'loan' || freshOrig.loanRole !== 'origin') {
              throw new Error(`原始借贷记录不存在: ${originLoanId}`);
            }
            const freshRemaining = freshOrig.amount - (freshOrig.repaidAmount || 0);
            if (freshRemaining <= 0) {
              throw new Error('该笔借贷已完全结清');
            }
            return this.executeRecordTransaction(
              { ...finalInput, amount: freshRemaining },
              tx
            );
          }
        )
    );
  }

  async getPendingSettlementSummary(
    preloadedTransactions?: Transaction[],
    options?: {
      currentMonth?: string;
      includedAccountIds?: Set<string>;
    }
  ): Promise<PendingSettlementSummary> {
    const all = preloadedTransactions ?? (await this.txRepo.findAll());
    return computePendingSettlementSummary(all, options);
  }

  async deleteTransaction(id: string, options?: { unlinkOffsets?: boolean }): Promise<void> {
    const existing = await this.txRepo.findById(id);
    return this.executeMiddleware(
      'transaction:delete',
      { id, options, deletedTx: existing ?? undefined },
      async ({ id: targetId, options: targetOptions }) =>
        this.internalDeleteTransaction(targetId, targetOptions)
    );
  }

  private async internalDeleteTransaction(id: string, options?: { unlinkOffsets?: boolean }): Promise<void> {
    const removedAttachmentId = await this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const { txRepo } = this.scopedRepos(tx);
        const existing = await txRepo.findById(id);
        if (!existing) {
          throw new Error(`交易记录不存在: ${id}`);
        }

        if (existing.type === 'expense' && options?.unlinkOffsets !== false) {
          const linkedOffsets = await txRepo.findOffsetsByExpenseId(id);
          for (const offsetTx of linkedOffsets) {
            await txRepo.update(offsetTx.id, {
              offsetTransactionId: undefined,
            });
          }
        }

        if (existing.type === 'income' && existing.offsetTransactionId) {
          const targetExpense = await txRepo.findById(existing.offsetTransactionId);
          if (targetExpense && targetExpense.isReimbursable && targetExpense.reimburseStatus === 'settled') {
            const otherOffsets = (await txRepo.findOffsetsByExpenseId(targetExpense.id)).filter(
              (o) => o.id !== id
            );
            if (otherOffsets.length === 0) {
              await txRepo.update(targetExpense.id, { reimburseStatus: 'pending' });
            }
          }
        }

        if (existing.type === 'loan' && existing.loanRole === 'origin') {
          const allTxs = await txRepo.findAll();
          for (const child of allTxs) {
            if (child.id !== id && child.relatedLoanId === id) {
              await txRepo.update(child.id, { relatedLoanId: undefined });
            }
          }
        }

        await this.applyAccountAndLoanEffects(existing, -1, tx);
        await txRepo.delete(id);
        return existing.voucher?.attachmentId;
      }
    );

    if (removedAttachmentId && this.onAttachmentPossiblyOrphaned) {
      await this.onAttachmentPossiblyOrphaned(removedAttachmentId);
    }
  }

  async updateTransaction(id: string, patch: Partial<CreateTransactionInput>): Promise<Transaction> {
    const previousTx = await this.txRepo.findById(id);
    return this.executeMiddleware(
      'transaction:update',
      { id, patch, previousTx: previousTx ?? undefined },
      async ({ id: targetId, patch: targetPatch }) =>
        this.internalUpdateTransaction(targetId, targetPatch)
    );
  }

  private async internalUpdateTransaction(id: string, patch: Partial<CreateTransactionInput>): Promise<Transaction> {
    const { updated, orphanedAttachmentId } = await this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.CATEGORIES, STORES.TRANSACTIONS],
      async (tx) => {
        const { txRepo } = this.scopedRepos(tx);
        const oldTx = await txRepo.findById(id);
        if (!oldTx) {
          throw new Error(`交易记录不存在: ${id}`);
        }

        const nextType = patch.type || oldTx.type;
        const nextAmount = patch.amount !== undefined ? patch.amount : oldTx.amount;
        const nextAccountId = patch.accountId || oldTx.accountId;
        const nextCategoryId = patch.categoryId || oldTx.categoryId;
        const nextDate = patch.date || oldTx.date;
        const nextToAccountId = 'toAccountId' in patch ? patch.toAccountId : oldTx.toAccountId;
        const nextNote = 'note' in patch ? patch.note?.trim() : oldTx.note;
        const nextTags = 'tags' in patch ? patch.tags : oldTx.tags;
        const nextLoanParty = 'loanParty' in patch ? patch.loanParty?.trim() : oldTx.loanParty;
        const nextIsReimbursable = 'isReimbursable' in patch ? Boolean(patch.isReimbursable) : Boolean(oldTx.isReimbursable);
        const nextReimburseTarget = 'reimburseTarget' in patch ? patch.reimburseTarget?.trim() : oldTx.reimburseTarget;
        let nextOffsetTxId: string | undefined;
        if (nextType === 'income') {
          nextOffsetTxId = 'offsetTransactionId' in patch ? patch.offsetTransactionId : oldTx.offsetTransactionId;
        }
        const nextVoucher = 'voucher' in patch ? patch.voucher : oldTx.voucher;
        const nextExt = 'ext' in patch ? patch.ext : oldTx.ext;
        const nextRelatedLoanId = 'relatedLoanId' in patch ? patch.relatedLoanId : oldTx.relatedLoanId;

        const rawDirection = 'loanDirection' in patch ? patch.loanDirection : oldTx.loanDirection;
        const rawRole = 'loanRole' in patch ? patch.loanRole : oldTx.loanRole;
        const { loanDirection, loanRole } = this.resolveLoanMetadata(nextType, nextCategoryId, rawDirection, rawRole);

        let nextReconcileDiff: number | undefined;
        if (nextType === 'reconcile') {
          if (oldTx.reconcileDiff !== undefined) {
            nextReconcileDiff = oldTx.reconcileDiff < 0 ? -nextAmount : nextAmount;
          }
        }

        const candidateInput: CreateTransactionInput = {
          type: nextType,
          amount: nextAmount,
          accountId: nextAccountId,
          categoryId: nextCategoryId,
          toAccountId: nextToAccountId,
          date: nextDate,
          note: nextNote,
          tags: nextTags,
          loanParty: nextLoanParty,
          loanDirection,
          loanRole,
          relatedLoanId: nextRelatedLoanId,
          isReimbursable: nextIsReimbursable,
          reimburseTarget: nextReimburseTarget,
          offsetTransactionId: nextOffsetTxId,
          voucher: nextVoucher,
          ext: nextExt,
          createdAt: patch.createdAt || oldTx.createdAt,
        };

        await this.validateTransactionReferences(candidateInput, tx);

        await this.applyAccountAndLoanEffects(oldTx, -1, tx);

        if (oldTx.type === 'expense' && nextType !== 'expense') {
          const linkedOffsets = await txRepo.findOffsetsByExpenseId(id);
          for (const offsetTx of linkedOffsets) {
            await txRepo.update(offsetTx.id, {
              offsetTransactionId: undefined,
            });
          }
        }

        if (
          oldTx.type === 'income' &&
          oldTx.offsetTransactionId &&
          (nextType !== 'income' || nextOffsetTxId !== oldTx.offsetTransactionId)
        ) {
          const targetExpense = await txRepo.findById(oldTx.offsetTransactionId);
          if (targetExpense && targetExpense.isReimbursable && targetExpense.reimburseStatus === 'settled') {
            const otherOffsets = (await txRepo.findOffsetsByExpenseId(targetExpense.id)).filter(
              (o) => o.id !== id
            );
            if (otherOffsets.length === 0) {
              await txRepo.update(targetExpense.id, { reimburseStatus: 'pending' });
            }
          }
        }

        if (
          oldTx.type === 'loan' &&
          oldTx.loanRole === 'origin' &&
          (nextType !== 'loan' || loanRole !== 'origin')
        ) {
          const allTxs = await txRepo.findAll();
          for (const child of allTxs) {
            if (child.id !== id && child.relatedLoanId === id) {
              await txRepo.update(child.id, { relatedLoanId: undefined });
            }
          }
        }

        const nextIsPlanned = resolveIsPlannedForDate(nextDate, nextType);

        await this.applyAccountAndLoanEffects(
          {
            type: nextType,
            amount: nextAmount,
            accountId: nextAccountId,
            toAccountId: nextToAccountId,
            reconcileDiff: nextReconcileDiff,
            loanDirection,
            loanRole,
            relatedLoanId: nextRelatedLoanId,
            isPlanned: nextIsPlanned,
          },
          1,
          tx
        );

        let loanStatus: LoanStatus | undefined;
        let repaidAmount: number | undefined;
        if (nextType === 'loan' && loanRole === 'origin') {
          repaidAmount = oldTx.repaidAmount || 0;
          if (repaidAmount >= nextAmount) {
            loanStatus = 'settled';
          } else if (repaidAmount > 0) {
            loanStatus = 'partially_repaid';
          } else {
            loanStatus = 'pending';
          }
        }

        const reimburseStatus = nextIsReimbursable ? oldTx.reimburseStatus || 'pending' : undefined;

        const saved = await txRepo.update(id, {
          type: nextType,
          amount: nextAmount,
          accountId: nextAccountId,
          categoryId: nextCategoryId,
          toAccountId: nextType === 'transfer' ? nextToAccountId : undefined,
          reconcileDiff: nextReconcileDiff,
          date: nextDate,
          isPlanned: nextIsPlanned,
          note: nextNote,
          tags: nextTags,
          loanParty: nextLoanParty,
          loanDirection,
          loanRole,
          relatedLoanId: nextType === 'loan' ? nextRelatedLoanId : undefined,
          loanStatus,
          repaidAmount,
          isReimbursable: nextIsReimbursable,
          reimburseTarget: nextReimburseTarget,
          reimburseStatus,
          offsetTransactionId: nextOffsetTxId,
          voucher: nextVoucher,
          ext: nextExt,
          createdAt: patch.createdAt || oldTx.createdAt,
        });

        const oldAttId = oldTx.voucher?.attachmentId;
        const newAttId = nextVoucher?.attachmentId;
        return {
          updated: saved,
          orphanedAttachmentId: oldAttId && oldAttId !== newAttId ? oldAttId : undefined,
        };
      }
    );

    if (orphanedAttachmentId && this.onAttachmentPossiblyOrphaned) {
      await this.onAttachmentPossiblyOrphaned(orphanedAttachmentId);
    }

    return updated;
  }

  async importTransactions(
    records: {
      id?: string;
      type: TransactionType;
      amount: number;
      date: string;
      createdAt?: string;
      categoryId: string;
      accountId: string;
      note?: string;
      isReimbursable?: boolean;
      ext?: Record<string, unknown>;
    }[],
    syncAccountBalance: boolean = true
  ): Promise<{ importedCount: number }> {
    return this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.CATEGORIES, STORES.TRANSACTIONS],
      async (tx) => {
        const { acctRepo, catRepo, txRepo } = this.scopedRepos(tx);
        const [allAccounts, allCategories] = await Promise.all([
          acctRepo.findAll(),
          catRepo.findAll(),
        ]);
        const acctIds = new Set(allAccounts.map((a) => a.id));
        const catById = new Map(allCategories.map((c) => [c.id, c]));

        for (const r of records) {
          this.validateTransactionInput({
            type: r.type,
            amount: r.amount,
            accountId: r.accountId,
            categoryId: r.categoryId,
            date: r.date,
          });
          if (!acctIds.has(r.accountId)) {
            throw new Error(`账户不存在: ${r.accountId}`);
          }
          if (r.categoryId && !['cat_transfer', 'cat_reconcile'].includes(r.categoryId)) {
            const cat = catById.get(r.categoryId);
            if (!cat) {
              throw new Error(`分类不存在: ${r.categoryId}`);
            }
            if ((r.type === 'expense' || r.type === 'income') && cat.type !== r.type) {
              throw new Error('分类类型与交易收支类型不匹配');
            }
          }
        }

        let count = 0;
        for (const r of records) {
          const existing = r.id ? await txRepo.findById(r.id) : null;

          const nextIsPlanned = resolveIsPlannedForDate(r.date, r.type);

          if (existing) {
            if (syncAccountBalance) {
              await this.applyAccountAndLoanEffects(existing, -1, tx);
              await this.applyAccountAndLoanEffects(
                {
                  type: r.type,
                  amount: r.amount,
                  accountId: r.accountId,
                  toAccountId: existing.toAccountId,
                  reconcileDiff: existing.reconcileDiff,
                  loanDirection: existing.loanDirection,
                  loanRole: existing.loanRole,
                  relatedLoanId: existing.relatedLoanId,
                  isPlanned: nextIsPlanned,
                },
                1,
                tx
              );
            }

            await txRepo.update(existing.id, {
              type: r.type,
              amount: r.amount,
              accountId: r.accountId,
              categoryId: r.categoryId,
              date: r.date,
              isPlanned: nextIsPlanned,
              createdAt: r.createdAt ?? existing.createdAt,
              note: r.note,
              isReimbursable: Boolean(r.isReimbursable),
              reimburseStatus: r.isReimbursable ? existing.reimburseStatus || 'pending' : undefined,
              ext: r.ext ? { ...(existing.ext || {}), ...r.ext } : existing.ext,
            });
            count++;
            continue;
          }

          if (syncAccountBalance) {
            await this.applyAccountAndLoanEffects(
              {
                type: r.type,
                amount: r.amount,
                accountId: r.accountId,
                isPlanned: nextIsPlanned,
              },
              1,
              tx
            );
          }

          await txRepo.create({
            id: r.id,
            type: r.type,
            amount: r.amount,
            accountId: r.accountId,
            categoryId: r.categoryId,
            date: r.date,
            isPlanned: nextIsPlanned,
            createdAt: r.createdAt,
            note: r.note,
            isReimbursable: Boolean(r.isReimbursable),
            reimburseStatus: r.isReimbursable ? 'pending' : undefined,
            ext: r.ext,
          });
          count++;
        }
        return { importedCount: count };
      }
    );
  }

  async postDuePlannedTransactions(asOfDate: string = todayDate()): Promise<number> {
    return this.txRepo.runInTransaction(
      [STORES.ACCOUNTS, STORES.TRANSACTIONS],
      async (tx) => {
        const { txRepo } = this.scopedRepos(tx);
        const all = await txRepo.findAll();
        const due = all.filter((item) => item.isPlanned && item.date <= asOfDate);
        for (const item of due) {
          await this.applyAccountAndLoanEffects({ ...item, isPlanned: undefined }, 1, tx);
          await txRepo.update(item.id, { isPlanned: undefined });
        }
        return due.length;
      }
    );
  }

  private validateTransactionInput(input: CreateTransactionInput): void {
    if (!input.amount || typeof input.amount !== 'number' || input.amount <= 0 || !Number.isInteger(input.amount)) {
      throw new Error('交易金额必须为大于 0 的整型分');
    }

    if (!input.accountId) {
      throw new Error('交易必须指定关联资金账户');
    }

    if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw new Error('交易日期格式必须为 YYYY-MM-DD');
    }
  }
}
