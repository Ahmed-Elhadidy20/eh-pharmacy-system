/**
 * محرك المزامنة: كل ٦٠ ثانية بيبعت عمليات الجهاز لملفه في درايف، وبيقرأ
 * ملفات الأجهزة التانية اللي اتغيرت، ويدمجها محليًا.
 *
 * ليه مش لحظي: مفيش سيرفر يبعت إشعار. أقرب حاجة: سؤال كل دقيقة والتطبيق مفتوح،
 * وفورًا لما التطبيق يرجع للواجهة أو أول ما يفتح.
 */

import { signal } from '@angular/core';
import { LocalDb, LocalOp } from './local-db';
import { DriveClient } from './drive';

export type SyncState = 'off' | 'idle' | 'syncing' | 'error' | 'no-config' | 'needs-consent';

const JOURNAL_KEEP = 2000;

export class LocalSync {
  readonly state = signal<SyncState>('off');
  readonly lastAt = signal('');
  readonly lastError = signal('');
  readonly pushedOps = signal(0);
  readonly pulledOps = signal(0);
  readonly conflicts = signal(0);

  private timer: number | null = null;
  private running = false;
  private folders: { tenant: string; backups: string; journal: string; exports: string } | null = null;

  constructor(
    private db: LocalDb,
    private drive: DriveClient,
    /** بيتنادى لما تيجي عمليات جديدة من جهاز تاني، عشان الواجهة تعيد القراءة */
    private onChange: () => void,
  ) {}

  get configured(): boolean {
    return this.drive.configured;
  }

  start(intervalMs = 60000): void {
    this.stop();
    if (!this.configured) {
      this.state.set('no-config');
      return;
    }
    this.state.set('idle');
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void this.tick();
    }, intervalMs);
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisible);
    void this.tick();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    window.removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  private onOnline = (): void => { void this.tick(); };
  private onVisible = (): void => {
    if (document.visibilityState === 'visible') void this.tick();
  };

  /** رفعة كاملة: بعت اللي عندي واسحب اللي عند غيري */
  async tick(interactive = false): Promise<void> {
    if (this.running || !this.configured) return;
    if (!navigator.onLine) {
      this.state.set('idle');
      return;
    }
    this.running = true;
    this.state.set('syncing');
    this.lastError.set('');
    try {
      this.folders ??= await this.drive.tenantFolders();
      const pushed = await this.push(interactive);
      const pulled = await this.pull();
      this.pushedOps.set(pushed);
      this.pulledOps.set(pulled.ops);
      this.conflicts.set(pulled.conflicts);
      this.lastAt.set(new Date().toISOString());
      this.state.set('idle');
      if (pulled.ops) this.onChange();
    } catch (e) {
      const msg = (e as Error)?.message || 'فشل المزامنة';
      this.lastError.set(msg);
      this.state.set(/تدخل من المستخدم|consent|auth/i.test(msg) ? 'needs-consent' : 'error');
    } finally {
      this.running = false;
    }
  }

  /** سجل الجهاز: كل عملياته من غير رفع، آخر JOURNAL_KEEP عملية */
  private async journalText(extra: LocalOp[]): Promise<string> {
    const prev = await this.db.meta('journal');
    const lines = prev ? (JSON.parse(prev) as LocalOp[]) : [];
    const all = lines.concat(extra).slice(-JOURNAL_KEEP);
    await this.db.setMeta('journal', JSON.stringify(all));
    return all.map((o) => JSON.stringify(o)).join('\n');
  }

  private async push(interactive: boolean): Promise<number> {
    const pending = await this.db.pending(500);
    if (!pending.length) return 0;
    const text = await this.journalText(pending);
    const folder = this.folders?.journal;
    if (!folder) throw new Error('فولدر السجل مش متظبط');
    const name = `${this.db.deviceId}.jsonl`;
    const file = await this.drive.findOrCreate(name, folder, 'application/x-ndjson');
    await this.drive.updateText(file.id, text);
    await this.db.markSynced(pending.map((p) => p.seq as number).filter((n) => Number.isFinite(n)));
    if (interactive) this.lastAt.set(new Date().toISOString());
    return pending.length;
  }

  private async pull(): Promise<{ ops: number; conflicts: number }> {
    const folder = this.folders?.journal;
    if (!folder) throw new Error('فولدر السجل مش متظبط');
    const since = (await this.db.meta('lastPull')) || '1970-01-01T00:00:00Z';
    const files = await this.drive.list(`'${folder}' in parents and trashed=false`);
    let ops = 0;
    let conflicts = 0;
    let newest = since;
    for (const f of files) {
      if (f.name === `${this.db.deviceId}.jsonl`) continue;
      if (f.modifiedTime <= since) continue;
      const text = await this.drive.download(f.id);
      const rows: LocalOp[] = text
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as LocalOp);
      const res = await this.db.applyRemote(rows);
      ops += res.applied;
      conflicts += res.conflicts;
      if (f.modifiedTime > newest) newest = f.modifiedTime;
    }
    if (newest !== since) await this.db.setMeta('lastPull', newest);
    return { ops, conflicts };
  }

  /** فولدرات العميل (tenant/backups/journal/exports) — بترجع نفس الفولدرات المحفوظة */
  async ensureFolders(): Promise<{ tenant: string; backups: string; journal: string; exports: string }> {
    this.folders ??= await this.drive.tenantFolders();
    return this.folders;
  }

  /** عميل درايف المستخدم (للربط والقوائم والاسترجاع) */
  get client(): DriveClient {
    return this.drive;
  }

  /** نسخة احتياطية كاملة على درايف */
  async backupNow(snapshot: string): Promise<string> {
    if (!this.configured) throw new Error('درايف مش متظبط');
    this.folders ??= await this.drive.tenantFolders();
    const at = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const file = await this.drive.uploadText(`eh-pharmacy-backup-${at}.json`, snapshot, this.folders.backups);
    await this.db.setMeta('lastBackup', new Date().toISOString());
    return file.name;
  }
}
