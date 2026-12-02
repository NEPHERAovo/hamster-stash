import { describe, it, expect, beforeEach } from 'vitest';
import { CoreContext } from '../../src/core';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { AttachmentStore } from '../../src/core/attachments/attachmentStore';
import { DataLifecycleService } from '../../src/domain/data/dataLifecycleService';

describe('Content-addressed AttachmentStore', () => {
  let adapter: MemoryAdapter;
  let store: AttachmentStore;
  let lifecycle: DataLifecycleService;

  beforeEach(async () => {
    adapter = new MemoryAdapter();
    await adapter.initialize();
    store = new AttachmentStore(adapter);
    lifecycle = new DataLifecycleService(adapter);
  });

  it('deduplicates identical attachment payloads by content hash and excludes them from ledger JSON export', async () => {
    const sampleUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=';
    const first = await store.saveAttachment({
      name: 'receipt-1.jpg',
      mimeType: 'image/jpeg',
      size: '12 KB',
      dataUrl: sampleUrl,
    });
    const second = await store.saveAttachment({
      name: 'receipt-copy.jpg',
      mimeType: 'image/jpeg',
      size: '12 KB',
      dataUrl: sampleUrl,
    });

    expect(first.id.startsWith('att_')).toBe(true);
    expect(second.id).toBe(first.id);

    const fetched = await store.getAttachment(first.id);
    expect(fetched?.dataUrl).toBe(sampleUrl);

    const all = await store.listAttachments();
    expect(all.length).toBe(1);

    const exported = await lifecycle.exportData();
    expect(JSON.stringify(exported)).not.toContain(sampleUrl);
  });

  it('supports deleteAttachment, gcOrphanedAttachments, and auto-cleans orphaned voucher on tx deletion', async () => {
    const a1 = await store.saveAttachment({
      name: 'a1.jpg',
      mimeType: 'image/jpeg',
      size: '5 KB',
      dataUrl: 'data:image/jpeg;base64,AAAA',
    });
    const a2 = await store.saveAttachment({
      name: 'a2.jpg',
      mimeType: 'image/jpeg',
      size: '5 KB',
      dataUrl: 'data:image/jpeg;base64,BBBB',
    });

    const removedCount = await store.gcOrphanedAttachments(new Set([a1.id]));
    expect(removedCount).toBe(1);
    expect(await store.getAttachment(a1.id)).not.toBeNull();
    expect(await store.getAttachment(a2.id)).toBeNull();

    const core = new CoreContext(new MemoryAdapter());
    await core.init();
    const coreAttStore = new AttachmentStore(core.adapter);
    const saved = await coreAttStore.saveAttachment({
      name: 'receipt.jpg',
      mimeType: 'image/jpeg',
      size: '6 KB',
      dataUrl: 'data:image/jpeg;base64,CCCC',
    });
    const acct = (await core.acctRepo.findAll())[0];
    const cat = (await core.catRepo.findAll()).find((c) => c.type === 'expense')!;
    const tx = await core.txService.recordTransaction({
      type: 'expense',
      amount: 1000,
      accountId: acct.id,
      categoryId: cat.id,
      date: '2026-11-20',
      voucher: {
        attachmentId: saved.id,
        name: saved.name,
        mimeType: saved.mimeType,
        size: saved.size,
      },
    });

    await core.txService.deleteTransaction(tx.id);
    expect(await coreAttStore.getAttachment(saved.id)).toBeNull();
  });
});
