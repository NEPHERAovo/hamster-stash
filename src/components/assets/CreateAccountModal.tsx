import React, { useEffect, useState, useMemo } from 'react';
import { CalendarBlankIcon as CalendarBlank, CaretDownIcon as CaretDown } from '@phosphor-icons/react';
import { PaperModal } from '../ui/PaperModal';
import { AmountInput } from '../ui/AmountInput';
import { SegToggle } from '../ui/SegToggle';
import { PaperSwitch } from '../ui/PaperSwitch';
import { PaperDayPicker } from '../ui/PaperDayPicker';
import { PaperInput } from '../ui/PaperInput';
import { PaperChip } from '../ui/PaperChip';
import { PaperButton } from '../ui/PaperButton';
import { IosHapticSwitchOverlay } from '../ui/IosHapticSwitchOverlay';
import { triggerHaptic } from '../../utils/haptics';
import { PaperIconButton } from '../ui/PaperIconButton';
import type { Account, AccountType } from '../../types/account';
import { isCreditAccount } from '../../types/account';
import type { UpdateAccountInput } from '../../domain/account/accountService';
import { getCategoryIcon, getIconLabel } from '../../utils/categoryIcons';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { cn } from '../../utils/cn';

export interface CreateAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingAccount?: Account | null;
  accounts?: Account[];
  onSubmit: (input: {
    name: string;
    note?: string;
    type: AccountType;
    initialBalance: number;
    icon: string;
    includeInNetWorth: boolean;
    creditLimit?: number;
    billingDay?: number;
    repaymentDay?: number;
    repaymentAccountId?: string;
    autoRepay?: boolean;
  }) => Promise<void>;
  onUpdate?: (id: string, patch: UpdateAccountInput) => Promise<void>;
}

const ACCOUNT_ICONS = [
  'landmark',
  'wallet',
  'credit-card',
  'banknote',
  'trending-up',
  'coins',
  'smartphone',
  'briefcase',
];

