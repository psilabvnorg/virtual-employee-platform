// Hàng đợi offline v2: mỗi mục là một PDF đã ghép xong + metadata (thay cho danh sách ảnh dataURL của v1).
//
// IndexedDB "doc-vault-queue":
//   v1: store "pending-uploads"  { id, category, docType, photoDataUrls[], photoNames[], photoTypes[] }
//   v2: store "pending-docs"     { id, meta: DocMeta, pdf: ArrayBuffer, pageCount, createdAt, attempts, lastError }
// Nâng cấp v1 → v2: tạo store mới trong upgrade(); dữ liệu cũ được chuyển (ghép ảnh → PDF) ngay sau khi mở
// DB, vì ghép PDF là thao tác bất đồng bộ không chạy được trong transaction nâng cấp. Mục cũ chỉ bị xoá
// sau khi bản PDF mới đã được lưu.
import { openDB, type IDBPDatabase } from 'idb';
import { useCallback, useEffect, useState } from 'react';
import { type DocMeta, LEGACY_CATEGORY_MAP, imagesToPdf, isValidYmd, toYmd } from 'docvault-core';
import { uploadDocument } from '../lib/upload';
import { isSignedIn } from '../lib/drive';
import { flushPendingTags } from '../lib/tags';

const DB_NAME = 'doc-vault-queue';
const DB_VERSION = 2;
const LEGACY_STORE = 'pending-uploads';
const STORE = 'pending-docs';

export interface QueuedDoc {
  id?: number;
  meta: DocMeta;
  /** Lưu ArrayBuffer thay vì Blob: WKWebView cũ lưu Blob vào IndexedDB không ổn định. */
  pdf: ArrayBuffer;
  pageCount: number;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

interface LegacyItem {
  id: number;
  category: string;
  docDate?: string;
  photoDataUrls: string[];
  photoNames?: string[];
  photoTypes?: string[];
}

let dbPromise: Promise<IDBPDatabase> | null = null;
function getDb(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      // Cài mới (oldVersion 0) thì không cần store cũ; nâng cấp từ v1 thì giữ lại để chuyển dữ liệu.
      if (oldVersion === 0 && db.objectStoreNames.contains(LEGACY_STORE)) db.deleteObjectStore(LEGACY_STORE);
    },
  }).then(async (db) => {
    await migrateLegacy(db).catch((err) => console.error('[queue] migrate v1 → v2 failed', err));
    return db;
  });
  return dbPromise;
}

/** Chuyển các mục của hàng đợi v1 (ảnh dataURL) thành PDF + metadata v2. */
export async function migrateLegacy(db: IDBPDatabase): Promise<number> {
  if (!db.objectStoreNames.contains(LEGACY_STORE)) return 0;
  const items = (await db.getAll(LEGACY_STORE)) as LegacyItem[];
  let moved = 0;
  for (const item of items) {
    const mapped = LEGACY_CATEGORY_MAP[item.category] ?? LEGACY_CATEGORY_MAP.other;
    const date = item.docDate && isValidYmd(item.docDate) ? item.docDate : toYmd(new Date());
    const blobs = await Promise.all(item.photoDataUrls.map(async (u) => (await fetch(u)).blob()));
    const pdf = await imagesToPdf(blobs.map((blob, i) => ({ blob, name: item.photoNames?.[i] })));
    const doc: QueuedDoc = {
      meta: { category: mapped.category, docType: mapped.docType ?? null, date, type: '', name: '' },
      pdf: await pdf.arrayBuffer(),
      pageCount: blobs.length,
      createdAt: new Date().toISOString(),
      attempts: 0,
    };
    const tx = db.transaction([STORE, LEGACY_STORE], 'readwrite');
    await tx.objectStore(STORE).add(doc);
    await tx.objectStore(LEGACY_STORE).delete(item.id);
    await tx.done;
    moved++;
  }
  return moved;
}

const listeners = new Set<(n: number) => void>();
async function notify() {
  const n = await (await getDb()).count(STORE);
  listeners.forEach((l) => l(n));
}

export async function enqueueDoc(meta: DocMeta, pdf: Blob, pageCount: number): Promise<void> {
  const doc: QueuedDoc = { meta, pdf: await pdf.arrayBuffer(), pageCount, createdAt: new Date().toISOString(), attempts: 0 };
  await (await getDb()).add(STORE, doc);
  await notify();
}

export async function listQueue(): Promise<QueuedDoc[]> {
  return (await getDb()).getAll(STORE) as Promise<QueuedDoc[]>;
}

let draining: Promise<number> | null = null;
/** Tải lần lượt các mục trong hàng đợi. Trả về số mục đã tải lên. Chỉ một lượt chạy tại một thời điểm. */
export function drainQueue(): Promise<number> {
  if (draining) return draining;
  draining = (async () => {
    if (!navigator.onLine || !isSignedIn()) return 0;
    await flushPendingTags().catch(() => {});
    const db = await getDb();
    const items = (await db.getAll(STORE)) as QueuedDoc[];
    let done = 0;
    for (const item of items) {
      try {
        await uploadDocument(item.meta, new Blob([item.pdf], { type: 'application/pdf' }));
        await db.delete(STORE, item.id!);
        done++;
      } catch (err) {
        await db.put(STORE, { ...item, attempts: item.attempts + 1, lastError: err instanceof Error ? err.message : String(err) });
        console.error('[queue] upload failed', item.id, err);
      }
      await notify();
    }
    return done;
  })().finally(() => (draining = null));
  return draining;
}

export function useOfflineQueue() {
  const [queueCount, setQueueCount] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listeners.add(setQueueCount);
    notify().catch(() => {});
    return () => {
      listeners.delete(setQueueCount);
    };
  }, []);

  const drain = useCallback(async () => {
    setBusy(true);
    try {
      return await drainQueue();
    } finally {
      setBusy(false);
    }
  }, []);

  return { queueCount, enqueue: enqueueDoc, drainQueue: drain, draining: busy };
}

/** Tự tải hàng đợi khi mở app và mỗi khi có mạng trở lại (gọi một lần ở App). */
export function useAutoDrain() {
  useEffect(() => {
    const run = () => drainQueue().catch(console.error);
    run();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, []);
}
