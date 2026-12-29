import React, { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  PlusIcon as Plus,
  TrashIcon as Trash2,
  DotsSixVerticalIcon as GripVertical,
  CaretRightIcon as ChevronRight,
} from '@phosphor-icons/react';
import { useCategoryStore } from '../../stores/useCategoryStore';
import { useLedgerStore } from '../../stores/useLedgerStore';
import type { Category } from '../../types/category';
import { getIconLabel } from '../../utils/categoryIcons';
import { IconBadge } from '../ui/IconBadge';
import { SegToggle } from '../ui/SegToggle';
import { PaperModal } from '../ui/PaperModal';
import { PaperIconPickerModal } from '../ui/PaperIconPickerModal';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { SwipeableRow } from '../ui/SwipeableRow';
import { PaperSwitch } from '../ui/PaperSwitch';
import { PaperButton } from '../ui/PaperButton';
import { PaperInput } from '../ui/PaperInput';
import { FloatingActionButton } from '../ui/FloatingActionButton';
import { PaperCard } from '../ui/PaperCard';
import { cn } from '../../utils/cn';
import { triggerHaptic } from '../../utils/haptics';

interface SwipeableCategoryRowProps {
  cat: Category;
  index: number;
  isDragging: boolean;
  showDragHandle?: boolean;
  onSelect: (cat: Category) => void;
  onDelete: (cat: Category) => void;
  onToggleActive: (cat: Category) => void;
  onDragStartHtml5?: (e: React.DragEvent, index: number) => void;
  onDragOverHtml5?: (e: React.DragEvent) => void;
  onDragEnterHtml5?: (index: number) => void;
  onDragEndHtml5?: () => void;
  onDropHtml5?: (e: React.DragEvent) => void;
  onTouchRowStart?: (e: React.TouchEvent, index: number) => void;
  onTouchRowMove?: (e: React.TouchEvent) => void;
  onTouchRowEnd?: (e: React.TouchEvent) => void;
  onTouchHandleStart?: (e: React.TouchEvent, index: number) => void;
}

const SwipeableCategoryRow: React.FC<SwipeableCategoryRowProps> = ({
  cat,
  index,
  isDragging,
  showDragHandle,
  onSelect,
  onDelete,
  onToggleActive,
  onDragStartHtml5,
  onDragOverHtml5,
  onDragEnterHtml5,
  onDragEndHtml5,
  onDropHtml5,
  onTouchRowStart,
  onTouchRowMove,
  onTouchRowEnd,
  onTouchHandleStart,
}) => {
  const isEnabled = !cat.isArchived;

  return (
    <div
      onDragOver={showDragHandle ? onDragOverHtml5 : undefined}
      onDragEnter={showDragHandle ? () => onDragEnterHtml5?.(index) : undefined}
      onDrop={showDragHandle ? onDropHtml5 : undefined}
    >
      <SwipeableRow
        data-category-row="true"
        data-category-id={cat.id}
        containerClassName={cn(
          'bg-(--paper-sheet) select-none',
          isDragging && 'border-2 border-dashed border-(--rule-strong) bg-(--paper-sunken) opacity-25',
          !isEnabled && 'bg-(--paper-sunken)/30 opacity-60'
        )}
        className="flex cursor-pointer items-center justify-between bg-(--paper-sheet) px-3.5 py-2.5 hover:bg-(--paper-hover) active:bg-(--paper-sunken)"
        action={{
          label: '删除',
          title: '删除',
          icon: <Trash2 className="size-4 stroke-2" />,
          onClick: () => onDelete(cat),
        }}
        onClick={() => onSelect(cat)}
      >
        <div
          className="mr-2 flex min-w-0 flex-1 touch-manipulation items-center gap-2.5"
          onTouchStart={onTouchRowStart ? (e) => onTouchRowStart(e, index) : undefined}
          onTouchMove={onTouchRowMove}
          onTouchEnd={onTouchRowEnd}
          onTouchCancel={onTouchRowEnd}
        >
          <IconBadge
            icon={cat.icon}
            size="md"
            tone={isEnabled ? 'neutral' : 'muted'}
          />
          <span
            className={cn(
              'truncate text-[13px] font-medium',
              isEnabled ? 'text-(--ink-primary)' : 'text-(--ink-secondary)'
            )}
          >
            {cat.name}
          </span>
        </div>

        <div
          className="flex shrink-0 items-center gap-2"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <PaperSwitch
            checked={isEnabled}
            onChange={() => onToggleActive(cat)}
            aria-label={isEnabled ? '停用' : '启用'}
          />

          {showDragHandle && onDragStartHtml5 && (
            <div
              draggable
              onDragStart={(e) => onDragStartHtml5(e, index)}
              onDragEnd={onDragEndHtml5}
              onTouchStart={onTouchHandleStart ? (e) => onTouchHandleStart(e, index) : undefined}
              className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-(--btn-radius) text-(--ink-tertiary) transition-colors select-none hover:bg-(--paper-sunken) hover:text-(--ink-primary) active:cursor-grabbing"
              title="排序"
            >
              <GripVertical className="stroke-1.8 size-4" />
            </div>
          )}
        </div>
      </SwipeableRow>
    </div>
  );
};