export const CreateAccountModal: React.FC<CreateAccountModalProps> = ({
  isOpen,
  onClose,
  editingAccount,
  accounts = [],
  onSubmit,
  onUpdate,
}) => {
  const isEditing = Boolean(editingAccount);
  const [type, setType] = useState<AccountType>('savings');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [icon, setIcon] = useState('landmark');
  const [balanceStr, setBalanceStr] = useState('');
  const [creditLimitStr, setCreditLimitStr] = useState('');
  const [billingDay, setBillingDay] = useState<number | undefined>(undefined);
  const [repaymentDay, setRepaymentDay] = useState<number | undefined>(undefined);
  const [repaymentAccountId, setRepaymentAccountId] = useState<string | undefined>(undefined);
  const [autoRepay, setAutoRepay] = useState(false);
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeDayPicker, setActiveDayPicker] = useState<'billing' | 'repayment' | null>(null);
  const [isBillingExpanded, setIsBillingExpanded] = useState(false);

  const isCredit = type === 'credit';
  const canEnableAutoRepay = Boolean(billingDay && repaymentDay && repaymentAccountId);
  const hasBillingConfig = Boolean(billingDay || repaymentDay || repaymentAccountId || autoRepay);

  const availableSavingsAccounts = useMemo(() => {
    return accounts.filter((a) => !isCreditAccount(a) && a.id !== editingAccount?.id);
  }, [accounts, editingAccount?.id]);

  const resetForm = () => {
    setActiveDayPicker(null);
    setType('savings');
    setName('');
    setNote('');
    setIcon('landmark');
    setBalanceStr('');
    setCreditLimitStr('');
    setBillingDay(undefined);
    setRepaymentDay(undefined);
    setRepaymentAccountId(undefined);
    setAutoRepay(false);
    setIncludeInNetWorth(true);
    setIsBillingExpanded(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveDayPicker(null);
    if (editingAccount) {
      const isCreditAcct = isCreditAccount(editingAccount);
      setType(isCreditAcct ? 'credit' : 'savings');
      setName(editingAccount.name);
      setNote(editingAccount.note || '');
      setIcon(editingAccount.icon || (isCreditAcct ? 'credit-card' : 'wallet'));
      setIncludeInNetWorth(editingAccount.includeInNetWorth !== false);
      setCreditLimitStr(
        editingAccount.creditLimit ? centsToYuan(editingAccount.creditLimit) : ''
      );
      setBillingDay(editingAccount.billingDay);
      setRepaymentDay(editingAccount.repaymentDay);
      setRepaymentAccountId(editingAccount.repaymentAccountId);
      setAutoRepay(Boolean(editingAccount.autoRepay));
      setIsBillingExpanded(
        Boolean(
          editingAccount.billingDay ||
            editingAccount.repaymentDay ||
            editingAccount.repaymentAccountId ||
            editingAccount.autoRepay
        )
      );
      setBalanceStr('');
    } else {
      resetForm();
    }
  }, [isOpen, editingAccount]);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleTypeChange = (nextType: AccountType) => {
    if (nextType === type) return;
    const applySwitch = () => {
      setType(nextType);
      if (nextType === 'credit' && icon === 'landmark') {
        setIcon('credit-card');
      } else if (nextType === 'savings' && icon === 'credit-card') {
        setIcon('landmark');
      }
    };
    if (isEditing && type === 'credit' && nextType === 'savings' && (creditLimitStr.trim() || hasBillingConfig)) {
      void confirmAction({
        title: '切换为储蓄账户',
        message: '切换为储蓄账户将清除信用额度、账单日与自动还款配置，是否继续？',
        confirmText: '确认切换',
        isDestructive: true,
      }).then((confirmed) => {
        if (confirmed) applySwitch();
      });
      return;
    }
    applySwitch();
  };

  const billingSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (billingDay) parts.push(`${billingDay}日出账`);
    if (repaymentDay) parts.push(`${repaymentDay}日还`);
    if (autoRepay) parts.push('自动');
    if (parts.length > 0) return parts.join(' · ');
    if (repaymentAccountId) return '已关联还款账户';
    return '可选';
  }, [billingDay, repaymentDay, repaymentAccountId, autoRepay]);

  const missingAutoRepayItems = useMemo(() => {
    const missing: string[] = [];
    if (!billingDay) missing.push('出账日');
    if (!repaymentDay) missing.push('还款日');
    if (!repaymentAccountId) missing.push('还款账户');
    return missing;
  }, [billingDay, repaymentDay, repaymentAccountId]);

  const handleConfirm = async (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('请输入账户名称');
      return;
    }

    const trimmedLimit = creditLimitStr.trim();
    const parsedCreditLimit =
      trimmedLimit === '' ? undefined : Math.round(Number(trimmedLimit) * 100);
    if (trimmedLimit !== '' && !Number.isFinite(parsedCreditLimit)) {
      toast.error('请输入有效的信用额度');
      return;
    }

    if (isCredit && autoRepay && (!billingDay || !repaymentDay || !repaymentAccountId)) {
      toast.error('开启自动还款需先设置出账日、还款日和关联还款账户');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingAccount && onUpdate) {
        await onUpdate(editingAccount.id, {
          name: trimmed,
          note: note.trim(),
          type,
          icon,
          includeInNetWorth,
          creditLimit: isCredit ? parsedCreditLimit : undefined,
          billingDay: isCredit ? billingDay : undefined,
          repaymentDay: isCredit ? repaymentDay : undefined,
          repaymentAccountId: isCredit ? repaymentAccountId : undefined,
          autoRepay: isCredit ? autoRepay : false,
        });
        triggerHaptic('confirm');
        resetForm();
        onClose();
        return;
      }

      const parsedBalance = balanceStr.trim() === '' ? 0 : Number(balanceStr.trim());
      if (!Number.isFinite(parsedBalance)) {
        toast.error('请输入有效的金额');
        return;
      }

      const initialCents =
        isCredit
          ? -Math.round(Math.abs(parsedBalance) * 100)
          : Math.round(parsedBalance * 100);

      await onSubmit({
        name: trimmed,
        note: note.trim() || undefined,
        type,
        initialBalance: initialCents,
        icon,
        includeInNetWorth,
        creditLimit: isCredit ? parsedCreditLimit : undefined,
        billingDay: isCredit ? billingDay : undefined,
        repaymentDay: isCredit ? repaymentDay : undefined,
        repaymentAccountId: isCredit ? repaymentAccountId : undefined,
        autoRepay: isCredit ? autoRepay : false,
      });
      triggerHaptic('confirm');
      resetForm();
      onClose();
    } catch (err) {
      const fallbackMsg = isEditing ? '更新账户失败' : '创建账户失败';
      toast.error(err instanceof Error ? err.message : fallbackMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  let submitLabel = '确认创建';
  if (isSubmitting) {
    submitLabel = '保存中...';
  } else if (isEditing) {
    submitLabel = '保存修改';
  }

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={handleClose}
      title={isEditing ? '编辑账户' : '新建账户'}
    >
      <form onSubmit={handleConfirm} className="space-y-4 p-4 select-none">
        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">账户类型</label>
          <SegToggle
            options={[
              { value: 'savings', label: '储蓄账户' },
              { value: 'credit', label: '信用账户' },
            ]}
            value={type}
            onChange={handleTypeChange}
            size="sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">账户名称</label>
          <PaperInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              isCredit
                ? '输入信用账户名称'
                : '输入储蓄账户名称'
            }
            maxLength={24}
          />
        </div>

        {!isEditing && (
          <div className="space-y-1.5">
            <label className="font-mono text-xs text-(--ink-tertiary)">
              {isCredit ? '当前欠款' : '初始余额'}
            </label>
            <AmountInput
              value={balanceStr}
              onChange={setBalanceStr}
              placeholder="0.00"
              size="sm"
              variant="sunken"
              currencySymbol={isCredit ? '-¥' : '¥'}
              symbolClassName={isCredit ? 'text-(--color-expense)' : undefined}
              aria-label={isCredit ? '初始欠款' : '初始余额'}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">账户备注</label>
          <PaperInput
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="添加备注"
            maxLength={30}
          />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">账户图标</label>
          <div className="flex items-center justify-between">
            {ACCOUNT_ICONS.map((iconName) => {
              const IconComp = getCategoryIcon(iconName);
              const iconLabel = getIconLabel(iconName);
              const isSelected = icon === iconName;
              return (
                <PaperIconButton
                  key={iconName}
                  icon={IconComp}
                  size="md"
                  variant={isSelected ? 'primary' : 'sunken'}
                  title={iconLabel}
                  aria-label={iconLabel}
                  onClick={() => setIcon(iconName)}
                />
              );
            })}
          </div>
        </div>

        {isCredit && (
          <div className="picker-fade-enter space-y-3">
            <div className="space-y-1">
              <label className="font-mono text-xs text-(--ink-tertiary)">信用额度</label>
              <AmountInput
                value={creditLimitStr}
                onChange={setCreditLimitStr}
                placeholder="0.00"
                size="sm"
                variant="sunken"
                aria-label="信用额度"
              />
            </div>

            <div className="rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sunken)/40">
              <PaperButton
                type="button"
                variant="ghost"
                size="sm"
                fullWidth
                onClick={() => setIsBillingExpanded((prev) => !prev)}
                aria-expanded={isBillingExpanded}
                className="h-auto justify-between rounded-(--radius-md) border-0 px-3 py-2.5 text-left font-normal hover:bg-(--paper-hover)/50"
              >
                <span className="text-xs font-medium text-(--ink-primary)">账单日与自动还款</span>
                <span className="flex items-center gap-1.5 font-mono text-[11px] text-(--ink-tertiary)">
                  <span>{billingSummaryText}</span>
                  <CaretDown
                    className={cn(
                      'size-3.5 transition-transform duration-200',
                      isBillingExpanded && 'rotate-180'
                    )}
                  />
                </span>
              </PaperButton>

              {isBillingExpanded && (
                <div className="picker-fade-enter space-y-3 border-t border-dashed border-(--rule-hairline) p-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="font-mono text-xs text-(--ink-tertiary)">每月出账日</label>
                      <PaperButton
                        variant="sunken"
                        size="compact"
                        fullWidth
                        onClick={() =>
                          setActiveDayPicker((curr) => (curr === 'billing' ? null : 'billing'))
                        }
                        className="justify-between"
                        leftIcon={<CalendarBlank className="size-3.5 text-(--ink-tertiary)" />}
                        rightIcon={
                          <CaretDown
                            className={cn(
                              'size-3 text-(--ink-tertiary) transition-transform',
                              activeDayPicker === 'billing' && 'rotate-180'
                            )}
                          />
                        }
                      >
                        <span
                          className={cn(
                            'truncate',
                            billingDay ? 'font-mono text-(--ink-primary)' : 'text-(--ink-tertiary)'
                          )}
                        >
                          {billingDay ? `每月 ${billingDay} 日` : '未设置'}
                        </span>
                      </PaperButton>
                    </div>

                    <div className="space-y-1">
                      <label className="font-mono text-xs text-(--ink-tertiary)">每月还款日</label>
                      <PaperButton
                        variant="sunken"
                        size="compact"
                        fullWidth
                        onClick={() =>
                          setActiveDayPicker((curr) => (curr === 'repayment' ? null : 'repayment'))
                        }
                        className="justify-between"
                        leftIcon={<CalendarBlank className="size-3.5 text-(--ink-tertiary)" />}
                        rightIcon={
                          <CaretDown
                            className={cn(
                              'size-3 text-(--ink-tertiary) transition-transform',
                              activeDayPicker === 'repayment' && 'rotate-180'
                            )}
                          />
                        }
                      >
                        <span
                          className={cn(
                            'truncate',
                            repaymentDay ? 'font-mono text-(--ink-primary)' : 'text-(--ink-tertiary)'
                          )}
                        >
                          {repaymentDay ? `每月 ${repaymentDay} 日` : '未设置'}
                        </span>
                      </PaperButton>
                    </div>
                  </div>

                  {activeDayPicker !== null && (
                    <PaperDayPicker
                      title={activeDayPicker === 'billing' ? '选择每月出账日' : '选择每月还款日'}
                      selectedDay={activeDayPicker === 'billing' ? billingDay : repaymentDay}
                      onSelectDay={(d) => {
                        if (activeDayPicker === 'billing') {
                          setBillingDay(d);
                        } else {
                          setRepaymentDay(d);
                        }
                        setActiveDayPicker(null);
                      }}
                      onClear={() => {
                        if (activeDayPicker === 'billing') {
                          setBillingDay(undefined);
                        } else {
                          setRepaymentDay(undefined);
                        }
                        setAutoRepay(false);
                        setActiveDayPicker(null);
                      }}
                    />
                  )}

                  <div className="space-y-1.5">
                    <label className="font-mono text-xs text-(--ink-tertiary)">关联还款账户</label>
                    {availableSavingsAccounts.length === 0 ? (
                      <div className="text-xs text-(--ink-tertiary)">暂无可用储蓄账户</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <PaperChip
                          selected={!repaymentAccountId}
                          onClick={() => {
                            setRepaymentAccountId(undefined);
                            setAutoRepay(false);
                          }}
                        >
                          未关联
                        </PaperChip>
                        {availableSavingsAccounts.map((a) => (
                          <PaperChip
                            key={a.id}
                            selected={repaymentAccountId === a.id}
                            onClick={() => setRepaymentAccountId(a.id)}
                            className="max-w-36"
                          >
                            {a.name}
                          </PaperChip>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between py-1">
                    <span className="text-xs font-medium text-(--ink-primary)">自动还款</span>
                    <div className="flex items-center gap-2">
                      {!autoRepay && !canEnableAutoRepay && (
                        <span className="font-mono text-[10px] text-(--ink-faint)">
                          缺{missingAutoRepayItems.join('/')}
                        </span>
                      )}
                      <PaperSwitch
                        checked={autoRepay}
                        disabled={!autoRepay && !canEnableAutoRepay}
                        onChange={(next) => {
                          if (next && !canEnableAutoRepay) {
                            toast.error('开启自动还款需先设置出账日、还款日和关联还款账户');
                            return;
                          }
                          setAutoRepay(next);
                        }}
                        aria-label="自动还款"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between rounded-(--input-radius) border border-(--rule-hairline) bg-(--paper-sunken)/70 px-3 py-2.5">
          <span className="text-xs font-medium text-(--ink-primary)">计入净资产与统计</span>
          <PaperSwitch
            checked={includeInNetWorth}
            onChange={setIncludeInNetWorth}
            aria-label="计入净资产与统计"
          />
        </div>

        <div className="flex items-center gap-2 pt-1">
          <PaperButton
            type="button"
            variant="sunken"
            className="flex-1"
            onClick={handleClose}
          >
            取消
          </PaperButton>
          <div className="relative flex-1">
            <PaperButton
              type="submit"
              variant="primary"
              fullWidth
              disabled={isSubmitting}
              loading={isSubmitting}
            >
              {submitLabel}
            </PaperButton>
            <IosHapticSwitchOverlay
              disabled={isSubmitting}
              onTrigger={() => {
                void handleConfirm();
              }}
            />
          </div>
        </div>
      </form>
    </PaperModal>
  );
};

export default CreateAccountModal;
