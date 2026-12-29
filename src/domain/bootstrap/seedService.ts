import { isSandboxModeActive, STORES } from '../../core/db/schema';
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  getSandboxSeedData,
} from '../../core/db/defaultData';
import { AccountRepository } from '../../core/repositories/AccountRepository';
import { CategoryRepository } from '../../core/repositories/CategoryRepository';
import { TransactionRepository } from '../../core/repositories/TransactionRepository';
import type { AdapterResolver, StoredEntity } from '../../types/adapter';
import type { Category } from '../../types/category';

const DEFAULT_SEED_TIMESTAMP = '1970-01-01T00:00:00.000Z';

export interface SeedServiceRepos {
  catRepo: CategoryRepository;
  acctRepo: AccountRepository;
  txRepo: TransactionRepository;
}

export class SeedService {
  private catRepo: CategoryRepository;
  private acctRepo: AccountRepository;
  private txRepo: TransactionRepository;

  constructor(deps: AdapterResolver | SeedServiceRepos) {
    if (typeof deps === 'object' && deps !== null && 'catRepo' in deps) {
      this.catRepo = deps.catRepo;
      this.acctRepo = deps.acctRepo;
      this.txRepo = deps.txRepo;
    } else {
      this.catRepo = new CategoryRepository(deps);
      this.acctRepo = new AccountRepository(deps);
      this.txRepo = new TransactionRepository(deps);
    }
  }

  async ensureSeeded(): Promise<void> {
    const sandbox = isSandboxModeActive();
    const [existingCats, existingAccts, existingTxs] = await Promise.all([
      this.catRepo.findAllRaw(),
      this.acctRepo.findAllRaw(),
      sandbox ? this.txRepo.findAllRaw() : Promise.resolve([]),
    ]);

    const missingCategories = this.computeMissingCategories(existingCats);
    const needDefaultAccounts = existingAccts.length === 0;
    const needSandboxSeed = sandbox && existingTxs.length === 0;

    if (missingCategories.length === 0 && !needDefaultAccounts && !needSandboxSeed) {
      return;
    }

    const now = new Date().toISOString();
    const storesToWrite: string[] = [];
    if (missingCategories.length > 0) storesToWrite.push(STORES.CATEGORIES);
    if (needDefaultAccounts || needSandboxSeed) storesToWrite.push(STORES.ACCOUNTS);
    if (needSandboxSeed) storesToWrite.push(STORES.TRANSACTIONS);

    await this.catRepo.runInTransaction(storesToWrite, async (tx) => {
      const catRepo = this.catRepo.withTransaction(tx);
      const acctRepo = this.acctRepo.withTransaction(tx);
      const txRepo = this.txRepo.withTransaction(tx);

      if (missingCategories.length > 0) {
        await Promise.all(missingCategories.map((cat) => catRepo.create(cat)));
      }

      if (needDefaultAccounts) {
        await Promise.all(
          DEFAULT_ACCOUNTS.map((acct) =>
            acctRepo.create({
              ...acct,
              createdAt: DEFAULT_SEED_TIMESTAMP,
              updatedAt: DEFAULT_SEED_TIMESTAMP,
            })
          )
        );
      }

      if (needSandboxSeed) {
        const existingAcctIds = new Set(existingAccts.map((a) => a.id));
        if (needDefaultAccounts) {
          for (const acct of DEFAULT_ACCOUNTS) {
            existingAcctIds.add(acct.id);
          }
        }
        const { sampleAccounts, sampleTransactions } = getSandboxSeedData(now);

        for (const acct of sampleAccounts) {
          if (existingAcctIds.has(acct.id)) {
            const activeAcct = await acctRepo.findById(acct.id);
            if (activeAcct) {
              await acctRepo.update(acct.id, acct);
            }
          } else {
            await acctRepo.create(acct);
          }
        }

        await Promise.all(sampleTransactions.map((sampleTx) => txRepo.create(sampleTx)));
      }
    });
  }

  private computeMissingCategories(
    existingCategories: Array<Category & Partial<StoredEntity>>
  ): Array<Category & { createdAt: string; updatedAt: string }> {
    if (existingCategories.length === 0) {
      return DEFAULT_CATEGORIES.map((cat) => ({
        ...cat,
        createdAt: DEFAULT_SEED_TIMESTAMP,
        updatedAt: DEFAULT_SEED_TIMESTAMP,
      }));
    }

    const existingIds = new Set(existingCategories.map((item) => item.id));
    const missing: Array<Category & { createdAt: string; updatedAt: string }> = [];
    for (const cat of DEFAULT_CATEGORIES) {
      if (!existingIds.has(cat.id)) {
        missing.push({
          ...cat,
          isArchived: cat.isArchived ?? true,
          createdAt: DEFAULT_SEED_TIMESTAMP,
          updatedAt: DEFAULT_SEED_TIMESTAMP,
        });
      }
    }
    return missing;
  }
}
