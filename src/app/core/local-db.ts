/**
 * قاعدة البيانات المحلية — الأصل الحقيقي للبيانات.
 *
 * الفكرة: النظام كان بيعتبر Firestore هو الأصل. هنا بنقلبها: كل مستند بيتحفظ في
 * IndexedDB على الجهاز، وكل كتابة بتتسجل في سجل عمليات (oplog) بساعة منطقية (HLC).
 * المزامنة بعد كده مجرد "نقل عمليات" بين الأجهزة عن طريق درايف، مش مصدر للحقيقة.
 *
 * كل مسار مستند شكله `collection/docId` — نفس الشكل اللي store.flush() بينتجه،
 * عشان الطبقة دي تتركب على الكود الحالي من غير إعادة كتابة.
 */

export interface LocalOp {
  seq?: number;
  /** ساعة منطقية هجينة: ترتيب مضمون حتى لو ساعة الجهاز غلط */
  hlc: string;
  deviceId: string;
  path: string;
  /** null = حذف */
  json: string | null;
  ts: number;
  synced?: 0 | 1;
}

export interface StoredDoc {
  path: string;
  json: string;
  hlc: string;
  deviceId: string;
}

export interface ConflictRow {
  id?: number;
  path: string;
  at: string;
  keptHlc: string;
  lostHlc: string;
  lostJson: string;
  lostDevice: string;
}

/** المجموعات اللي بتتضاف بس (معاملات) — مش بتتعدل، فمفيش تعارض فيها أصلًا */
const APPEND_ONLY = new Set([
  'invoices', 'sales', 'returns', 'purchases', 'supplierPayments', 'supplierReturns',
  'customerPayments', 'shifts', 'audit', 'stocktakes', 'dispensing', 'insuranceClaims',
]);

export function collectionOf(path: string): string {
  const i = path.indexOf('/');
  return i < 0 ? path : path.slice(0, i);
}

export class Hlc {
  private last = 0;
  private counter = 0;
  constructor(readonly deviceId: string) {}

  next(): string {
    const now = Date.now();
    if (now > this.last) {
      this.last = now;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return `${String(this.last).padStart(15, '0')}-${String(this.counter).padStart(5, '0')}-${this.deviceId}`;
  }

  /** بنحرّك ساعتنا لأبعد من أي طابع شفناه، عشان اللي جاي بعد كده يبقى أحدث */
  observe(remote: string): void {
    const ms = Number(remote.slice(0, 15));
    const c = Number(remote.slice(16, 21));
    if (!Number.isFinite(ms)) return;
    if (ms > this.last) {
      this.last = ms;
      this.counter = Number.isFinite(c) ? c : 0;
    } else if (ms === this.last && Number.isFinite(c) && c > this.counter) {
      this.counter = c;
    }
  }
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class LocalDb {
  private db: IDBDatabase | null = null;
  readonly hlc: Hlc;
  readonly deviceId: string;
  private constructor(db: IDBDatabase, deviceId: string) {
    this.db = db;
    this.deviceId = deviceId;
    this.hlc = new Hlc(deviceId);
  }

  static async open(storeId: string, deviceId: string): Promise<LocalDb> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(`eh-local-${storeId || 'default'}`, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'path' });
        if (!d.objectStoreNames.contains('oplog')) {
          const s = d.createObjectStore('oplog', { keyPath: 'seq', autoIncrement: true });
          s.createIndex('synced', 'synced');
        }
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
        if (!d.objectStoreNames.contains('conflicts')) d.createObjectStore('conflicts', { keyPath: 'id', autoIncrement: true });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return new LocalDb(db, deviceId);
  }

  private get d(): IDBDatabase {
    if (!this.db) throw new Error('قاعدة البيانات المحلية مش مفتوحة');
    return this.db;
  }

