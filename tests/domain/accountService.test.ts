import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { AccountRepository } from '../../src/core/repositories/AccountRepository';
import { TransactionRepository } from '../../src/core/repositories/TransactionRepository';
import { AccountService } from '../../src/domain/account/accountService';

describe('AccountService', () => {
  let adapter: MemoryAdapter;
  let acctRepo: AccountRepository;
  let txRepo: TransactionRepository;
  let acctService: AccountService;

  beforeEach(async () => {
    adapter = new MemoryAdapter();
    await adapter.initialize();
    acctRepo = new AccountRepository(adapter);
    txRepo = new TransactionRepository(adapter);
    acctService = new AccountService(acctRepo, txRepo);
  });

  it('creates an account with initial balance and sort order', async () => {
    const acct1 = await acctService.createAccount({
      name: '招商银行储蓄卡',
      type: 'savings',
      initialBalance: 500000,
    });

    expect(acct1.id).toBeDefined();
    expect(acct1.name).toBe('招商银行储蓄卡');
    expect(acct1.balance).toBe(500000);
    expect(acct1.sortOrder).toBe(1);

    const acct2 = await acctService.createAccount({
      name: '微信零钱',
      type: 'savings',
      initialBalance: 12000,
    });
    expect(acct2.sortOrder).toBe(2);
  });

  it('throws an error when account name is blank', async () => {
    await expect(
      acctService.createAccount({
        name: '   ',
        type: 'savings',
      })
    ).rejects.toThrow('账户名称不能为空');
  });

  it('calculates total net worth across active accounts', async () => {
    await acctService.createAccount({
      name: '储蓄卡',
      type: 'savings',
      initialBalance: 800000,
    });
    await acctService.createAccount({
      name: '信用卡',
      type: 'credit',
      initialBalance: -300000,
    });

    const netWorth = await acctService.calculateNetWorth();
    expect(netWorth).toBe(500000);
  });

  it('excludes accounts with includeInNetWorth set to false from total net worth', async () => {
    await acctService.createAccount({
      name: '工资卡',
      type: 'savings',
      initialBalance: 800000,
      includeInNetWorth: true,
    });
    await acctService.createAccount({
      name: '代管资金',
      type: 'savings',
      initialBalance: 250000,
      includeInNetWorth: false,
    });

    const netWorth = await acctService.calculateNetWorth();
    expect(netWorth).toBe(800000);
  });

  it('updates account metadata including name, type, icon, and includeInNetWorth', async () => {
    const acct = await acctService.createAccount({
      name: '默认卡',
      type: 'savings',
      initialBalance: 100000,
    });

    const updated = await acctService.updateAccount(acct.id, {
      name: '招行信用卡',
      type: 'credit',
      icon: 'credit-card',
      includeInNetWorth: false,
    });

    expect(updated.name).toBe('招行信用卡');
    expect(updated.type).toBe('credit');
    expect(updated.icon).toBe('credit-card');
    expect(updated.includeInNetWorth).toBe(false);
    expect(await acctService.calculateNetWorth()).toBe(0);

    await expect(
      acctService.updateAccount(acct.id, { name: '   ' })
    ).rejects.toThrow('账户名称不能为空');
  });

  it('creates and updates account with optional note', async () => {
    const acct = await acctService.createAccount({
      name: '招商银行',
      note: '工资卡',
      type: 'savings',
      initialBalance: 50000,
    });
    expect(acct.note).toBe('工资卡');

    const updated = await acctService.updateAccount(acct.id, {
      note: '主要生活消费',
    });
    expect(updated.note).toBe('主要生活消费');

    const cleared = await acctService.updateAccount(acct.id, {
      note: '   ',
    });
    expect(cleared.note).toBeUndefined();
  });

  it('prevents deleting the last remaining account', async () => {
    const acct = await acctService.createAccount({
      name: '默认账户',
      type: 'savings',
      initialBalance: 0,
    });

    await expect(acctService.deleteAccount(acct.id)).rejects.toThrow(
      '系统至少需保留一个资金账户'
    );
  });

  it('prevents deleting an account with transactions unless force is specified', async () => {
    const acct1 = await acctService.createAccount({
      name: '零钱',
      type: 'savings',
      initialBalance: 0,
    });
    await acctService.createAccount({
      name: '备用账户',
      type: 'savings',
      initialBalance: 0,
    });

    await txRepo.create({
      type: 'expense',
      amount: 500,
      accountId: acct1.id,
      categoryId: 'cat_food',
      date: '2026-10-09',
    });

    await expect(acctService.deleteAccount(acct1.id, { force: false })).rejects.toThrow(
      '该账户下已有 1 条交易流水'
    );

    await acctService.deleteAccount(acct1.id, { force: true });
    expect(await acctRepo.findById(acct1.id)).toBeNull();
    const remainingTxs = await txRepo.findByAccount(acct1.id);
    expect(remainingTxs.length).toBe(0);
  });

  it('creates and updates credit accounts with billingDay, repaymentDay, autoRepay, and clears them properly', async () => {
    const debit = await acctService.createAccount({
      name: '招商银行储蓄卡',
      type: 'savings',
      initialBalance: 500000,
    });

    await expect(
      acctService.createAccount({
        name: '缺少出账日信用卡',
        type: 'credit',
        repaymentDay: 23,
        repaymentAccountId: debit.id,
        autoRepay: true,
      })
    ).rejects.toThrow('开启自动还款需先设置出账日、还款日和关联还款账户');

    const credit = await acctService.createAccount({
      name: '招商信用卡',
      type: 'credit',
      initialBalance: -150000,
      creditLimit: 2000000,
      billingDay: 5,
      repaymentDay: 23,
      repaymentAccountId: debit.id,
      autoRepay: true,
    });

    expect(credit.type).toBe('credit');
    expect(credit.creditLimit).toBe(2000000);
    expect(credit.billingDay).toBe(5);
    expect(credit.repaymentDay).toBe(23);
    expect(credit.repaymentAccountId).toBe(debit.id);
    expect(credit.autoRepay).toBe(true);
    expect(credit.autoRepayEnabledAt).toBeDefined();

    const updated = await acctService.updateAccount(credit.id, {
      billingDay: 10,
      repaymentDay: 25,
      autoRepay: false,
      creditLimit: 3000000,
    });

    expect(updated.billingDay).toBe(10);
    expect(updated.repaymentDay).toBe(25);
    expect(updated.autoRepay).toBe(false);
    expect(updated.autoRepayEnabledAt).toBeUndefined();
    expect(updated.creditLimit).toBe(3000000);

    const cleared = await acctService.updateAccount(credit.id, {
      billingDay: undefined,
      repaymentDay: undefined,
      repaymentAccountId: undefined,
      creditLimit: undefined,
    });

    expect(cleared.billingDay).toBeUndefined();
    expect(cleared.repaymentDay).toBeUndefined();
    expect(cleared.repaymentAccountId).toBeUndefined();
    expect(cleared.creditLimit).toBeUndefined();
    expect('repaymentDay' in cleared).toBe(false);
  });

  it('automatically records a reconcile opening balance transaction when initialBalance is non-zero', async () => {
    const savingsAcct = await acctService.createAccount({
      name: '理财卡',
      type: 'savings',
      initialBalance: 500000,
    });

    const txs1 = await txRepo.findByAccount(savingsAcct.id);
    expect(txs1.length).toBe(1);
    expect(txs1[0].type).toBe('reconcile');
    expect(txs1[0].amount).toBe(500000);
    expect(txs1[0].reconcileDiff).toBe(500000);
    expect(txs1[0].categoryId).toBe('cat_reconcile');
    expect(txs1[0].note).toBe('初始余额');

    const creditAcct = await acctService.createAccount({
      name: '花呗',
      type: 'credit',
      initialBalance: -200000,
    });

    const txs2 = await txRepo.findByAccount(creditAcct.id);
    expect(txs2.length).toBe(1);
    expect(txs2[0].type).toBe('reconcile');
    expect(txs2[0].amount).toBe(200000);
    expect(txs2[0].reconcileDiff).toBe(-200000);
    expect(txs2[0].categoryId).toBe('cat_reconcile');
    expect(txs2[0].note).toBe('初始欠款');
  });

  it('clears repaymentAccountId and disables autoRepay on credit cards when their repayment account is deleted', async () => {
    const debit = await acctService.createAccount({
      name: '还款储蓄卡',
      type: 'savings',
      initialBalance: 100000,
    });
    const credit = await acctService.createAccount({
      name: '自动还款信用卡',
      type: 'credit',
      initialBalance: -20000,
      billingDay: 5,
      repaymentDay: 20,
      repaymentAccountId: debit.id,
      autoRepay: true,
    });

    await acctService.deleteAccount(debit.id, { force: true });

    const updatedCredit = await acctRepo.findById(credit.id);
    expect(updatedCredit?.repaymentAccountId).toBeUndefined();
    expect(updatedCredit?.autoRepay).toBe(false);
    expect(updatedCredit?.autoRepayEnabledAt).toBeUndefined();
  });

  it('clears repaymentAccountId and autoRepay on other credit cards when a repayment account converts to credit', async () => {
    const debit = await acctService.createAccount({
      name: '原储蓄卡',
      type: 'savings',
      initialBalance: 100000,
    });
    const credit = await acctService.createAccount({
      name: '信用卡A',
      type: 'credit',
      initialBalance: -15000,
      billingDay: 5,
      repaymentDay: 20,
      repaymentAccountId: debit.id,
      autoRepay: true,
    });

    await acctService.updateAccount(debit.id, { type: 'credit' });

    const updatedCredit = await acctRepo.findById(credit.id);
    expect(updatedCredit?.repaymentAccountId).toBeUndefined();
    expect(updatedCredit?.autoRepay).toBe(false);
    expect(updatedCredit?.autoRepayEnabledAt).toBeUndefined();
  });

  it('reverses counterparty transfer balances, loan states, offsets, and notifies middleware on force delete', async () => {
    const deletedEvents: string[] = [];
    const wiredService = new AccountService(acctRepo, txRepo, async (hookName, payload, next) => {
      if (hookName === 'transaction:delete') {
        deletedEvents.push((payload as { id: string }).id);
      }
      return next(payload);
    });

    const acctA = await wiredService.createAccount({
      name: '待删账户',
      type: 'savings',
      initialBalance: 100000,
    });
    const acctB = await wiredService.createAccount({
      name: '保留账户',
      type: 'savings',
      initialBalance: 50000,
    });

    await acctRepo.adjustBalance(acctA.id, -20000);
    await acctRepo.adjustBalance(acctB.id, 20000);
    const transferOut = await txRepo.create({
      type: 'transfer',
      amount: 20000,
      accountId: acctA.id,
      toAccountId: acctB.id,
      categoryId: 'cat_transfer',
      date: '2026-10-10',
    });

    await acctRepo.adjustBalance(acctB.id, -5000);
    await acctRepo.adjustBalance(acctA.id, 5000);
    const transferIn = await txRepo.create({
      type: 'transfer',
      amount: 5000,
      accountId: acctB.id,
      toAccountId: acctA.id,
      categoryId: 'cat_transfer',
      date: '2026-10-11',
    });

    const survivingLoanOrigin = await txRepo.create({
      type: 'loan',
      amount: 30000,
      accountId: acctB.id,
      categoryId: 'cat_lend_out',
      loanDirection: 'lend',
      loanRole: 'origin',
      loanStatus: 'settled',
      repaidAmount: 30000,
      date: '2026-10-01',
    });
    const repaymentOnA = await txRepo.create({
      type: 'loan',
      amount: 30000,
      accountId: acctA.id,
      categoryId: 'cat_loan_repay',
      loanDirection: 'lend',
      loanRole: 'repayment',
      relatedLoanId: survivingLoanOrigin.id,
      date: '2026-10-12',
    });

    const loanOriginOnA = await txRepo.create({
      type: 'loan',
      amount: 10000,
      accountId: acctA.id,
      categoryId: 'cat_lend_out',
      loanDirection: 'lend',
      loanRole: 'origin',
      loanStatus: 'partially_repaid',
      repaidAmount: 4000,
      date: '2026-10-02',
    });
    const survivingRepayment = await txRepo.create({
      type: 'loan',
      amount: 4000,
      accountId: acctB.id,
      categoryId: 'cat_loan_repay',
      loanDirection: 'lend',
      loanRole: 'repayment',
      relatedLoanId: loanOriginOnA.id,
      date: '2026-10-13',
    });

    const survivingReimbExpense = await txRepo.create({
      type: 'expense',
      amount: 8000,
      accountId: acctB.id,
      categoryId: 'cat_food',
      isReimbursable: true,
      reimburseStatus: 'settled',
      date: '2026-10-03',
    });
    const offsetIncomeOnA = await txRepo.create({
      type: 'income',
      amount: 8000,
      accountId: acctA.id,
      categoryId: 'cat_other_in',
      offsetTransactionId: survivingReimbExpense.id,
      date: '2026-10-14',
    });

    const expenseOnA = await txRepo.create({
      type: 'expense',
      amount: 6000,
      accountId: acctA.id,
      categoryId: 'cat_food',
      date: '2026-10-04',
    });
    const survivingOffsetIncome = await txRepo.create({
      type: 'income',
      amount: 6000,
      accountId: acctB.id,
      categoryId: 'cat_other_in',
      offsetTransactionId: expenseOnA.id,
      date: '2026-10-15',
    });

    await wiredService.deleteAccount(acctA.id, { force: true });

    const acctBAfter = await acctRepo.findById(acctB.id);
    expect(acctBAfter?.balance).toBe(50000);

    const originAfter = await txRepo.findById(survivingLoanOrigin.id);
    expect(originAfter?.repaidAmount).toBe(0);
    expect(originAfter?.loanStatus).toBe('pending');

    const childAfter = await txRepo.findById(survivingRepayment.id);
    expect(childAfter?.relatedLoanId).toBeUndefined();

    const reimbAfter = await txRepo.findById(survivingReimbExpense.id);
    expect(reimbAfter?.reimburseStatus).toBe('pending');

    const offsetAfter = await txRepo.findById(survivingOffsetIncome.id);
    expect(offsetAfter?.offsetTransactionId).toBeUndefined();

    expect(deletedEvents).toContain(transferOut.id);
    expect(deletedEvents).toContain(transferIn.id);
    expect(deletedEvents).toContain(repaymentOnA.id);
    expect(deletedEvents).toContain(loanOriginOnA.id);
    expect(deletedEvents).toContain(offsetIncomeOnA.id);
    expect(deletedEvents).toContain(expenseOnA.id);
  });

  it('migrates transactions to target account, merges internal transfers, and conserves total net worth', async () => {
    const deletedEvents: string[] = [];
    const wiredService = new AccountService(acctRepo, txRepo, async (hookName, payload, next) => {
      if (hookName === 'transaction:delete') {
        deletedEvents.push((payload as { id: string }).id);
      }
      return next(payload);
    });

    const acctA = await wiredService.createAccount({
      name: '待迁账户A',
      type: 'savings',
      initialBalance: 100000,
    });
    const acctB = await wiredService.createAccount({
      name: '目标账户B',
      type: 'savings',
      initialBalance: 50000,
    });
    const acctC = await wiredService.createAccount({
      name: '第三方账户C',
      type: 'savings',
      initialBalance: 30000,
    });

    await acctRepo.adjustBalance(acctA.id, -12000);
    const expenseOnA = await txRepo.create({
      type: 'expense',
      amount: 12000,
      accountId: acctA.id,
      categoryId: 'cat_food',
      date: '2026-10-05',
    });

    await acctRepo.adjustBalance(acctA.id, 4000);
    const offsetIncomeOnA = await txRepo.create({
      type: 'income',
      amount: 4000,
      accountId: acctA.id,
      categoryId: 'cat_other_in',
      offsetTransactionId: expenseOnA.id,
      date: '2026-10-06',
    });

    await acctRepo.adjustBalance(acctA.id, -20000);
    await acctRepo.adjustBalance(acctB.id, 20000);
    const internalTransferOut = await txRepo.create({
      type: 'transfer',
      amount: 20000,
      accountId: acctA.id,
      toAccountId: acctB.id,
      categoryId: 'cat_transfer',
      date: '2026-10-07',
    });

    await acctRepo.adjustBalance(acctB.id, -5000);
    await acctRepo.adjustBalance(acctA.id, 5000);
    const internalTransferIn = await txRepo.create({
      type: 'transfer',
      amount: 5000,
      accountId: acctB.id,
      toAccountId: acctA.id,
      categoryId: 'cat_transfer',
      date: '2026-10-08',
    });

    await acctRepo.adjustBalance(acctA.id, -10000);
    await acctRepo.adjustBalance(acctC.id, 10000);
    const externalTransferOut = await txRepo.create({
      type: 'transfer',
      amount: 10000,
      accountId: acctA.id,
      toAccountId: acctC.id,
      categoryId: 'cat_transfer',
      date: '2026-10-09',
    });

    await acctRepo.adjustBalance(acctC.id, -3000);
    await acctRepo.adjustBalance(acctA.id, 3000);
    const externalTransferIn = await txRepo.create({
      type: 'transfer',
      amount: 3000,
      accountId: acctC.id,
      toAccountId: acctA.id,
      categoryId: 'cat_transfer',
      date: '2026-10-10',
    });

    const plannedOnA = await txRepo.create({
      type: 'expense',
      amount: 9900,
      accountId: acctA.id,
      categoryId: 'cat_food',
      date: '2027-01-15',
      isPlanned: true,
    });

    const netWorthBefore = await wiredService.calculateNetWorth();

    await wiredService.deleteAccount(acctA.id, { migrateToAccountId: acctB.id });

    expect(await acctRepo.findById(acctA.id)).toBeNull();
    expect(await wiredService.calculateNetWorth()).toBe(netWorthBefore);

    const acctBAfter = await acctRepo.findById(acctB.id);
    const acctCAfter = await acctRepo.findById(acctC.id);
    expect(acctCAfter?.balance).toBe(37000);
    // Net worth before = (100000 - 12000 + 4000 - 20000 + 5000 - 10000 + 3000) + (50000 + 20000 - 5000) + 37000 = 70000 + 65000 + 37000 = 172000
    // After migrating A into B: B should hold 70000 + 65000 = 135000.
    expect(acctBAfter?.balance).toBe(135000);

    expect(await txRepo.findById(internalTransferOut.id)).toBeNull();
    expect(await txRepo.findById(internalTransferIn.id)).toBeNull();
    expect(deletedEvents).toEqual(
      expect.arrayContaining([internalTransferOut.id, internalTransferIn.id])
    );

    const migratedExpense = await txRepo.findById(expenseOnA.id);
    expect(migratedExpense?.accountId).toBe(acctB.id);

    const migratedOffset = await txRepo.findById(offsetIncomeOnA.id);
    expect(migratedOffset?.accountId).toBe(acctB.id);
    expect(migratedOffset?.offsetTransactionId).toBe(expenseOnA.id);

    const migratedExtOut = await txRepo.findById(externalTransferOut.id);
    expect(migratedExtOut?.accountId).toBe(acctB.id);
    expect(migratedExtOut?.toAccountId).toBe(acctC.id);

    const migratedExtIn = await txRepo.findById(externalTransferIn.id);
    expect(migratedExtIn?.accountId).toBe(acctC.id);
    expect(migratedExtIn?.toAccountId).toBe(acctB.id);

    const migratedPlanned = await txRepo.findById(plannedOnA.id);
    expect(migratedPlanned?.accountId).toBe(acctB.id);
    expect(migratedPlanned?.isPlanned).toBe(true);
  });

  it('rejects migrating transactions to self or non-existent target account', async () => {
    const acct1 = await acctService.createAccount({ name: '账户1', type: 'savings' });
    await acctService.createAccount({ name: '账户2', type: 'savings' });

    await expect(
      acctService.deleteAccount(acct1.id, { migrateToAccountId: acct1.id })
    ).rejects.toThrow('不能将账单转移至当前待删除账户');

    await expect(
      acctService.deleteAccount(acct1.id, { migrateToAccountId: 'acct_missing' })
    ).rejects.toThrow('目标转移账户不存在');
  });

  it('notifies orphan attachment cleanup only when force-deleting without migration', async () => {
    const cleanedAttachments: string[] = [];
    const wiredService = new AccountService(
      acctRepo,
      txRepo,
      undefined,
      async (attachmentId) => {
        cleanedAttachments.push(attachmentId);
      }
    );

    const acct1 = await wiredService.createAccount({ name: '附件账户', type: 'savings' });
    const acct2 = await wiredService.createAccount({ name: '保留账户', type: 'savings' });

    await txRepo.create({
      type: 'expense',
      amount: 1000,
      accountId: acct1.id,
      categoryId: 'cat_food',
      date: '2026-10-10',
      voucher: { attachmentId: 'att_123', name: 'receipt.jpg', size: '10KB' },
    });

    await wiredService.deleteAccount(acct1.id, { force: true });
    expect(cleanedAttachments).toEqual(['att_123']);
    expect(await acctRepo.findById(acct2.id)).not.toBeNull();
  });
});
