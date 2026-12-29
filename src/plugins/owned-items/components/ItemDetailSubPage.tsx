import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  CaretLeftIcon as ChevronLeft,
  PlusIcon as Plus,
  TrashIcon as Trash2,
  PencilSimpleIcon as Edit2,
  PackageIcon as Package,
  ArrowCounterClockwiseIcon as RotateCcw,
} from '@phosphor-icons/react';
import {
  useHostTransactions,
  useHostAccounts,
  useHostCategories,
  useHostTransactionActions,
  usePluginNavigation,
  useSubPage,
  centsToYuan,
  yuanToCents,
  todayDate,
  toast,
  confirmAction,
  PaperButton,
  PageHeader,
  PaperIconButton,
} from '../../../plugin-sdk';
import { getOwnedItemExt } from '../types';
import type { Transaction } from '../../../plugin-sdk';
import { getPluginItemById, usePluginItemStore } from '../store/usePluginItemStore';
import { computeItemMetrics, isItemDisposed } from '../domain/itemCalculator';
import { resolveItemTransactionCategoryId } from '../domain/itemCategoryResolver';
import { ItemSummaryStub } from './ItemSummaryStub';
import { ItemBillPanel } from './ItemBillPanel';
import { ItemDisposePanel } from './ItemDisposePanel';
import { ItemTimelineList } from './ItemTimelineList';

function matchesBillQuery(
  tx: Transaction,
  q: string,
  hostCategories: Array<{ id: string; name: string }>,
  accounts: Array<{ id: string; name: string }>
): boolean {
  if (!q) return true;
  const cat = hostCategories.find((c) => c.id === tx.categoryId);
  const acct = accounts.find((a) => a.id === tx.accountId);
  if (tx.note?.toLowerCase().includes(q)) return true;
  if (cat?.name.toLowerCase().includes(q)) return true;
  if (acct?.name.toLowerCase().includes(q)) return true;
  if (centsToYuan(tx.amount).includes(q)) return true;
  return false;
}

export interface ItemDetailSubPageProps {
  onClose: () => void;
  params?: {
    itemId?: string;
  };
}

