export type AccountType = 'savings' | 'credit';

export interface Account {
  id: string;
  name: string;
  note?: string;
  type: AccountType;
  balance: number;
  currency: string;
  icon: string;
  color?: string;
  sortOrder: number;
  includeInNetWorth?: boolean;
  isArchived?: boolean;
  creditLimit?: number;
  billingDay?: number;
  repaymentDay?: number;
  repaymentAccountId?: string;
  autoRepay?: boolean;
  autoRepayEnabledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const isCreditAccount = (account: { type: AccountType }): boolean => {
  return account.type === 'credit';
};
