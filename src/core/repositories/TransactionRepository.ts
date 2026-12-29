import type { AdapterResolver, IndexQuery, QueryOptions, StoredEntity } from '../../types/adapter';
import type { Transaction } from '../../types/transaction';
import { STORES } from '../db/schema';
import { BaseRepository } from './BaseRepository';

function sortTransactionsDesc(items: Transaction[]): Transaction[] {
  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const aCreated = a.createdAt ?? '';
    const bCreated = b.createdAt ?? '';
    if (aCreated !== bCreated) return aCreated < bCreated ? 1 : -1;
    return 0;
  });
}

export class TransactionRepository extends BaseRepository<Transaction> {
  constructor(adapterResolver: AdapterResolver) {
    super(adapterResolver, STORES.TRANSACTIONS, {
      useTombstone: true,
      defaultOrderBy: 'date',
      defaultOrderDirection: 'desc',
      idPrefix: 'tx',
    });
  }

  private async queryActiveByIndex(
    indexName: string,
    query: IndexQuery
  ): Promise<Transaction[] | null> {
    if (typeof this.crudAdapter.getAllByIndex !== 'function') {
      return null;
    }
    const items = await this.crudAdapter.getAllByIndex<Transaction & StoredEntity>(
      this.storeName,
      indexName,
      query
    );
    return items.filter((item) => !item.deletedAt);
  }

  override async findAll(options?: QueryOptions): Promise<Transaction[]> {
    return super.findAll({
      orderBy: options?.orderBy || 'date',
      orderDirection: options?.orderDirection || 'desc',
      ...options,
    });
  }

  async findByMonth(yearMonth: string): Promise<Transaction[]> {
    const indexed = await this.queryActiveByIndex('by_date', {
      lower: `${yearMonth}-01`,
      upper: `${yearMonth}-\uffff`,
    });
    if (indexed) return sortTransactionsDesc(indexed);
    const all = await this.findAll();
    return all.filter((tx) => tx.date.startsWith(yearMonth));
  }

  async findByAccount(accountId: string): Promise<Transaction[]> {
    if (typeof this.crudAdapter.getAllByIndex === 'function') {
      const [fromList, toList] = await Promise.all([
        this.queryActiveByIndex('by_account', accountId),
        this.queryActiveByIndex('by_toAccount', accountId),
      ]);
      const deduped = new Map<string, Transaction>();
      for (const tx of fromList ?? []) deduped.set(tx.id, tx);
      for (const tx of toList ?? []) deduped.set(tx.id, tx);
      return sortTransactionsDesc(Array.from(deduped.values()));
    }
    const all = await this.findAll();
    return all.filter(
      (tx) => tx.accountId === accountId || tx.toAccountId === accountId
    );
  }

  async findOffsetsByExpenseId(expenseId: string): Promise<Transaction[]> {
    const indexed = await this.queryActiveByIndex('by_offset', expenseId);
    if (indexed) {
      return sortTransactionsDesc(indexed.filter((tx) => tx.type === 'income'));
    }
    const all = await this.findAll();
    return all.filter((tx) => tx.type === 'income' && tx.offsetTransactionId === expenseId);
  }

  async findRepaymentsByLoanId(loanId: string): Promise<Transaction[]> {
    const indexed = await this.queryActiveByIndex('by_relatedLoan', loanId);
    if (indexed) return sortTransactionsDesc(indexed);
    const all = await this.findAll();
    return all.filter((tx) => tx.relatedLoanId === loanId);
  }

  async hasVoucherAttachment(attachmentId: string): Promise<boolean> {
    const indexed = await this.queryActiveByIndex('by_voucherAttachment', attachmentId);
    if (indexed) return indexed.length > 0;
    const all = await this.findAll();
    return all.some((tx) => tx.voucher?.attachmentId === attachmentId);
  }

  async getOffsetTotalByExpenseId(expenseId: string): Promise<number> {
    const offsets = await this.findOffsetsByExpenseId(expenseId);
    return offsets.reduce((sum, tx) => sum + tx.amount, 0);
  }
}
