import { STORES } from '../db/schema';
import type { AdapterResolver, ExportData, StoredEntity } from '../../types/adapter';
import { BaseRepository } from './BaseRepository';

export interface RollbackSnapshotRecord extends StoredEntity {
  transactionCount: number;
  accountCount: number;
  snapshot: ExportData;
}

export class RollbackSnapshotRepository extends BaseRepository<RollbackSnapshotRecord> {
  constructor(adapterResolver: AdapterResolver) {
    super(adapterResolver, STORES.ROLLBACK_SNAPSHOTS, {
      useTombstone: false,
      defaultOrderBy: 'createdAt',
      defaultOrderDirection: 'desc',
      idPrefix: 'snap',
    });
  }
}
