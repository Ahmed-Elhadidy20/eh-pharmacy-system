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
import type { DriveFile } from './drive';
import { FirebaseBridge } from './firebase-bridge';
import { DriveClient, DRIVE_CONFIG } from './drive';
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

export type DriveState = 'unconfigured' | 'unlinked' | 'linked' | 'busy' | 'error';

export class LocalEngine {
  readonly pending = signal(0);
  readonly conflicts = signal(0);

  // ---------- ربط جوجل درايف ----------
  readonly driveState = signal<DriveState>('unconfigured');
  readonly driveEmail = signal('');
  readonly driveError = signal('');
  readonly remoteBackups = signal<DriveFile[]>([]);

  private constructor(
    readonly db: LocalDb,
    readonly sync: LocalSync,
    readonly bridge: FirebaseBridge,
    private hooks: EngineHooks,
  ) {}

  static async open(h: EngineHooks): Promise<LocalEngine> {
    const db = await LocalDb.open(h.storeId, h.deviceId);
    let engine: LocalEngine | null = null;
    // فولدر العميل في درايفه: EH Systems/<storeId>/{backups,journal,exports}
    const drive = new DriveClient({ ...DRIVE_CONFIG, tenantFolder: h.storeId });
    const sync = new LocalSync(db, drive, () => {
      void engine?.refresh();
    });
    const bridge = new FirebaseBridge(db, h.storeId);
    engine = new LocalEngine(db, sync, bridge, h);
    // الحالة المبدئية: متاح للربط لو فيه client id، من غير ما نستنى الشبكة
    engine.driveState.set(sync.client.configured ? 'unlinked' : 'unconfigured');
    sync.start(60000);
    bridge.start();
    void engine.refreshDrive();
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

  // ---------- درايف: ربط / نسخ / استرجاع ----------

  /** فحص صامت: لو المستخدم وافق قبل كده بنربط من غير أي شاشة */
  async refreshDrive(): Promise<void> {
    const client = this.sync.client;
    if (!client.configured) {
      this.driveState.set('unconfigured');
      return;
    }
    const saved = await this.db.meta('drive:email');
    try {
      const user = await client.about();
      this.driveEmail.set(user.email || saved);
      await this.db.setMeta('drive:email', user.email || saved);
      this.driveState.set('linked');
      await this.loadRemote();
    } catch {
      this.driveState.set(saved ? 'linked' : 'unlinked');
      this.driveEmail.set(saved);
    }
  }

  /** ربط تفاعلي: بيفتح شاشة موافقة جوجل مرة واحدة */
  async linkDrive(): Promise<void> {
    const client = this.sync.client;
    if (!client.configured) {
      this.driveState.set('unconfigured');
      this.driveError.set('درايف مش متظبط على النظام ده (مفيش client id)');
      return;
    }
    this.driveState.set('busy');
    this.driveError.set('');
    try {
      await client.requestConsent();
      const user = await client.about();
      this.driveEmail.set(user.email);
      await this.db.setMeta('drive:email', user.email);
      await this.db.setMeta('drive:name', user.name);
      this.driveState.set('linked');
      await this.loadRemote();
    } catch (e) {
      this.driveState.set('error');
      this.driveError.set((e as Error)?.message || 'فشل ربط جوجل');
    }
  }

  async unlinkDrive(): Promise<void> {
    await this.db.setMeta('drive:email', '');
    this.driveEmail.set('');
    this.remoteBackups.set([]);
    this.driveState.set('unlinked');
  }

  async loadRemote(): Promise<void> {
    const client = this.sync.client;
    if (!client.configured) return;
    try {
      const folders = await this.sync.ensureFolders();
      this.remoteBackups.set(await client.listBackups(folders.backups));
    } catch (e) {
      this.driveError.set((e as Error)?.message || 'مش قادر أقرأ نسخ درايف');
    }
  }

  /** لينك فولدر النسخ في درايف العميل */
  async folderUrl(): Promise<string> {
    const folders = await this.sync.ensureFolders();
    return this.sync.client.folderUrl(folders.backups);
  }

  /** استرجاع نسخة من درايف: تنزيل ثم استبدال البيانات المحلية كلها */
  async restoreRemote(fileId: string): Promise<{ items: number; sales: number }> {
    const text = await this.sync.client.download(fileId);
    const payload = JSON.parse(text) as Record<string, unknown>;
    const docs: Array<{ path: string; data: Record<string, unknown> }> = [];
    for (const [key, col] of Object.entries(this.hooks.collections)) {
      const rows = (payload[key] ?? []) as Array<Record<string, unknown>>;
      for (const row of rows) {
        if (row && typeof row['id'] === 'string') docs.push({ path: `${col}/${row['id']}`, data: row });
      }
    }
    const settingsDoc = {
      settings: payload['settings'],
      invoiceSeq: payload['invoiceSeq'],
      seededAt: payload['seededAt'],
      version: payload['version'],
    } as Record<string, unknown>;
    docs.push({ path: `settings/${this.hooks.settingsDoc}`, data: settingsDoc });
    await this.db.replaceAll(docs);
    await this.refresh();
    return {
      items: ((payload['items'] ?? []) as unknown[]).length,
      sales: ((payload['sales'] ?? []) as unknown[]).length,
    };
  }

  stop(): void {
    this.sync.stop();
    this.bridge.stop();
  }
}