const CATEGORY_TYPE_OPTIONS: Array<{ value: 'expense' | 'income'; label: string }> = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

export const CategoryManageSubPage: React.FC = () => {
  const categories = useCategoryStore((s) => s.categories);
  const createCategory = useCategoryStore((s) => s.createCategory);
  const updateCategory = useCategoryStore((s) => s.updateCategory);
  const removeCategory = useCategoryStore((s) => s.removeCategory);
  const reorderCategories = useCategoryStore((s) => s.reorderCategories);
  const [activeType, setActiveType] = useState<'expense' | 'income'>('expense');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [iconInput, setIconInput] = useState('shopping-cart');
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const ghostRafRef = useRef<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [ghostInitialPos, setGhostInitialPos] = useState<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef(false);
  const activeDragIndexRef = useRef<number | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const typeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.type === activeType)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [categories, activeType]
  );

  const activeCategoryCount = useMemo(
    () => typeCategories.filter((c) => !c.isArchived).length,
    [typeCategories]
  );

  const [dragList, setDragList] = useState<Category[] | null>(null);
  const dragListRef = useRef<Category[] | null>(null);
  dragListRef.current = dragList;

  const displayCategories = dragList ?? typeCategories;

  const commitReorder = useCallback(
    async (newList: Category[]) => {
      try {
        await reorderCategories(newList.map((c) => c.id));
      } catch {
        toast.error('保存排序失败');
      }
    },
    [reorderCategories]
  );

  const startDragOperation = useCallback(
    (startIndex: number, clientX: number, clientY: number) => {
      isDraggingRef.current = true;
      activeDragIndexRef.current = startIndex;
      setDraggingIndex(startIndex);
      ghostPosRef.current = { x: clientX, y: clientY };
      setGhostInitialPos({ x: clientX, y: clientY });
      const initialList = [...typeCategories];
      dragListRef.current = initialList;
      setDragList(initialList);

      triggerHaptic('tap');

      const container = containerRef.current;
      if (!container) return;

      const rowElements = Array.from(
        container.querySelectorAll<HTMLElement>('[data-category-row]')
      );
      if (rowElements.length === 0) return;

      const firstRect = rowElements[0].getBoundingClientRect();
      const rowHeight = firstRect.height || 44;
      const scrollParent = container.closest<HTMLElement>('.overflow-y-auto');
      const scrollRect = scrollParent?.getBoundingClientRect() ?? null;
      const initialScrollTop = scrollParent?.scrollTop ?? 0;
      const totalActiveRows = initialList.length;
      let curIdx = startIndex;

      const onWindowTouchMove = (moveEvt: TouchEvent) => {
        if (moveEvt.cancelable) {
          moveEvt.preventDefault();
        }
        const touch = moveEvt.touches[0];
        ghostPosRef.current = { x: touch.clientX, y: touch.clientY };
        if (ghostRafRef.current === null) {
          ghostRafRef.current = requestAnimationFrame(() => {
            ghostRafRef.current = null;
            if (ghostRef.current) {
              const { x, y } = ghostPosRef.current;
              ghostRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(1.04) rotate(-1.2deg)`;
            }
          });
        }

        if (scrollParent && scrollRect) {
          if (touch.clientY < scrollRect.top + 56) {
            scrollParent.scrollTop -= 12;
          } else if (touch.clientY > scrollRect.bottom - 56) {
            scrollParent.scrollTop += 12;
          }
        }

        const scrollDelta = scrollParent ? scrollParent.scrollTop - initialScrollTop : 0;
        const liveTop = firstRect.top - scrollDelta;
        const targetIdx = Math.max(
          0,
          Math.min(totalActiveRows - 1, Math.floor((touch.clientY - liveTop) / rowHeight))
        );

        if (targetIdx !== curIdx && targetIdx >= 0 && targetIdx < totalActiveRows) {
          const currentList = dragListRef.current ?? [...typeCategories];
          const next = [...currentList];
          const [moved] = next.splice(curIdx, 1);
          next.splice(targetIdx, 0, moved);
          dragListRef.current = next;
          setDragList(next);
          curIdx = targetIdx;
          activeDragIndexRef.current = targetIdx;
          setDraggingIndex(targetIdx);

          triggerHaptic('tap');
        }
      };

      const detachWindowListeners = () => {
        if (ghostRafRef.current !== null) {
          cancelAnimationFrame(ghostRafRef.current);
          ghostRafRef.current = null;
        }
        window.removeEventListener('touchmove', onWindowTouchMove);
        window.removeEventListener('touchend', onWindowTouchEnd);
        window.removeEventListener('touchcancel', onWindowTouchEnd);
        if (activeDragCleanupRef.current === detachWindowListeners) {
          activeDragCleanupRef.current = null;
        }
      };

      const onWindowTouchEnd = () => {
        detachWindowListeners();

        isDraggingRef.current = false;
        setDraggingIndex(null);
        setGhostInitialPos(null);
        activeDragIndexRef.current = null;

        const finalList = dragListRef.current;
        dragListRef.current = null;
        setDragList(null);

        if (finalList && curIdx !== startIndex) {
          commitReorder(finalList);
        }

        triggerHaptic('medium');
      };

      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = detachWindowListeners;
      window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
      window.addEventListener('touchend', onWindowTouchEnd);
      window.addEventListener('touchcancel', onWindowTouchEnd);
    },
    [typeCategories, commitReorder]
  );

  const handleRowTouchStart = useCallback(
    (e: React.TouchEvent, index: number) => {
      const touch = e.touches[0];
      touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };

      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }

      longPressTimerRef.current = window.setTimeout(() => {
        startDragOperation(index, touch.clientX, touch.clientY);
        longPressTimerRef.current = null;
      }, 240);
    },
    [startDragOperation]
  );

  const handleRowTouchMove = useCallback((e: React.TouchEvent) => {
    if (!touchStartPosRef.current || isDraggingRef.current) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartPosRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartPosRef.current.y);

    if (dx > 8 || dy > 8) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  }, []);

  const handleRowTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPosRef.current = null;
  }, []);

  const handleTouchHandleStart = useCallback(
    (e: React.TouchEvent, startIndex: number) => {
      e.stopPropagation();
      const touch = e.touches[0];
      startDragOperation(startIndex, touch.clientX, touch.clientY);
    },
    [startDragOperation]
  );

  const handleDragStartHtml5 = (e: React.DragEvent, index: number) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
    const initialList = [...typeCategories];
    dragListRef.current = initialList;
    setDragList(initialList);
    setDraggingIndex(index);
  };

  const handleDragOverHtml5 = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDragEnterHtml5 = (targetIndex: number) => {
    if (draggingIndex === null || draggingIndex === targetIndex) return;
    const currentList = dragListRef.current ?? [...typeCategories];
    if (targetIndex >= currentList.length) return;
    const next = [...currentList];
    const [moved] = next.splice(draggingIndex, 1);
    next.splice(targetIndex, 0, moved);
    dragListRef.current = next;
    setDragList(next);
    setDraggingIndex(targetIndex);
  };

  const handleDragEndHtml5 = () => {
    const finalList = dragListRef.current;
    dragListRef.current = null;
    setDraggingIndex(null);
    setDragList(null);
    if (finalList) {
      commitReorder(finalList);
    }
  };

  const handleDropHtml5 = (e: React.DragEvent) => {
    e.preventDefault();
    const finalList = dragListRef.current;
    dragListRef.current = null;
    setDraggingIndex(null);
    setDragList(null);
    if (finalList) {
      commitReorder(finalList);
    }
  };

  const handleToggleActive = async (cat: Category) => {
    const isCurrentlyActive = !cat.isArchived;
    if (isCurrentlyActive && activeCategoryCount <= 1) {
      toast.error('至少需保留一个可用分类');
      return;
    }
    try {
      await updateCategory(cat.id, { isArchived: isCurrentlyActive });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const openCreateModal = () => {
    setEditingCat(null);
    setNameInput('');
    setIconInput(activeType === 'income' ? 'wallet' : 'shopping-cart');
    setIsModalOpen(true);
  };

  const openEditModal = (cat: Category) => {
    setEditingCat(cat);
    setNameInput(cat.name);
    setIconInput(cat.icon || 'shopping-cart');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      toast.error('请输入分类名称');
      return;
    }

    const duplicate = categories.find(
      (c) =>
        c.type === activeType &&
        c.id !== editingCat?.id &&
        c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      toast.error('已存在同名分类');
      return;
    }

    setIsSaving(true);
    try {
      if (editingCat) {
        await updateCategory(editingCat.id, {
          name: trimmed,
          icon: iconInput,
        });
      } else {
        await createCategory({
          name: trimmed,
          type: activeType,
          icon: iconInput,
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存分类失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (cat: Category) => {
    if (activeCategoryCount <= 1 && !cat.isArchived) {
      toast.error('至少需保留一个可用分类');
      return;
    }

    const linkedTxCount = useLedgerStore
      .getState()
      .transactions.filter((t) => t.categoryId === cat.id).length;
    const willArchive = linkedTxCount > 0;

    const confirmed = await confirmAction({
      title: willArchive ? '停用分类' : '删除分类',
      message: willArchive
        ? `「${cat.name}」已有 ${linkedTxCount} 笔历史流水，确认后将停用并保留历史账单。`
        : `确认永久删除分类「${cat.name}」吗？`,
      confirmText: willArchive ? '确认停用' : '确认删除',
      isDestructive: !willArchive,
    });
    if (!confirmed) {
      return;
    }

    try {
      await removeCategory(cat.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  let submitLabel = '确认添加';
  if (isSaving) {
    submitLabel = '保存中...';
  } else if (editingCat) {
    submitLabel = '保存修改';
  }

  const draggingCat = draggingIndex !== null ? displayCategories[draggingIndex] : null;
  const totalCategoryCount = displayCategories.length;

  return (
    <div className="w-full space-y-4 px-4 pt-2 pb-28 select-none">
      <div className="w-full">
        <SegToggle
          options={CATEGORY_TYPE_OPTIONS}
          value={activeType}
          onChange={setActiveType}
          size="sm"
          fullWidth
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-1 font-mono text-xs text-(--ink-tertiary)">
          <span>分类列表</span>
          <span>共 {totalCategoryCount} 项</span>
        </div>

        <PaperCard
          ref={containerRef}
          rounded="lg"
          padding="none"
          divided
          className="shadow-xs"
        >
          {displayCategories.map((cat, idx) => (
            <SwipeableCategoryRow
              key={cat.id}
              cat={cat}
              index={idx}
              isDragging={draggingIndex === idx}
              showDragHandle={true}
              onSelect={openEditModal}
              onDelete={handleRemove}
              onToggleActive={handleToggleActive}
              onDragStartHtml5={handleDragStartHtml5}
              onDragOverHtml5={handleDragOverHtml5}
              onDragEnterHtml5={handleDragEnterHtml5}
              onDragEndHtml5={handleDragEndHtml5}
              onDropHtml5={handleDropHtml5}
              onTouchRowStart={handleRowTouchStart}
              onTouchRowMove={handleRowTouchMove}
              onTouchRowEnd={handleRowTouchEnd}
              onTouchHandleStart={handleTouchHandleStart}
            />
          ))}
        </PaperCard>
      </div>

      {ghostInitialPos && draggingCat && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={ghostRef}
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              transform: `translate3d(${ghostInitialPos.x}px, ${ghostInitialPos.y}px, 0) translate(-50%, -50%) scale(1.04) rotate(-1.2deg)`,
              width: containerRef.current ? `${containerRef.current.clientWidth}px` : '90vw',
              maxWidth: '92vw',
              zIndex: 9999,
            }}
            className="pointer-events-none flex items-center justify-between rounded-(--radius-lg) border border-(--rule-strong) bg-(--paper-sheet) px-3.5 py-2.5 opacity-95 shadow-2xl will-change-transform select-none"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <IconBadge icon={draggingCat.icon} size="md" tone="solid" />
              <span className="truncate text-[13px] font-semibold text-(--ink-primary)">
                {draggingCat.name}
              </span>
            </div>
            <div className="flex size-7 shrink-0 items-center justify-center text-(--ink-primary)">
              <GripVertical className="stroke-1.8 size-4" />
            </div>
          </div>,
          document.body
        )}

      <PaperModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingCat ? '编辑分类' : '新增分类'}
      >
        <form onSubmit={handleSave} className="space-y-4 p-4 select-none">
          <div className="space-y-1.5">
            <label className="font-mono text-xs text-(--ink-tertiary)">分类名称</label>
            <PaperInput
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="输入分类名称"
              maxLength={12}
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-xs text-(--ink-tertiary)">选择图标</label>
            <PaperButton
              type="button"
              variant="sunken"
              fullWidth
              onClick={() => setIsIconPickerOpen(true)}
              className="h-auto justify-between px-3 py-2 font-normal"
              aria-label={`选择图标，当前为${getIconLabel(iconInput)}`}
            >
              <span className="flex items-center gap-2.5">
                <IconBadge icon={iconInput} size="md" tone="neutral" />
                <span className="text-xs font-medium text-(--ink-primary)">
                  {getIconLabel(iconInput)}
                </span>
              </span>
              <span className="flex items-center gap-1 font-mono text-[11px] text-(--ink-tertiary)">
                <span>更换</span>
                <ChevronRight className="size-3.5" />
              </span>
            </PaperButton>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <PaperButton
              type="button"
              variant="sunken"
              className="flex-1"
              onClick={() => setIsModalOpen(false)}
            >
              取消
            </PaperButton>
            <PaperButton
              type="submit"
              variant="primary"
              className="flex-1"
              disabled={isSaving}
              loading={isSaving}
            >
              {submitLabel}
            </PaperButton>
          </div>

          {editingCat && (
            <div className="border-t border-(--rule-hairline) pt-2">
              <PaperButton
                type="button"
                variant="danger-ghost"
                size="sm"
                fullWidth
                leftIcon={<Trash2 className="size-3.5 stroke-2" />}
                onClick={() => {
                  setIsModalOpen(false);
                  handleRemove(editingCat);
                }}
              >
                删除分类
              </PaperButton>
            </div>
          )}
        </form>
      </PaperModal>

      <PaperIconPickerModal
        isOpen={isIconPickerOpen}
        onClose={() => setIsIconPickerOpen(false)}
        selectedIcon={iconInput}
        onSelect={(iconName) => {
          setIconInput(iconName);
          setIsIconPickerOpen(false);
        }}
      />

      <FloatingActionButton
        icon={Plus}
        onClick={openCreateModal}
        title="新增分类"
        placement="corner"
      />
    </div>
  );
};

export default CategoryManageSubPage;