export const ItemDetailSubPage: React.FC<ItemDetailSubPageProps> = ({ onClose, params }) => {
  const itemId = params?.itemId;
  const item = usePluginItemStore((s) => getPluginItemById(s.items, itemId));
  const deleteItem = usePluginItemStore((s) => s.deleteItem);
  const changeStatus = usePluginItemStore((s) => s.changeStatus);
  const updateItem = usePluginItemStore((s) => s.updateItem);
  const transactions = useHostTransactions();
  const accounts = useHostAccounts();
  const hostCategories = useHostCategories();
  const { recordTransaction, updateTransaction } = useHostTransactionActions();
  const { openModal } = usePluginNavigation();
  const subPage = useSubPage();

  const [isDisposePanelOpen, setIsDisposePanelOpen] = useState(false);
  const [dispositionMode, setDispositionMode] = useState<'sold' | 'idle' | 'gifted' | 'scrapped'>('sold');
  const [sellSource, setSellSource] = useState<'new' | 'existing'>('new');
  const [selectedIncomeTxId, setSelectedIncomeTxId] = useState<string>('');
  const [sellPriceYuan, setSellPriceYuan] = useState('');
  const [sellAccountId, setSellAccountId] = useState(accounts[0]?.id || '');
  const [disposeDate, setDisposeDate] = useState(() => todayDate());
  const [disposeNote, setDisposeNote] = useState('');
  const [isSubmittingDispose, setIsSubmittingDispose] = useState(false);
  const isSubmittingDisposeRef = useRef(false);

  const [isBillPanelOpen, setIsBillPanelOpen] = useState(false);
  const [billRole, setBillRole] = useState<'buy' | 'maintenance' | 'profit'>('maintenance');
  const [billSource, setBillSource] = useState<'existing' | 'new'>('existing');
  const [searchBillQuery, setSearchBillQuery] = useState('');
  const [selectedExistingBillId, setSelectedExistingBillId] = useState('');
  const [billPriceYuan, setBillPriceYuan] = useState('');
  const [billAccountId, setBillAccountId] = useState(accounts[0]?.id || '');
  const [billDate, setBillDate] = useState(() => todayDate());
  const [billNote, setBillNote] = useState('');
  const [isSubmittingBill, setIsSubmittingBill] = useState(false);
  const isSubmittingBillRef = useRef(false);

  useEffect(() => {
    if (accounts.length === 0) return;
    if (!sellAccountId || !accounts.some((a) => a.id === sellAccountId)) {
      setSellAccountId(accounts[0].id);
    }
    if (!billAccountId || !accounts.some((a) => a.id === billAccountId)) {
      setBillAccountId(accounts[0].id);
    }
  }, [accounts, sellAccountId, billAccountId]);

  const isSub = item?.kind === 'subscription';

  const itemTransactions = useMemo(() => {
    if (!item) return [];
    return transactions
      .filter((t) => getOwnedItemExt(t.ext)?.itemId === item.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, item]);

  const hasBuyBill = useMemo(
    () => itemTransactions.some((t) => getOwnedItemExt(t.ext)?.itemRole === 'buy'),
    [itemTransactions]
  );

  const metrics = useMemo(() => {
    if (!item) return null;
    return computeItemMetrics(item, transactions);
  }, [item, transactions]);

  const linkedTxIds = useMemo(() => {
    return new Set(itemTransactions.map((t) => t.id));
  }, [itemTransactions]);

  const candidateIncomeTxs = useMemo(() => {
    const unlinked = transactions
      .filter(
        (t) =>
          t.type === 'income' &&
          !t.offsetTransactionId &&
          !getOwnedItemExt(t.ext)?.itemId
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    const q = searchBillQuery.trim().toLowerCase();
    if (!q) return unlinked.slice(0, 30);
    return unlinked.filter((t) => matchesBillQuery(t, q, hostCategories, accounts)).slice(0, 50);
  }, [transactions, searchBillQuery, hostCategories, accounts]);

  const candidateExpenses = useMemo(() => {
    const unlinked = transactions.filter((t) => t.type === 'expense' && !linkedTxIds.has(t.id));
    const q = searchBillQuery.trim().toLowerCase();
    if (!q) {
      return unlinked.slice(0, 30);
    }
    return unlinked.filter((t) => matchesBillQuery(t, q, hostCategories, accounts)).slice(0, 50);
  }, [transactions, linkedTxIds, searchBillQuery, hostCategories, accounts]);

  const handleLinkTransaction = async (tx: Transaction) => {
    if (!item || isSubmittingBillRef.current) return;
    let role: 'buy' | 'maintenance' | 'profit' = 'maintenance';
    if (tx.type === 'income') {
      role = 'profit';
    } else if (!isSub && billRole === 'buy' && !hasBuyBill) {
      role = 'buy';
    }

    isSubmittingBillRef.current = true;
    setIsSubmittingBill(true);
    try {
      await updateTransaction(tx.id, {
        ext: {
          ...(tx.ext || {}),
          'owned-items': {
            itemId: item.id,
            itemRole: role,
            kind: item.kind,
          },
        },
      });
      if (role === 'buy' && tx.date) {
        await updateItem(item.id, { buyDate: tx.date });
      }
      setIsBillPanelOpen(false);
      setSelectedExistingBillId('');
      setSearchBillQuery('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '关联失败');
    } finally {
      isSubmittingBillRef.current = false;
      setIsSubmittingBill(false);
    }
  };

  const handleUnlinkTransaction = async (tx: Transaction) => {
    const role = getOwnedItemExt(tx.ext)?.itemRole;
    let unlinkMessage = '确定将本笔支出记录从该物品中移除关联吗？账单本身不会被删除。';
    if (role === 'sell') {
      unlinkMessage = '确定将本笔售出收入从该物品中移除关联吗？账单本身不会被删除。';
    } else if (role === 'profit' || tx.type === 'income') {
      unlinkMessage = '确定将本笔收益记录从该物品中移除关联吗？账单本身不会被删除。';
    } else if (role === 'buy') {
      unlinkMessage = '确定将本笔初始购入记录从该物品中移除关联吗？账单本身不会被删除。';
    }

    const confirmed = await confirmAction({
      title: '解除关联',
      message: unlinkMessage,
      confirmText: '解除关联',
      isDestructive: true,
    });
    if (!confirmed) return;

    try {
      const nextExt = { ...(tx.ext || {}) };
      delete nextExt['owned-items'];
      await updateTransaction(tx.id, { ext: nextExt });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '解除关联失败');
    }
  };

  if (!item || !metrics) {
    return (
      <div className="space-y-3 p-8 text-center text-xs text-(--ink-tertiary)">
        <p>未找到该项信息</p>
        <PaperButton
          variant="ghost"
          size="sm"
          onClick={onClose}
        >
          返回清单
        </PaperButton>
      </div>
    );
  }

  const handleConfirmDispose = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (isSubmittingDisposeRef.current) return;

    if (dispositionMode === 'sold' && sellSource === 'existing') {
      const targetTx = candidateIncomeTxs.find((t) => t.id === selectedIncomeTxId);
      if (!targetTx) {
        toast.error('请选择要关联的收入记录');
        return;
      }
      isSubmittingDisposeRef.current = true;
      setIsSubmittingDispose(true);
      try {
        await updateTransaction(targetTx.id, {
          ext: {
            ...(targetTx.ext || {}),
            'owned-items': {
              itemId: item.id,
              itemRole: 'sell',
              kind: item.kind,
            },
          },
        });
        const latestAfterLink = usePluginItemStore.getState().items.find((i) => i.id === item.id);
        if (latestAfterLink?.status !== 'sold' || latestAfterLink?.endDate !== targetTx.date) {
          await changeStatus(item.id, 'sold', targetTx.date);
        }
        setIsDisposePanelOpen(false);
        setSelectedIncomeTxId('');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '关联失败');
      } finally {
        isSubmittingDisposeRef.current = false;
        setIsSubmittingDispose(false);
      }
      return;
    }

    if (dispositionMode === 'sold') {
      const priceNum = parseFloat(sellPriceYuan);
      if (isNaN(priceNum) || priceNum < 0) {
        toast.error('请输入有效的金额');
        return;
      }
      if (!sellAccountId) {
        toast.error('请选择入账账户');
        return;
      }

      isSubmittingDisposeRef.current = true;
      setIsSubmittingDispose(true);
      try {
        const sellCategoryId = resolveItemTransactionCategoryId(hostCategories, 'income', [
          'cat_resale',
          'cat_other_in',
        ]);
        await recordTransaction({
          type: 'income',
          amount: yuanToCents(priceNum),
          accountId: sellAccountId,
          categoryId: sellCategoryId,
          date: disposeDate,
          note: disposeNote.trim() || `二手售出: ${item.name}`,
          ext: {
            'owned-items': {
              itemId: item.id,
              itemRole: 'sell',
              kind: item.kind,
            },
          },
        });
        const latestAfterRecord = usePluginItemStore.getState().items.find((i) => i.id === item.id);
        if (latestAfterRecord?.status !== 'sold' || latestAfterRecord?.endDate !== disposeDate) {
          await changeStatus(item.id, 'sold', disposeDate);
        }
        setIsDisposePanelOpen(false);
        setSellPriceYuan('');
        setDisposeNote('');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '记录失败');
      } finally {
        isSubmittingDisposeRef.current = false;
        setIsSubmittingDispose(false);
      }
      return;
    }

    isSubmittingDisposeRef.current = true;
    setIsSubmittingDispose(true);
    try {
      const trimmedDisposeNote = disposeNote.trim();
      if (trimmedDisposeNote) {
        const mergedNote = item.note
          ? `${item.note} · ${trimmedDisposeNote}`
          : trimmedDisposeNote;
        await updateItem(item.id, { note: mergedNote });
      }
      await changeStatus(item.id, dispositionMode, disposeDate);
      setIsDisposePanelOpen(false);
      setDisposeNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      isSubmittingDisposeRef.current = false;
      setIsSubmittingDispose(false);
    }
  };

  const handleConfirmBill = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (isSubmittingBillRef.current) return;
    const priceNum = parseFloat(billPriceYuan);
    if (isNaN(priceNum) || priceNum <= 0) {
      toast.error('请输入有效的金额');
      return;
    }
    const isProfit = !isSub && billRole === 'profit';
    const isBuy = !isSub && billRole === 'buy' && !hasBuyBill;
    if (!billAccountId) {
      toast.error(isProfit ? '请选择入账账户' : '请选择支出账户');
      return;
    }

    let defaultNote = isSub ? `订阅续费: ${item.name}` : `配件支出: ${item.name}`;
    if (isProfit) {
      defaultNote = `物品收益: ${item.name}`;
    } else if (isBuy) {
      defaultNote = `购入物品: ${item.name}`;
    }

    let resolvedRole: 'buy' | 'maintenance' | 'profit' = 'maintenance';
    if (isProfit) {
      resolvedRole = 'profit';
    } else if (isBuy) {
      resolvedRole = 'buy';
    }

    isSubmittingBillRef.current = true;
    setIsSubmittingBill(true);
    try {
      const txType: 'income' | 'expense' = isProfit ? 'income' : 'expense';
      let preferredCategoryIds: string[] = ['cat_shop', 'cat_other'];
      if (isProfit) {
        preferredCategoryIds = ['cat_other_in', 'cat_resale'];
      } else if (isSub) {
        preferredCategoryIds = ['cat_digital', 'cat_other'];
      }
      const billCategoryId = resolveItemTransactionCategoryId(
        hostCategories,
        txType,
        preferredCategoryIds
      );
      await recordTransaction({
        type: txType,
        amount: yuanToCents(priceNum),
        accountId: billAccountId,
        categoryId: billCategoryId,
        date: billDate,
        note: billNote.trim() || defaultNote,
        ext: {
          'owned-items': {
            itemId: item.id,
            itemRole: resolvedRole,
            kind: item.kind,
          },
        },
      });
      if (isBuy && billDate) {
        await updateItem(item.id, { buyDate: billDate });
      }

      setIsBillPanelOpen(false);
      setBillPriceYuan('');
      setBillNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '记录失败');
    } finally {
      isSubmittingBillRef.current = false;
      setIsSubmittingBill(false);
    }
  };

  const handleDelete = async () => {
    const confirmed = await confirmAction({
      title: isSub ? '移除订阅记录' : '移除物品记录',
      message: `确定移除「${item.name}」吗？已关联合并的历史记账不会被删除。`,
      confirmText: '确认移除',
      isDestructive: true,
    });
    if (!confirmed) return;

    try {
      await deleteItem(item.id);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除失败');
    }
  };

  const handleCancelSubscription = async () => {
    const today = todayDate();
    const confirmed = await confirmAction({
      title: '确认退订',
      message: `确定将「${item.name}」标记为已退吗？`,
      confirmText: '退订',
      isDestructive: false,
    });
    if (!confirmed) return;

    try {
      await changeStatus(item.id, 'sold', today);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '退订失败');
    }
  };

  const handleResumeItem = async () => {
    try {
      await changeStatus(item.id, 'using', undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复失败');
    }
  };

  const openDisposePanel = () => {
    setDispositionMode('sold');
    setSellSource('new');
    setSelectedIncomeTxId('');
    setSearchBillQuery('');
    setIsDisposePanelOpen((prev) => !prev);
    setIsBillPanelOpen(false);
  };

  const openBillPanel = () => {
    if (isSub && item.renewalAmountCents && !billPriceYuan) {
      setBillPriceYuan(centsToYuan(item.renewalAmountCents));
    }
    if (isSub) {
      setBillRole('maintenance');
    } else if (!hasBuyBill) {
      setBillRole('buy');
    } else if (billRole === 'buy') {
      setBillRole('maintenance');
    }
    setSelectedExistingBillId('');
    setSearchBillQuery('');
    setIsBillPanelOpen((prev) => !prev);
    setIsDisposePanelOpen(false);
  };

  const renderActionButtons = () => {
    if (isSub) {
      const isCancelledSub = item.status !== 'using';
      return (
        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
          <PaperButton
            variant={isBillPanelOpen ? 'primary' : 'secondary'}
            size="compact"
            aria-expanded={isBillPanelOpen}
            leftIcon={<Plus className="size-3.5 stroke-2" />}
            onClick={openBillPanel}
          >
            {isCancelledSub ? '记续费' : '续费'}
          </PaperButton>

          {!isCancelledSub ? (
            <PaperButton
              variant="secondary"
              size="compact"
              onClick={handleCancelSubscription}
            >
              退订
            </PaperButton>
          ) : (
            <PaperButton
              variant="income"
              size="compact"
              leftIcon={<RotateCcw className="size-3.5 stroke-2" />}
              onClick={handleResumeItem}
            >
              恢复订阅
            </PaperButton>
          )}
        </div>
      );
    }

    const disposed = isItemDisposed(item.status);

    if (disposed) {
      return (
        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
          <PaperButton
            variant={isBillPanelOpen ? 'primary' : 'secondary'}
            size="compact"
            aria-expanded={isBillPanelOpen}
            leftIcon={<Plus className="size-3.5 stroke-2" />}
            onClick={openBillPanel}
          >
            关联账单
          </PaperButton>

          <PaperButton
            variant="secondary"
            size="compact"
            leftIcon={<RotateCcw className="size-3.5 stroke-2" />}
            onClick={handleResumeItem}
          >
            恢复
          </PaperButton>
        </div>
      );
    }

    if (item.status === 'idle') {
      return (
        <div className="grid grid-cols-3 gap-2 font-mono text-xs">
          <PaperButton
            variant={isBillPanelOpen ? 'primary' : 'secondary'}
            size="compact"
            aria-expanded={isBillPanelOpen}
            leftIcon={<Plus className="size-3.5 stroke-2" />}
            onClick={openBillPanel}
          >
            关联账单
          </PaperButton>

          <PaperButton
            variant={isDisposePanelOpen ? 'primary' : 'secondary'}
            size="compact"
            aria-expanded={isDisposePanelOpen}
            leftIcon={<Package className="size-3.5 stroke-2" />}
            onClick={openDisposePanel}
          >
            处置
          </PaperButton>

          <PaperButton
            variant="income"
            size="compact"
            leftIcon={<RotateCcw className="size-3.5 stroke-2" />}
            onClick={handleResumeItem}
          >
            恢复
          </PaperButton>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-2 gap-2 font-mono text-xs">
        <PaperButton
          variant={isBillPanelOpen ? 'primary' : 'secondary'}
          size="compact"
          aria-expanded={isBillPanelOpen}
          leftIcon={<Plus className="size-3.5 stroke-2" />}
          onClick={openBillPanel}
        >
          关联账单
        </PaperButton>

        <PaperButton
          variant={isDisposePanelOpen ? 'primary' : 'secondary'}
          size="compact"
          aria-expanded={isDisposePanelOpen}
          leftIcon={<Package className="size-3.5 stroke-2" />}
          onClick={openDisposePanel}
        >
          处置
        </PaperButton>
      </div>
    );
  };

  return (
    <div className="w-full pb-20 select-none">
      <PageHeader
        title={isSub ? '订阅详情' : '物品详情'}
        centerTitle={true}
        onDoubleClick={() => subPage?.scrollToTop?.()}
        leftAction={
          <PaperIconButton
            icon={ChevronLeft}
            size="md"
            variant="surface"
            onClick={() => (subPage ? subPage.requestClose() : onClose())}
            aria-label="返回清单"
          />
        }
        rightAction={
          <div className="flex shrink-0 items-center gap-1.5">
            <PaperIconButton
              icon={Edit2}
              size="md"
              variant="surface"
              onClick={() => openModal('item-form', { itemId: item.id })}
              title="编辑信息"
              aria-label="编辑信息"
            />
            <PaperIconButton
              icon={Trash2}
              size="md"
              variant="surface"
              onClick={handleDelete}
              title="移除"
              aria-label="移除"
            />
          </div>
        }
      />

      <div className="space-y-4 px-4 pt-3.5">
        <ItemSummaryStub
          item={item}
          isSub={isSub}
          metrics={metrics}
          transactionCount={itemTransactions.length}
        />

        {renderActionButtons()}

        {isBillPanelOpen && (
          <ItemBillPanel
            isSub={isSub}
            hasBuyBill={hasBuyBill}
            billRole={billRole}
            onChangeBillRole={(nextRole) => {
              setBillRole(nextRole);
              setSelectedExistingBillId('');
            }}
            billSource={billSource}
            onChangeBillSource={setBillSource}
            searchBillQuery={searchBillQuery}
            onChangeSearchBillQuery={setSearchBillQuery}
            selectedBillId={selectedExistingBillId}
            onSelectBillId={setSelectedExistingBillId}
            candidateExpenses={candidateExpenses}
            candidateIncomeTxs={candidateIncomeTxs}
            accounts={accounts}
            hostCategories={hostCategories}
            billPriceYuan={billPriceYuan}
            onChangeBillPriceYuan={setBillPriceYuan}
            billAccountId={billAccountId}
            onChangeBillAccountId={setBillAccountId}
            billDate={billDate}
            onChangeBillDate={setBillDate}
            billNote={billNote}
            onChangeBillNote={setBillNote}
            isSubmittingBill={isSubmittingBill}
            onLinkTransaction={handleLinkTransaction}
            onSubmitNewBill={handleConfirmBill}
            onClose={() => setIsBillPanelOpen(false)}
          />
        )}

        {isDisposePanelOpen && (
          <ItemDisposePanel
            dispositionMode={dispositionMode}
            onChangeDispositionMode={setDispositionMode}
            isAlreadyIdle={item.status === 'idle'}
            sellSource={sellSource}
            onChangeSellSource={setSellSource}
            searchQuery={searchBillQuery}
            onChangeSearchQuery={setSearchBillQuery}
            candidateIncomeTxs={candidateIncomeTxs}
            hostCategories={hostCategories}
            selectedIncomeTxId={selectedIncomeTxId}
            onSelectIncomeTxId={setSelectedIncomeTxId}
            sellPriceYuan={sellPriceYuan}
            onChangeSellPriceYuan={setSellPriceYuan}
            sellAccountId={sellAccountId}
            onChangeSellAccountId={setSellAccountId}
            accounts={accounts}
            disposeDate={disposeDate}
            onChangeDisposeDate={setDisposeDate}
            disposeNote={disposeNote}
            onChangeDisposeNote={setDisposeNote}
            isSubmittingDispose={isSubmittingDispose}
            onSubmit={handleConfirmDispose}
            onClose={() => setIsDisposePanelOpen(false)}
          />
        )}

        <ItemTimelineList
          isSub={isSub}
          transactions={itemTransactions}
          accounts={accounts}
          onUnlinkTransaction={handleUnlinkTransaction}
        />
      </div>
    </div>
  );
};
