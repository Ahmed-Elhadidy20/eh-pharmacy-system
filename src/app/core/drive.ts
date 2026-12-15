/**
 * طبقة جوجل درايف: النسخة الاحتياطية + المزامنة بين الأجهزة.
 *
 * - السكوب: drive.file بس (التطبيق بيشوف الملفات اللي هو عملها، مش درايف العميل كله).
 * - من غير سيرفر: موديل التوكن بتاع جوجل (google.accounts.oauth2)، مفيش client secret
 *   ومفيش refresh token. التوكن بيعيش ساعة والتطبيق بيجدده لوحده وهو شغال.
 * - كل عميل (tenant) ليه مشروع جوجل كلاود و client id بتاعه، فمفيش عميل بيستهلك حصة
 *   عميل تاني، ومش محتاجين توثيق جوجل (وضع Testing، حد ١٠٠ مستخدم).
 */

export interface DriveConfig {
  clientId: string;
  /** اسم النظام في فولدر العميل، مثال: "Pharmacy - صيدلية النور" */
  tenantFolder: string;
  /** تشفير النسخة بكلمة سر قبل الرفع (مقفول دلوقتي) */
  encryptBackups?: boolean;
}

export const DRIVE_CONFIG: DriveConfig = {
  /**
   * client id واحد لكل العملاء (مشروع جوجل كلاود بتاعنا، وضع Testing، والعملاء
   * بيتضافوا كـtest users — الحد ١٠٠ مستخدم). كل عميل بيدخل بحساب جوجل بتاعه،
   * فالملفات بتتحط في درايفه هو. لما نعدي ١٠٠ مستخدم نبقى نشوف توثيق جوجل.
   */
  clientId: '768842542411-jbmshsnsb94oidv32ivgelvkbj62ttpb.apps.googleusercontent.com',
  /** اسم النظام + اسم المحل، بيتحدد لكل عميل وقت التركيب */
  tenantFolder: '',
  /** تشفير النسخة على درايف — مقفول بقرار أحمد، ورا flag عشان نفعله بعدين لو حب */
  encryptBackups: false,
};

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_NAME = 'EH Systems';

interface GisToken {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface GisClient {
  requestAccessToken(o: { prompt?: string }): void;
}

interface GisNs {
  accounts: {
    oauth2: {
      initTokenClient(c: {
        client_id: string;
        scope: string;
        callback: (t: GisToken) => void;
        error_callback?: (e: { type?: string }) => void;
      }): GisClient;
      revoke(token: string, done?: () => void): void;
    };
  };
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  parents?: string[];
}

function loadGis(): Promise<GisNs> {
  const w = window as unknown as { google?: GisNs };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      const ns = (window as unknown as { google?: GisNs }).google;
      if (ns) resolve(ns);
      else reject(new Error('GIS مش اتحمل'));
    };
    s.onerror = () => reject(new Error('تعذر تحميل جوجل للتفويض'));
    document.head.appendChild(s);
  });
}

export class DriveClient {
  private token = '';
  private tokenExp = 0;
  constructor(readonly cfg: DriveConfig = DRIVE_CONFIG) {}

  get configured(): boolean {
    return !!this.cfg.clientId && !!this.cfg.tenantFolder;
  }

