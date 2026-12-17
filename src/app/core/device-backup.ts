import { Injectable, signal } from '@angular/core';

/**
 * نسخ احتياطي على جهاز العميل نفسه.
 * - وضع «التنزيلات»: بيحمّل ملف JSON في مجلد التنزيلات.
 * - وضع «فولدر مختار»: العميل بيختار فولدر أو هارد خارجي مرة واحدة (File System Access API)،
 *   والنظام بيكتب فيه تلقائي. لو الإذن اتسحب أو الهارد اتفصل بنرجع للتنزيلات تلقائي.
 * الملاحظة المهمة: النسخ التلقائي بيشتغل والنظام مفتوح في تاب — المتصفح مش بيسمح بالكتابة
 * على الجهاز والتطبيق مقفول.
 */

export type DeviceBackupMode = 'downloads' | 'folder';

type Perm = 'granted' | 'prompt' | 'denied';
type DirHandleWithPerms = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<Perm>;
  requestPermission(o: { mode: 'readwrite' }): Promise<Perm>;
};

export interface DeviceBackupSettings {
  enabled: boolean;
  mode: DeviceBackupMode;
  /** كل كام ساعة */
  intervalHours: number;
  /** عدد النسخ اللي تتحفظ في الفولدر (التنزيلات مبنقدرش نمسح منها) */
  keep: number;
}

const LS_SETTINGS = 'eh-device-backup-settings';
const LS_LAST = 'eh-last-device-backup';
const LS_FOLDER = 'eh-device-backup-folder-name';
const IDB_NAME = 'eh-backup-handles';
const IDB_STORE = 'handles';
const HANDLE_KEY = 'dir';
const FILE_PREFIX = 'eh-pharmacy-backup-';
/** ملف واحد بيتكتب فوق نفسه — النسخة اللحظية */
const LIVE_FILE = 'eh-pharmacy-live.json';
const LIVE_KEY = 'live-snapshot';
const LIVE_DEBOUNCE_MS = 7000;

const DEFAULTS: DeviceBackupSettings = { enabled: false, mode: 'downloads', intervalHours: 24, keep: 14 };

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  const out = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}

async function idbDel(key: string): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

@Injectable({ providedIn: 'root' })
export class DeviceBackup {
  readonly settings = signal<DeviceBackupSettings>(this.readSettings());
  readonly lastAt = signal<string>(localStorage.getItem(LS_LAST) ?? '');
  readonly folderName = signal<string>(localStorage.getItem(LS_FOLDER) ?? '');
  readonly state = signal<'idle' | 'running' | 'ok' | 'error'>('idle');
  readonly message = signal<string>('');
  /** آخر نسخة اتحفظت فين بالظبط */
  readonly lastWhere = signal<string>(localStorage.getItem('eh-last-device-backup-where') ?? '');
  /** النسخة اللحظية: بتتحدث لوحدها بعد كل عملية ناجحة */
  readonly liveEnabled = signal<boolean>(localStorage.getItem('eh-live-backup-on') === '1');
  readonly liveAt = signal<string>(localStorage.getItem('eh-live-backup-at') ?? '');
  readonly liveWhere = signal<string>(localStorage.getItem('eh-live-backup-where') ?? '');
  private liveTimer: number | null = null;
  private timer: number | null = null;
  private fallbackNote = '';
  private payload: (() => string) | null = null;

  supported(): boolean {
    return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
  }

  stale(): boolean {
    const at = this.lastAt();
    return !at || Date.now() - Date.parse(at) > 7 * 24 * 3600 * 1000;
  }

  due(): boolean {
    const s = this.settings();
    if (!s.enabled) return false;
    const at = this.lastAt();
    if (!at) return true;
    return Date.now() - Date.parse(at) >= s.intervalHours * 3600 * 1000;
  }

