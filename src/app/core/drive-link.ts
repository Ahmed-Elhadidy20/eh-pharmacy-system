/**
 * ربط جوجل درايف المستقل عن الطبقة المحلية.
 *
 * المشكلة اللي بيحلها: كارت الدرايف في الإعدادات كان بيقرأ حالته من محرك الوضع المحلي،
 * والمحرك ده مش بيشتغل غير بـ?local=1. فعميل في الوضع العادي (Firestore) كان بيشوف
 * «مزامنة جوجل مش متظبطة على النسخة دي» ومفيش زرار ربط.
 *
 * الفكرة: نفس الـDriveClient ونفس ترتيب الفولدرات (EH Systems/<storeId>/{backups,journal,exports})،
 * بس من غير أي اعتماد على IndexedDB. الحالة اللي بتتحفظ محليًا (إيميل الحساب المربوط) بتتخزن
 * في localStorage بمفتاح مربوط بالمتجر، عشان الحالة تفضل صح لو أكتر من متجر فتح على نفس الجهاز.
 *
 * نطاق النسخة: النسخة اللي بترفع هي اللي بيبنيها المتجر من الحالة اللي المستخدم يقدر يقراها
 * (قواعد Firestore هي اللي بتحمي التكلفة، فالكاشير مش هيقدر يبني نسخة فيها تكلفة).
 */

import { signal } from '@angular/core';
import type { DriveFile } from './drive';
import { DriveClient, DRIVE_CONFIG } from './drive';

export type DriveLinkState = 'unconfigured' | 'unlinked' | 'linked' | 'busy' | 'error';

interface Folders {
  tenant: string;
  backups: string;
  journal: string;
  exports: string;
}

export class DriveLink {
  readonly driveState = signal<DriveLinkState>('unconfigured');
  readonly driveEmail = signal('');
  readonly driveError = signal('');
  readonly remoteBackups = signal<DriveFile[]>([]);

  private readonly client: DriveClient;
  private folders: Folders | null = null;

  constructor(readonly storeId: string) {
    // فولدر العميل: EH Systems/<storeId>/… — نفس الشكل اللي الطبقة المحلية بتستخدمه
    this.client = new DriveClient({ ...DRIVE_CONFIG, tenantFolder: storeId });
    // «متصل» مش بتتأكد من الإيميل المحفوظ لوحده: الحالة تبدأ unlinked وrefreshDrive هي اللي
    // تتحقق من جوجل فعليًا (about). الإيميل المحفوظ مجرد تلميح للعرض بعد التحقق.
    this.driveEmail.set(this.read('email'));
    this.driveState.set(this.client.configured ? 'unlinked' : 'unconfigured');
  }

  get configured(): boolean {
    return this.client.configured;
  }

  private key(name: string): string {
    return `eh-drive-${name}:${this.storeId}`;
  }

  private read(name: string): string {
    try {
      return localStorage.getItem(this.key(name)) ?? '';
    } catch {
      return '';
    }
  }

  private save(name: string, value: string): void {
    try {
      if (value) localStorage.setItem(this.key(name), value);
      else localStorage.removeItem(this.key(name));
    } catch {
      /* التخزين مقفول — الحالة هتفضل في الذاكرة للجلسة دي بس */
    }
  }

  private async ensureFolders(): Promise<Folders> {
    this.folders ??= await this.client.tenantFolders();
    return this.folders;
  }

  /** فحص صامت: لو الموافقة محفوظة من قبل، بنقرأ الحساب من غير أي شاشة */
  async refreshDrive(): Promise<void> {
    if (!this.client.configured) {
      this.driveState.set('unconfigured');
      return;
    }
    const saved = this.read('email');
    try {
      const user = await this.client.about();
      this.driveEmail.set(user.email || saved);
      this.save('email', user.email || saved);
      this.driveState.set('linked');
      await this.loadRemote();
    } catch {
      // فشل التحقق (شبكة/توكن): ما بنقولش «متصل» بناءً على الإيميل المحفوظ
      this.driveEmail.set(saved);
      this.driveState.set('error');
      this.driveError.set('مش قادر أتحقق من ربط جوجل دلوقتي — راجع النت');
    }
  }

  /** ربط تفاعلي: شاشة موافقة جوجل مرة واحدة */
  async linkDrive(): Promise<void> {
    if (!this.client.configured) {
      this.driveState.set('unconfigured');
      this.driveError.set('درايف مش متظبط على النظام ده (مفيش client id)');
      return;
    }
    this.driveState.set('busy');
    this.driveError.set('');
    try {
      await this.client.requestConsent();
      const user = await this.client.about();
      this.driveEmail.set(user.email);
      this.save('email', user.email);
      this.driveState.set('linked');
      await this.loadRemote();
    } catch (e) {
      this.driveState.set('error');
      this.driveError.set((e as Error)?.message || 'فشل ربط جوجل');
    }
  }

  async unlinkDrive(): Promise<void> {
    this.save('email', '');
    this.driveEmail.set('');
    this.remoteBackups.set([]);
    this.driveState.set('unlinked');
  }

  async loadRemote(): Promise<void> {
    if (!this.client.configured) return;
    try {
      const folders = await this.ensureFolders();
      this.remoteBackups.set(await this.client.listBackups(folders.backups));
    } catch (e) {
      this.driveError.set((e as Error)?.message || 'مش قادر أقرأ نسخ درايف');
    }
  }

  async folderUrl(): Promise<string> {
    const folders = await this.ensureFolders();
    return this.client.folderUrl(folders.backups);
  }

  /** رفع نسخة على درايف المتجر — نفس صيغة النسخة اللي المتجر بيبنيها */
  async backupNow(payload: string): Promise<string> {
    if (!this.client.configured) throw new Error('درايف مش متظبط');
    const folders = await this.ensureFolders();
    const at = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const file = await this.client.uploadText(`eh-pharmacy-backup-${at}.json`, payload, folders.backups);
    this.save('lastBackup', new Date().toISOString());
    await this.loadRemote();
    return file.name;
  }

  async download(fileId: string): Promise<string> {
    return this.client.download(fileId);
  }
}