  /** توكن صالح؛ لو محتاج تفاعل من المستخدم بيرجع رفض بدل ما يفتح نافذة من نفسه */
  private async accessToken(interactive = false): Promise<string> {
    if (this.token && Date.now() < this.tokenExp - 60000) return this.token;
    const gis = await loadGis();
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const done = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); fn(); };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const c = gis.accounts.oauth2.initTokenClient({
        client_id: this.cfg.clientId,
        scope: SCOPE,
        callback: (t: GisToken) => {
          if (t.error || !t.access_token) {
            done(() => reject(new Error(t.error || 'مفيش توكن')));
            return;
          }
          this.token = t.access_token;
          this.tokenExp = Date.now() + (t.expires_in ?? 3600) * 1000;
          done(() => resolve(t.access_token as string));
        },
        // من غير الحتة دي: لو المستخدم قفل نافذة جوجل أو رفض، الوعد ما بيتحلش أبدًا
        // والكارت يفضل واقف على «بيتم الربط…» للأبد
        error_callback: (e: { type?: string }) => {
          const t = e?.type ?? '';
          done(() => reject(new Error(t === 'popup_closed' ? 'اتقفلت نافذة جوجل قبل الموافقة' : 'فشل التفويض من جوجل')));
        },
      });
      if (interactive) {
        c.requestAccessToken({ prompt: 'consent' });
        // سقف زمني للنافذة التفاعلية كمان، عشان مفيش انتظار لا نهائي
        timer = setTimeout(() => done(() => reject(new Error('مفيش رد من جوجل — جرّب تاني'))), 180000);
      } else {
        // محاولة صامتة: لو المستخدم وافق قبل كده بترجع توكن من غير شاشة
        c.requestAccessToken({ prompt: '' });
        timer = setTimeout(() => done(() => reject(new Error('التفويض محتاج تدخل من المستخدم'))), 8000);
      }
    });
  }

  /** شاشة موافقة جوجل (مرة واحدة) — بترجع توكن صالح */
  async requestConsent(): Promise<string> {
    return this.accessToken(true);
  }

  private async call(path: string, init: RequestInit = {}, interactive = false): Promise<Response> {
    const token = await this.accessToken(interactive);
    const headers = new Headers(init.headers ?? {});
    headers.set('authorization', `Bearer ${token}`);
    return fetch(path, { ...init, headers });
  }

  async list(q: string): Promise<DriveFile[]> {
    const url = `${API}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('files(id,name,mimeType,modifiedTime,size,parents)')}&pageSize=100`;
    const res = await this.call(url);
    if (!res.ok) throw new Error(`list ${res.status}`);
    const body = (await res.json()) as { files?: DriveFile[] };
    return body.files ?? [];
  }

  async ensureFolder(name: string, parentId?: string): Promise<string> {
    const safe = name.replace(/'/g, "\\'");
    const q = parentId
      ? `name='${safe}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parentId}' in parents`
      : `name='${safe}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'root' in parents`;
    const found = await this.list(q);
    if (found.length) return found[0].id;
    const res = await this.call(`${API}/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    if (!res.ok) throw new Error(`mkdir ${res.status}`);
    return ((await res.json()) as DriveFile).id;
  }

  /** فولدر العميل: EH Systems / <tenant> / {backups,journal,exports} */
  async tenantFolders(): Promise<{ tenant: string; backups: string; journal: string; exports: string }> {
    const root = await this.ensureFolder(ROOT_NAME);
    const tenant = await this.ensureFolder(this.cfg.tenantFolder, root);
    const backups = await this.ensureFolder('backups', tenant);
    const journal = await this.ensureFolder('journal', tenant);
    const exports = await this.ensureFolder('exports', tenant);
    return { tenant, backups, journal, exports };
  }

  /** رفع ملف نصي جديد (نسخة احتياطية) */
  async uploadText(name: string, text: string, parentId: string, mime = 'application/json'): Promise<DriveFile> {
    const boundary = 'eh' + Math.random().toString(36).slice(2);
    const body =
      `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: [parentId] }) +
      `\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n` +
      text +
      `\r\n--${boundary}--`;
    const res = await this.call(`${UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime,size`, {
      method: 'POST',
      headers: { 'content-type': `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!res.ok) throw new Error(`upload ${res.status}`);
    return (await res.json()) as DriveFile;
  }

  /** تحديث محتوى ملف موجود (سجل عمليات الجهاز) */
  async updateText(fileId: string, text: string, mime = 'application/x-ndjson'): Promise<void> {
    const res = await this.call(`${UPLOAD}/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'content-type': mime },
      body: text,
    });
    if (!res.ok) throw new Error(`update ${res.status}`);
  }

  /** صاحب الحساب المربوط (الاسم والإيميل) */
  async about(): Promise<{ email: string; name: string }> {
    const res = await this.call(`${API}/about?fields=user(displayName,emailAddress)`);
    if (!res.ok) throw new Error(`about ${res.status}`);
    const body = (await res.json()) as { user?: { displayName?: string; emailAddress?: string } };
    return { email: body.user?.emailAddress ?? '', name: body.user?.displayName ?? '' };
  }

  /** آخر النسخ في فولدر النسخ، الأحدث الأول */
  async listBackups(folderId: string, limit = 20): Promise<DriveFile[]> {
    const files = await this.list(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
    return files.sort((a, b) => (b.name > a.name ? 1 : -1)).slice(0, limit);
  }

  async deleteFile(fileId: string): Promise<void> {
    const res = await this.call(`${API}/files/${fileId}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`delete ${res.status}`);
  }

  /** لينك الفولدر اللي بيفتح في درايف العميل */
  folderUrl(folderId: string): string {
    return `https://drive.google.com/drive/folders/${folderId}`;
  }

  async download(fileId: string): Promise<string> {
    const res = await this.call(`${API}/files/${fileId}?alt=media`);
    if (!res.ok) throw new Error(`download ${res.status}`);
    return res.text();
  }

  /** ملف ثابت بالاسم في فولدر: بترجع الموجود أو بتنشئه */
  async findOrCreate(name: string, parentId: string, mime: string): Promise<DriveFile> {
    const safe = name.replace(/'/g, "\\'");
    const found = await this.list(`name='${safe}' and trashed=false and '${parentId}' in parents`);
    if (found.length) return found[0];
    const res = await this.call(`${API}/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, mimeType: mime, parents: [parentId] }),
    });
    if (!res.ok) throw new Error(`create ${res.status}`);
    return (await res.json()) as DriveFile;
  }
}
