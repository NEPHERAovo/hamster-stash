import React from 'react';
import { ClockCounterClockwiseIcon as History } from '@phosphor-icons/react';
import type { SyncRollbackSnapshotSummary } from '../../../domain/sync/syncService';
import { PaperButton } from '../../ui/PaperButton';
import { formatSyncTime } from './webdavHelpers';

export interface WebDavRollbackListProps {
  snapshots: SyncRollbackSnapshotSummary[];
  isOpen: boolean;
  restoringSnapshotId: string | null;
  isSyncing: boolean;
  onToggleOpen: () => void;
  onRestore: (snapshot: SyncRollbackSnapshotSummary) => void;
}

export const WebDavRollbackList: React.FC<WebDavRollbackListProps> = ({
  snapshots,
  isOpen,
  restoringSnapshotId,
  isSyncing,
  onToggleOpen,
  onRestore,
}) => {
  if (snapshots.length === 0) return null;

  return (
    <div className="mt-2.5 pt-2.5 select-none rule-dashed-t">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <History className="size-3.5 text-(--ink-secondary)" />
          <span className="text-[13px] font-medium text-(--ink-primary)">同步前快照</span>
          <span className="font-mono text-[10px] text-(--ink-tertiary)">
            {snapshots.length}
          </span>
        </div>
        <PaperButton
          variant="ghost"
          size="xs"
          onClick={onToggleOpen}
          className="h-6 px-2 text-[11px] text-(--ink-secondary)"
        >
          {isOpen ? '收起' : '查看'}
        </PaperButton>
      </div>

      {isOpen && (
        <div className="mt-2 space-y-1.5">
          {snapshots.map((snap) => (
            <div
              key={snap.id}
              className="flex items-center justify-between gap-2 rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/50 px-2.5 py-2"
            >
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-medium text-(--ink-primary)">
                  {formatSyncTime(snap.createdAt)}
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[10px] text-(--ink-tertiary)">
                  <span>{snap.transactionCount} 笔流水</span>
                  <span>{snap.accountCount} 个账户</span>
                </div>
              </div>
              <PaperButton
                variant="secondary"
                size="xs"
                onClick={() => onRestore(snap)}
                disabled={Boolean(restoringSnapshotId) || isSyncing}
              >
                {restoringSnapshotId === snap.id ? '恢复中' : '回滚'}
              </PaperButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