  private readSettings(): DeviceBackupSettings {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<DeviceBackupSettings>) } : { ...DEFAULTS };
    } catch {
      return { ...DEFAULTS };
    }
  }

  update(part: Partial<DeviceBackupSettings>): void {
    const next = { ...this.settings(), ...part };
    this.settings.set(next);
    localStorage.setItem(LS_SETTINGS, JSON.stringify(next));
  }

  /** بدء الجدولة: بيتنادى مرة من الشل بعد الدخول */
  start(payload: () => string): void {
    this.payload = payload;
    if (this.timer !== null) return;
    // فحص كل دقيقة: هل معاد النسخة جه؟
    this.timer = window.setInterval(() => {
      if (this.due() && this.payload) void this.runNow('تلقائي');
    }, 60 * 1000);
    // وأول ما يفتح: لو معادها جه بينما النظام كان مقفول
    if (this.due()) void this.runNow('تلقائي عند الفتح');
  }

  /** اختيار فولدر أو هارد خارجي (لازم ضغطة من المستخدم) */
  async pickFolder(): Promise<boolean> {
    if (!this.supported()) {
      this.state.set('error');
      this.message.set('المتصفح ده مش بيدعم اختيار فولدر — استخدم وضع «التنزيلات» أو Chrome/Edge حديث.');
      return false;
    }
    try {
      const picker = (window as unknown as {
        showDirectoryPicker: (o?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }).showDirectoryPicker;
      const dir = await picker({ mode: 'readwrite' });
      await idbPut(HANDLE_KEY, dir);
      this.folderName.set(dir.name);
      localStorage.setItem(LS_FOLDER, dir.name);
      this.update({ mode: 'folder' });
      this.state.set('ok');
      this.message.set(`اتحفظ الفولدر «${dir.name}» — النسخ هتتكتب فيه تلقائي.`);
      return true;
    } catch (e) {
      const err = e as { name?: string; message?: string };
      if (err?.name === 'AbortError') return false; // المستخدم قفل النافذة
      this.state.set('error');
      const raw = err?.message ?? '';
      this.message.set(
        /user gesture/i.test(raw)
          ? 'لازم تضغط زرار «اختار فولدر / هارد خارجي» بنفسك عشان المتصفح يفتح نافذة اختيار المكان.'
          : 'مش قادر أستخدم الفولدر ده: ' + (raw || 'خطأ غير معروف'),
      );
      return false;
    }
  }

  async forgetFolder(): Promise<void> {
    await idbDel(HANDLE_KEY);
    localStorage.removeItem(LS_FOLDER);
    this.folderName.set('');
    this.update({ mode: 'downloads' });
  }

  /** حالة الإذن على الفولدر: granted / prompt / denied / missing */
  async folderPermission(): Promise<'granted' | 'prompt' | 'denied' | 'missing'> {
    const dir = await idbGet<DirHandleWithPerms>(HANDLE_KEY);
    if (!dir) return 'missing';
    try {
      const perm = await dir.queryPermission({ mode: 'readwrite' });
      return perm as 'granted' | 'prompt' | 'denied';
    } catch {
      return 'denied';
    }
  }

  /** طلب إذن جديد — لازم ضغطة من المستخدم */
  async reallowFolder(): Promise<boolean> {
    const dir = await idbGet<DirHandleWithPerms>(HANDLE_KEY);
    if (!dir) return false;
    try {
      const perm = await dir.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        this.state.set('ok');
        this.message.set('رجعت الكتابة على الفولدر شغالة.');
        return true;
      }
      this.state.set('error');
      this.message.set('المتصفح رفض الإذن — النسخ هتنزل في مجلد التنزيلات لحد ما تسمح.');
      return false;
    } catch {
      this.state.set('error');
      this.message.set('تعذّر طلب الإذن — النسخ هتنزل في مجلد التنزيلات.');
      return false;
    }
  }

  fileName(d = new Date()): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${FILE_PREFIX}${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}.json`;
  }

  /** تنفيذ نسخة على الجهاز دلوقتي */
  async runNow(reason = 'يدوي'): Promise<boolean> {
    if (!this.payload) return false;
    if (this.state() === 'running') return false;
    this.state.set('running');
    this.message.set('بجهّز النسخة…');
    const text = this.payload();
    const name = this.fileName();
    const s = this.settings();

    // 1) فولدر مختار
    if (s.mode === 'folder') {
      const dir = await idbGet<DirHandleWithPerms>(HANDLE_KEY);
      if (!dir) {
        this.fallbackNote = 'الفولدر المختار مش موجود على الجهاز';
      } else {
        try {
          let perm = await dir.queryPermission({ mode: 'readwrite' });
          if (perm === 'prompt') perm = await dir.requestPermission({ mode: 'readwrite' });
          if (perm !== 'granted') throw new Error('الإذن على الفولدر مش ممنوح');
          const fh = await dir.getFileHandle(name, { create: true });
          const w = await fh.createWritable();
          await w.write(new Blob([text], { type: 'application/json' }));
          await w.close();
          await this.rotate(dir, s.keep);
          this.markSaved(`الفولدر «${dir.name}»`, reason);
          return true;
        } catch (e) {
          const err = e as { name?: string; message?: string };
          const why = err?.name === 'NotFoundError'
            ? 'الهارد أو الفولدر مش موصول'
            : (err?.message ?? 'تعذّرت الكتابة على الفولدر');
          this.fallbackNote = `${why} — نزّلت النسخة في مجلد التنزيلات بدلًا منه. مفيش نسخة ضاعت.`;
          this.state.set('error');
          // بنكمل للتنزيلات كخطة بديلة
        }
      }
    }

    // 2) التنزيلات (الوضع الافتراضي أو الخطة البديلة)
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.markSaved('مجلد التنزيلات', reason);
      if (this.fallbackNote) {
        this.message.set(`${this.fallbackNote} (اتحفظت ${reason} في مجلد التنزيلات.)`);
        this.state.set('error');
        this.fallbackNote = '';
      }
      return true;
    } catch (e) {
      this.state.set('error');
      this.message.set('فشل تنزيل النسخة على الجهاز: ' + ((e as Error)?.message ?? 'خطأ'));
      return false;
    }
  }

  private markSaved(where: string, reason: string): void {
    const at = new Date().toISOString();
    this.lastAt.set(at);
    this.lastWhere.set(where);
    localStorage.setItem(LS_LAST, at);
    localStorage.setItem('eh-last-device-backup-where', where);
    this.state.set('ok');
    this.message.set(`اتحفظت نسخة (${reason}) في ${where}.`);
  }

  /** تشغيل/إيقاف التحديث اللحظي */
  setLive(on: boolean): void {
    this.liveEnabled.set(on);
    localStorage.setItem('eh-live-backup-on', on ? '1' : '0');
    if (on) void this.writeLive();
  }

  /**
   * بعد كل عملية ناجحة: بنجمّع شوية ثواني (عشان العمليات المتتابعة ما تعملش كتابة لكل واحدة)
   * وبعدها بنكتب النسخة اللحظية — في ذاكرة المتصفح دايمًا، وفي الفولدر لو مختار.
   */
  scheduleLive(): void {
    if (!this.liveEnabled() || !this.payload) return;
    if (this.liveTimer !== null) window.clearTimeout(this.liveTimer);
    this.liveTimer = window.setTimeout(() => { this.liveTimer = null; void this.writeLive(); }, LIVE_DEBOUNCE_MS);
  }

  async writeLive(): Promise<boolean> {
    if (!this.payload) return false;
    const text = this.payload();
    const at = new Date().toISOString();
    // 1) نسخة على الجهاز جوه قاعدة المتصفح — متاحة حتى لو الفولدر مش موصول
    try { await idbPut(LIVE_KEY, { at, bytes: text.length, payload: text }); } catch { /* بنكمل على الفولدر */ }
    // 2) الفولدر المختار: ملف واحد بيتكتب فوق نفسه
    let where = 'ذاكرة المتصفح';
    if (this.settings().mode === 'folder') {
      const dir = await idbGet<DirHandleWithPerms>(HANDLE_KEY);
      if (dir) {
        try {
          let perm = await dir.queryPermission({ mode: 'readwrite' });
          if (perm === 'prompt') perm = await dir.requestPermission({ mode: 'readwrite' });
          if (perm === 'granted') {
            const fh = await dir.getFileHandle(LIVE_FILE, { create: true });
            const w = await fh.createWritable();
            await w.write(new Blob([text], { type: 'application/json' }));
            await w.close();
            where = `الفولدر «${dir.name}»`;
          }
        } catch { /* الفولدر مش متاح دلوقتي — نسخة المتصفح موجودة */ }
      }
    }
    this.liveAt.set(at);
    this.liveWhere.set(where);
    localStorage.setItem('eh-live-backup-at', at);
    localStorage.setItem('eh-live-backup-where', where);
    return true;
  }

  /** آخر نسخة لحظية محفوظة على الجهاز */
  async liveSnapshot(): Promise<{ at: string; payload: string } | null> {
    try { return await idbGet<{ at: string; payload: string }>(LIVE_KEY); } catch { return null; }
  }

  /** تدوير النسخ القديمة في الفولدر المختار بس (التنزيلات مش بنقدر نمسح منها) */
  private async rotate(dir: DirHandleWithPerms, keep: number): Promise<void> {
    const names: string[] = [];
    const anyDir = dir as unknown as { values?: () => AsyncIterableIterator<FileSystemHandle> };
    if (typeof anyDir.values !== 'function') return;
    for await (const entry of anyDir.values()) {
      if (entry.kind === 'file' && entry.name.startsWith(FILE_PREFIX) && entry.name.endsWith('.json')) {
        names.push(entry.name);
      }
    }
    names.sort();
    const extra = names.length - Math.max(1, keep);
    for (let i = 0; i < extra; i++) {
      try { await dir.removeEntry(names[i]); } catch { /* مفيش مشكلة لو فشل مسح واحد */ }
    }
  }
}