  /** كتابة محلية: المستندات + سطر في سجل العمليات، في ترانزاكشن واحد */
  async write(ops: Array<{ path: string; data?: Record<string, unknown> }>): Promise<number> {
    if (!ops.length) return 0;
    const hlc = this.hlc.next();
    const tx = this.d.transaction(['docs', 'oplog'], 'readwrite');
    const docs = tx.objectStore('docs');
    const oplog = tx.objectStore('oplog');
    for (const op of ops) {
      const json = op.data ? JSON.stringify(op.data) : null;
      if (json) docs.put({ path: op.path, json, hlc, deviceId: this.deviceId } as StoredDoc);
      else docs.delete(op.path);
      oplog.add({ hlc, deviceId: this.deviceId, path: op.path, json, ts: Date.now(), synced: 0 } as LocalOp);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return ops.length;
  }

  async allDocs(): Promise<StoredDoc[]> {
    return req(this.d.transaction('docs').objectStore('docs').getAll() as IDBRequest<StoredDoc[]>);
  }

  /** كل المستندات مجمّعة بالمَجموعة */
  async docsByCollection(): Promise<Record<string, Array<Record<string, unknown>>>> {
    const rows = await this.allDocs();
    const out: Record<string, Array<Record<string, unknown>>> = {};
    for (const r of rows) {
      const col = collectionOf(r.path);
      const obj = JSON.parse(r.json) as Record<string, unknown>;
      if (!obj['id']) obj['id'] = r.path.slice(col.length + 1);
      (out[col] ??= []).push(obj);
    }
    return out;
  }

  async pending(limit = 500): Promise<LocalOp[]> {
    const idx = this.d.transaction('oplog').objectStore('oplog').index('synced');
    return req(idx.getAll(IDBKeyRange.only(0), limit) as IDBRequest<LocalOp[]>);
  }

  async markSynced(seqs: number[]): Promise<void> {
    if (!seqs.length) return;
    const tx = this.d.transaction('oplog', 'readwrite');
    const s = tx.objectStore('oplog');
    for (const seq of seqs) {
      const row = (await req(s.get(seq))) as LocalOp | undefined;
      if (row) {
        row.synced = 1;
        s.put(row);
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async countPending(): Promise<number> {
    const idx = this.d.transaction('oplog').objectStore('oplog').index('synced');
    return req(idx.count(IDBKeyRange.only(0)));
  }

  /**
   * تطبيق عمليات جاية من جهاز تاني.
   * - المجموعات المعاملية (فواتير/مدفوعات/ورديات/سجل): بتتضاف مرة واحدة، مفيش تعارض.
   * - البيانات الرئيسية (أصناف/عملاء/إعدادات): الأحدث بالساعة المنطقية بيكسب،
   *   والخاسر بيتحفظ في سجل التعارضات عشان المدير يشوفه، مفيش فقدان صامت.
   */
  async applyRemote(ops: LocalOp[]): Promise<{ applied: number; conflicts: number }> {
    let applied = 0;
    let conflicts = 0;
    for (const op of ops) this.hlc.observe(op.hlc);
    for (const op of ops) {
      const tx = this.d.transaction(['docs', 'conflicts'], 'readwrite');
      const docs = tx.objectStore('docs');
      const local = (await req(docs.get(op.path) as IDBRequest<StoredDoc | undefined>)) ?? null;
      const col = collectionOf(op.path);
      if (!local) {
        if (op.json) docs.put({ path: op.path, json: op.json, hlc: op.hlc, deviceId: op.deviceId } as StoredDoc);
        applied++;
      } else if (APPEND_ONLY.has(col)) {
        // موجود بالفعل: المعاملات مش بتتعدل، فمفيش حاجة نعملها
      } else if (op.hlc > local.hlc) {
        if (op.json) docs.put({ path: op.path, json: op.json, hlc: op.hlc, deviceId: op.deviceId } as StoredDoc);
        else docs.delete(op.path);
        tx.objectStore('conflicts').add({
          path: op.path,
          at: new Date().toISOString(),
          keptHlc: op.hlc,
          lostHlc: local.hlc,
          lostJson: local.json,
          lostDevice: local.deviceId,
        } as ConflictRow);
        conflicts++;
        applied++;
      } else if (op.hlc < local.hlc) {
        tx.objectStore('conflicts').add({
          path: op.path,
          at: new Date().toISOString(),
          keptHlc: local.hlc,
          lostHlc: op.hlc,
          lostJson: op.json ?? '',
          lostDevice: op.deviceId,
        } as ConflictRow);
        conflicts++;
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    return { applied, conflicts };
  }

  /** استبدال كل المستندات بنسخة مسترجعة (استرجاع كامل) */
  async replaceAll(docs: Array<{ path: string; data: Record<string, unknown> }>): Promise<number> {
    const tx = this.d.transaction(['docs', 'oplog'], 'readwrite');
    const store = tx.objectStore('docs');
    const oplog = tx.objectStore('oplog');
    store.clear();
    const hlc = this.hlc.next();
    for (const d of docs) {
      const json = JSON.stringify(d.data);
      store.put({ path: d.path, json, hlc, deviceId: this.deviceId } as StoredDoc);
      oplog.add({ hlc, deviceId: this.deviceId, path: d.path, json, ts: Date.now(), synced: 0 } as LocalOp);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return docs.length;
  }

  async meta(k: string): Promise<string> {
    const row = (await req(this.d.transaction('meta').objectStore('meta').get(k))) as { k: string; v: string } | undefined;
    return row ? row.v : '';
  }

  async setMeta(k: string, v: string): Promise<void> {
    const tx = this.d.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ k, v });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async conflictCount(): Promise<number> {
    return req(this.d.transaction('conflicts').objectStore('conflicts').count());
  }
}
