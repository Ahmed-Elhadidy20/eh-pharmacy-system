/**
 * محرك الوضع المحلي — كل منطق "البيانات على الجهاز" في ملف واحد.
 *
 * store.ts ما بيعرفش عن IndexedDB ولا درايف ولا فايربيس أي تفاصيل: بيسأل المحرك
 * (hydrate / write / backup) وبس. ده بيخلي اللمس في الملفات المشتركة أربع فروع صغيرة.
 *
 * قاعدة الأمان: المحرك ده ما بيشتغلش أبدًا جوه جلسة ديمو — الديمو مسار منفصل
 * وممنوع عليه درايف وفايربيس وبيانات عميل.
 */

import { signal } from '@angular/core';
import { LocalDb } from './local-db';
import { LocalSync } from './local-sync';
import { FirebaseBridge } from './firebase-bridge';
import { DriveClient } from './drive';
import { BackupMeta, DbState, Settings } from './models';

export interface EngineHooks {
  storeId: string;
  deviceId: string;
  /** مفتاح الحالة في DbState → اسم المجموعة */
  collections: Record<string, string>;
  settingsDoc: string;
  seed: () => DbState;
  snapshotMaps: (st: DbState) => Record<string, Map<string, string>>;
  settingsJson: (st: DbState) => string;
  /** المتجر بيستقبل حالة كاملة جاهزة ويعرضها */
  applyState: (st: DbState) => void;
}

export class LocalEngine {
  readonly pending = signal(0);
  readonly conflicts = signal(0);

  private constructor(
    readonly db: LocalDb,
    readonly sync: LocalSync,
    readonly bridge: FirebaseBridge,
    private hooks: EngineHooks,
  ) {}

  static async open(h: EngineHooks): Promise<LocalEngine> {
    const db = await LocalDb.open(h.storeId, h.deviceId);
    let engine: LocalEngine | null = null;
    const sync = new LocalSync(db, new DriveClient(), () => {
      void engine?.refresh();
    });
    const bridge = new FirebaseBridge(db, h.storeId);
    engine = new LocalEngine(db, sync, bridge, h);
    sync.start(60000);
    bridge.start();
    return engine;
  }

  /** إعادة القراءة من الجهاز + تحديث العدادات (بتتنادى بعد أي مزامنة) */
  async refresh(): Promise<void> {
    await this.hydrate();
    await this.counters();
  }

  private async counters(): Promise<void> {
    this.pending.set(await this.db.countPending());
    this.conflicts.set(await this.db.conflictCount());
  }

  /** تحويل حالة كاملة لعمليات كتابة (الزرع أول مرة) */
  private opsFor(st: DbState): Array<{ path: string; data?: Record<string, unknown> }> {
    const target = this.hooks.snapshotMaps(st);
    const ops: Array<{ path: string; data?: Record<string, unknown> }> = [];
    for (const [col, map] of Object.entries(target)) {
      if (col === 'users') continue;
      for (const [id, json] of map) ops.push({ path: `${col}/${id}`, data: JSON.parse(json) as Record<string, unknown> });
    }
    ops.push({ path: `settings/${this.hooks.settingsDoc}`, data: JSON.parse(this.hooks.settingsJson(st)) as Record<string, unknown> });
    return ops;
  }

  /** بناء الحالة من IndexedDB ودفعها للمتجر */
  async hydrate(): Promise<void> {
    let byCol = await this.db.docsByCollection();
    if (!Object.keys(byCol).length) {
      const fresh = this.hooks.seed();
      await this.db.write(this.opsFor(fresh));
      byCol = await this.db.docsByCollection();
    }
    const next: Record<string, unknown[]> = {};
    for (const [key, col] of Object.entries(this.hooks.collections)) next[key] = byCol[col] ?? [];
    const main = (byCol['settings'] ?? []).find((r) => r['id'] === this.hooks.settingsDoc);
    const fallback = this.hooks.seed();
    const st = {
      ...(next as unknown as DbState),
      settings: (main?.['settings'] as Settings | undefined) ?? fallback.settings,
      invoiceSeq: (main?.['invoiceSeq'] as number | undefined) ?? fallback.invoiceSeq,
      seededAt: (main?.['seededAt'] as string | undefined) ?? fallback.seededAt,
      version: (main?.['version'] as number | undefined) ?? fallback.version,
    } as DbState;
    this.hooks.applyState(st);
    await this.counters();
  }

  /** كتابة محلية (بترجع فورًا؛ الرفع على درايف/فايربيس مسؤولية المزامنة) */
  write(ops: Array<{ path: string; data?: Record<string, unknown> }>, onError: (msg: string) => void): void {
    void this.db
      .write(ops)
      .then(() => this.counters())
      .catch((e: unknown) => onError((e as Error)?.message || 'فشل الحفظ على الجهاز'));
  }

  /** نسخة احتياطية: على الجهاز وترفع على درايف العميل لو متظبط */
  async backup(payload: string, userName: string, userId: string, reason: string, counts: Record<string, number>): Promise<BackupMeta> {
    const at = new Date().toISOString();
    const id = 'bk-' + at.replace(/[-:T.]/g, '').slice(0, 14);
    const meta: BackupMeta = { id, at, by: userName, userId, reason, parts: 1, sizeBytes: payload.length, counts };
    await this.db.setMeta(`backup:${id}`, payload);
    await this.db.setMeta('lastBackup', at);
    try {
      await this.sync.backupNow(payload);
    } catch {
      /* درايف مش متظبط — النسخة اتحفظت على الجهاز على الأقل */
    }
    return meta;
  }

  stop(): void {
    this.sync.stop();
    this.bridge.stop();
  }
}
