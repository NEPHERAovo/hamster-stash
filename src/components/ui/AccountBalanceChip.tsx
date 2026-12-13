import React from 'react';
import { CreditCardIcon as CreditCard, WalletIcon as Wallet } from '@phosphor-icons/react';
import { isCreditAccount, type Account } from '../../types/account';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { PaperChip } from './PaperChip';
import { cn } from '../../utils/cn';

export interface AccountBalanceChipProps {
  account: Account;
  selected: boolean;
  showExcludedTag?: boolean;
  onClick: () => void;
}

export const AccountBalanceChip: React.FC<AccountBalanceChipProps> = ({
  account,
  selected,
  showExcludedTag = false,
  onClick,
}) => {
  const isCredit = isCreditAccount(account);
  const formattedBal =
    account.balance < 0
      ? `-¥${centsToYuan(Math.abs(account.balance))}`
      : `¥${centsToYuan(account.balance)}`;

  let balanceToneClass = 'text-(--ink-tertiary)';
  if (account.balance > 0) {
    balanceToneClass = 'text-(--color-income)';
  } else if (account.balance < 0) {
    balanceToneClass = 'text-(--color-expense)';
  }

  const iconClass = cn('size-3 shrink-0', selected ? 'text-(--color-accent)' : 'opacity-75');

  return (
    <PaperChip
      variant="tinted"
      selected={selected}
      leftIcon={isCredit ? <CreditCard className={iconClass} /> : <Wallet className={iconClass} />}
      onClick={onClick}
      className="max-w-full"
    >
      <span className="max-w-24 truncate">{account.name}</span>
      <span className={cn('ml-1 font-mono text-[10px] font-medium tabular-nums', balanceToneClass)}>
        {formattedBal}
      </span>
      {showExcludedTag && account.includeInNetWorth === false && (
        <span className="ml-1 text-[9px] opacity-65">不计</span>
      )}
    </PaperChip>
  );
};
