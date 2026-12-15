/**
 * جسر فايربيس: طبقة سرعة/لحظية فوق الأصل المحلي — مش الأصل.
 *
 * القاعدة: لو فايربيس رفض (انتهت الحصة، صلاحيات، أو الشبكة وقعت) النظام يكمل شغل
 * على الجهاز، والجسر يحاول يرجع كل شوية لوحده. الكتابة عمرها ما بتستنى فايربيس.
 */
import { signal } from '@angular/core';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where, writeBatch } from 'firebase/firestore';
import { fbDb } from './firebase';
import { LocalDb, LocalOp } from './local-db';

export type BridgeState = 'unknown' | 'ok' | 'degraded';

const RETRY_MIN = 60_000;
const RETRY_MAX = 300_000;
/** كل مجموعة بنسحب منها الفروق بس (اللي اتغير بعد آخر مرة) */
const COLLECTIONS = [
  'items', 'batches', 'invoices', 'returns', 'purchases', 'suppliers', 'supplierPayments',
  'supplierReturns', 'customers', 'customerPayments', 'shifts', 'stocktakes', 'audit',
  'dispensing', 'insurancePlans', 'insuranceClaims',
];
const PAGE = 50;
const MAX_PAGES = 3;

export class FirebaseBridge {
  readonly state = signal<BridgeState>('unknown');
  readonly reason = signal('');
  readonly lastOk = signal('');
  readonly retryIn = signal(0);

  private timer: number | null = null;
  private retryMs = RETRY_MIN;
  private busy = false;

  constructor(private local: LocalDb, private storeId: string) {}

  start(): void {
    void this.check();
    this.timer = window.setInterval(() => void this.check(), RETRY_MAX);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** فحص صحة فايربيس + رفع العمليات المستنية لو بقى متاح */
  async check(): Promise<boolean> {
    if (this.busy) return this.state() === 'ok';
    this.busy = true;
    try {
      await getDoc(doc(fbDb, 'stores', this.storeId, 'settings', 'main'));
      this.state.set('ok');
      this.reason.set('');
      this.lastOk.set(new Date().toISOString());
      this.retryMs = RETRY_MIN;
      await this.flushPending();
      await this.pullDeltas();
      return true;
    } catch (e) {
      const msg = (e as Error)?.message || 'فايربيس مش متاح';
      this.state.set('degraded');
      this.reason.set(msg);
      // رجوع تدريجي: من دقيقة لحد ٥ دقايق
      this.retryMs = Math.min(RETRY_MAX, Math.round(this.retryMs * 1.5));
      this.retryIn.set(Math.round(this.retryMs / 1000));
      window.setTimeout(() => void this.check(), this.retryMs);
      return false;
    } finally {
      this.busy = false;
    }
  }

  /**
   * سحب الفروق بس: لكل مجموعة بنسأل عن المستندات اللي `_hlc` بتاعها أحدث من آخر مؤشر.
   * ده اللي بيخلي فتحة التطبيق تقرا عشرات المستندات بدل ألف وخمسميت.
   */
  private async pullDeltas(): Promise<number> {
    let total = 0;
    for (const col of COLLECTIONS) {
      const cursor = (await this.local.meta(`cursor:${col}`)) || '';
      let last = cursor;
      for (let page = 0; page < MAX_PAGES; page++) {
        const base = collection(fbDb, 'stores', this.storeId, col);
        const q = last
          ? query(base, where('_hlc', '>', last), orderBy('_hlc'), limit(PAGE))
          : query(base, orderBy('_hlc'), limit(PAGE));
        const snap = await getDocs(q);
        if (!snap.size) break;
        const ops: LocalOp[] = [];
        for (const d of snap.docs) {
          const data = { ...(d.data() as Record<string, unknown>) };
          const hlc = String(data['_hlc'] ?? '');
          delete data['_hlc'];
          delete data['_device'];
          if (!hlc) continue;
          ops.push({ hlc, deviceId: String(d.data()['_device'] ?? 'remote'), path: `${col}/${d.id}`, json: JSON.stringify(data), ts: Date.now() });
          if (hlc > last) last = hlc;
        }
        if (ops.length) {
          const res = await this.local.applyRemote(ops);
          total += res.applied;
        }
        if (snap.size < PAGE) break;
      }
      if (last !== cursor) await this.local.setMeta(`cursor:${col}`, last);
    }
    return total;
  }

  /** رفع عمليات الجهاز المستنية لفايربيس (لو رجع شغال) */
  private async flushPending(): Promise<void> {
    const pending = await this.local.pending(200);
    if (!pending.length) return;
    const chunks: typeof pending[] = [];
    for (let i = 0; i < pending.length; i += 300) chunks.push(pending.slice(i, i + 300));
    for (const chunk of chunks) {
      const b = writeBatch(fbDb);
      for (const op of chunk) {
        const [col, ...rest] = op.path.split('/');
        const id = rest.join('/');
        const ref = doc(fbDb, 'stores', this.storeId, col, id);
        if (op.json) {
          const data = JSON.parse(op.json) as Record<string, unknown>;
          // طابع الساعة المنطقية: عليه بنسحب الفروق بعد كده بدل ما نقرأ المجموعة كلها
          data['_hlc'] = op.hlc;
          data['_device'] = op.deviceId;
          b.set(ref, data);
        }
        else b.delete(ref);
      }
      await b.commit();
      await this.local.markSynced(chunk.map((c) => c.seq as number).filter((n) => Number.isFinite(n)));
    }
  }
}
