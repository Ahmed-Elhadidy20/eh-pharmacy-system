import { computed, inject, Injectable, signal } from '@angular/core';
import { doc, setDoc } from 'firebase/firestore';
import { Auth } from './auth';
import { fbDb } from './firebase';
import { DRIVE_CONFIG, DriveClient, type DriveFile } from './drive';
import { FLAGS } from './flags';
import { Db } from './store';

export type DriveState = 'unconfigured' | 'unlinked' | 'busy' | 'linked' | 'error';

/** المتجر التجريبي على السيرفر — مش بنعرض له كارت درايف */
const SERVER_DEMO_STORE = 'eh-nour';
const EMAIL_KEY = 'eh-drive-email';

/**
 * نسخ احتياطي على درايف العميل في وضع Firestore-first (مش محتاج الوضع المحلي).
 *
 * - نفس موديل الأمان: Google Identity Services، سكوب drive.file، مفيش client secret
 *   ومفيش refresh token عندنا — التوكن في الذاكرة بس وبيتجدد والنظام مفتوح.
 * - الملفات بتروح: EH Systems / Pharmacy - <اسم المتجر> / backups
 * - الرفع التلقائي بيحصل بعد كل عملية ناجحة (debounce)، واليدوي من زرار في الإعدادات.
 * - الاسترجاع: بيستخدم نفس مسار استعادة نسخة الجهاز (restoreFromSnapshot) بالتحقق الكامل.
 */
@Injectable({ providedIn: 'root' })
export class DriveBackup {
  private db = inject(Db);
  private auth = inject(Auth);

  readonly state = signal<DriveState>('unlinked');
  readonly email = signal<string>(safeGet(EMAIL_KEY) || '');
  readonly error = signal<string>('');
  readonly remote = signal<DriveFile[]>([]);

  /** الكارت يظهر لمتاجر العملاء بس (الديمو eh-nour ما بيتأثرش) */
  readonly visible = computed(() => FLAGS.driveLink && !!this.db.storeId && this.db.storeId !== SERVER_DEMO_STORE);

  private clientRef: DriveClient | null = null;
  private clientTenant = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private uploading = false;
  private folders: { backups: string; tenant: string } | null = null;

  private client(): DriveClient {
    const store = (this.db.settings().storeName || this.db.storeId || '').trim() || 'Store';
    const tenant = `Pharmacy - ${store}`;
    if (!this.clientRef || this.clientTenant !== tenant) {
      this.clientRef = new DriveClient({ ...DRIVE_CONFIG, tenantFolder: tenant });
      this.clientTenant = tenant;
      this.folders = null;
    }
    return this.clientRef;
  }

  /** عند فتح النظام: لو مربوط قبل كده، بنجدد التوكن بصمت ونحدّث قائمة النسخ */
  async init(): Promise<void> {
    if (!this.visible()) return;
    if (!DRIVE_CONFIG.clientId) { this.state.set('unconfigured'); return; }
    if (!this.email() && this.auth.user()?.driveLinked === true) this.email.set('linked');
    if (!this.email()) { this.state.set('unlinked'); return; }
    try {
      const user = await this.client().about();
      this.email.set(user.email || this.email());
      safeSet(EMAIL_KEY, this.email());
      this.state.set('linked');
      void this.refresh();
    } catch {
      // مفيش توكن صامت دلوقتي (المتصفح قافل أو الموافقة انتهت) — يفضل مربوط والزرار بيجدده
      this.state.set(this.email() ? 'linked' : 'unlinked');
    }
  }

  async link(): Promise<void> {
    if (!DRIVE_CONFIG.clientId) { this.state.set('unconfigured'); this.error.set('مزامنة جوجل مش متظبطة على النسخة دي.'); return; }
    this.state.set('busy');
    this.error.set('');
    try {
      await this.client().requestConsent();
      const user = await this.client().about();
      this.email.set(user.email || '');
      safeSet(EMAIL_KEY, this.email());
      void this.saveLinked(true);
      this.state.set('linked');
      await this.refresh();
    } catch (e) {
      this.state.set('error');
      this.error.set((e as Error)?.message || 'فشل ربط جوجل');
      throw e;
    }
  }

  unlink(): void {
    void this.saveLinked(false);
    safeSet(EMAIL_KEY, '');
    this.email.set('');
    this.remote.set([]);
    this.state.set('unlinked');
    this.folders = null;
    this.clientRef = null;
  }

  /**
   * الربط بيتبع الحساب: بنعلّم users/{uid}.driveLinked (القواعد بتسمح للمستخدم
   * يكتب الحقل ده لوحده بس، مش أي صلاحية تانية). لو القواعد لسه قديمة، الكتابة بتفشل
   * بهدوء والربط بيفضل على الجهاز.
   */
  private async saveLinked(value: boolean): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) return;
    try { await setDoc(doc(fbDb, 'users', uid), { driveLinked: value }, { merge: true }); } catch { /* القواعد لسه قديمة */ }
  }

  /** رفع نسخة الآن (نص البيانات الحالي) */
  async uploadNow(payload: string): Promise<DriveFile> {
    if (this.uploading) throw new Error('فيه نسخة بتترفع دلوقتي');
    this.uploading = true;
    try {
      const f = await this.ensureFolders();
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
      const name = `eh-${this.db.storeId || 'store'}-${stamp}.json`;
      const file = await this.client().uploadText(name, payload, f.backups);
      await this.refresh();
      this.state.set('linked');
      this.error.set('');
      return file;
    } catch (e) {
      this.error.set((e as Error)?.message || 'فشل الرفع على درايف');
      this.state.set(this.email() ? 'linked' : 'error');
      throw e;
    } finally {
      this.uploading = false;
    }
  }

  /** رفع تلقائي بعد أي عملية ناجحة — مجمّع كل ١٠ ثواني عشان مايعملش زحمة */
  schedule(payload: string): void {
    if (!this.visible() || !this.email()) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.email()) return;
      this.uploadNow(payload).catch(() => { /* الفشل بيظهر في الكارت، والنسخة على السيرفر موجودة */ });
    }, 10000);
  }

  async refresh(): Promise<void> {
    if (!this.email()) return;
    try {
      const f = await this.ensureFolders();
      this.remote.set(await this.client().listBackups(f.backups));
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error)?.message || 'مش قادر أقرأ نسخ درايف');
    }
  }

  async download(fileId: string): Promise<string> {
    return this.client().download(fileId);
  }

  async folderUrl(): Promise<string> {
    const f = await this.ensureFolders();
    return `https://drive.google.com/drive/folders/${f.tenant}`;
  }

  private async ensureFolders(): Promise<{ backups: string; tenant: string }> {
    if (this.folders) return this.folders;
    const all = await this.client().tenantFolders();
    this.folders = { backups: all.backups, tenant: all.tenant };
    return this.folders;
  }
}

function safeGet(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function safeSet(key: string, value: string): void {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* ignore */ }
}
