import type { RollbackSnapshotRecord, RollbackSnapshotRepository } from '../../core/repositories/RollbackSnapshotRepository';
import type { ExportData, StoredEntity } from '../../types/adapter';

export const MAX_ROLLBACK_SNAPSHOTS = 3;

export interface SyncRollbackSnapshotSummary {
  id: string;
  createdAt: string;
  transactionCount: number;
  accountCount: number;
}

export async function saveRollbackSnapshotEntry(
  repo: RollbackSnapshotRepository,
  cleanSnapshot: ExportData,
  nowIso: string
): Promise<RollbackSnapshotRecord> {
  const activeTxCount = (cleanSnapshot.transactions || []).filter(
    (t) => !(t as StoredEntity).deletedAt
  ).length;
  const activeAcctCount = (cleanSnapshot.accounts || []).filter(
    (a) => !(a as StoredEntity).deletedAt
  ).length;

  const created = await repo.create({
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    transactionCount: activeTxCount,
    accountCount: activeAcctCount,
    snapshot: cleanSnapshot,
  });

  const all = await repo.findAll({ orderBy: 'createdAt', orderDirection: 'desc' });
  const stale = all.slice(MAX_ROLLBACK_SNAPSHOTS);
  for (const old of stale) {
    await repo.delete(old.id);
  }

  return created;
}

export async function listRollbackSnapshotSummaries(
  repo: RollbackSnapshotRepository
): Promise<SyncRollbackSnapshotSummary[]> {
  try {
    const records = await repo.findAll({ orderBy: 'createdAt', orderDirection: 'desc' });
    return records.map(({ id, createdAt, transactionCount, accountCount }) => ({
      id,
      createdAt,
      transactionCount,
      accountCount,
    }));
  } catch (err) {
    console.error('Failed to list rollback snapshots:', err);
    return [];
  }
}

export async function getRollbackSnapshotById(
  repo: RollbackSnapshotRepository,
  snapshotId: string
): Promise<RollbackSnapshotRecord | null> {
  return repo.findById(snapshotId);
}
