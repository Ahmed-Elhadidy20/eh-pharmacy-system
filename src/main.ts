import { bootstrapApplication } from '@angular/platform-browser';
import { logError } from './app/core/error-log';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));

// ---------- تشغيل أوفلاين (PWA) ----------
// الـ Service Worker بيخزّن ملفات النظام عشان يفتح من غير نت.
// بيشتغل على HTTPS بس، وبيحدّث نفسه لما النت يرجع.
const SW_OK = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
if ('serviceWorker' in navigator && SW_OK) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(async () => {
      // نتأكد إن كل ملفات الشاشات اتخزنت، ونطلب تسخين الكاش لو ناقص
      const reg = await navigator.serviceWorker.ready;
      const ask = (msg: string) => new Promise<{ need?: number; cached?: number; warmed?: number } | null>((resolve) => {
        const ch = new MessageChannel();
        const t = setTimeout(() => resolve(null), 4000);
        ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data); };
        reg.active?.postMessage(msg, [ch.port2]);
      });
      for (let i = 0; i < 4; i++) {
        const st = await ask('STATUS');
        if (!st || !st.need) return;
        if ((st.cached ?? 0) >= (st.need ?? 0)) {
          localStorage.setItem('eh-offline-warmed', BUILD_TAG_OFFLINE);
          return;
        }
        await ask('WARM');
        await new Promise(r => setTimeout(r, 2500));
      }
    }).catch(() => { /* مش مشكلة — النظام بيفتح عادي أونلاين */ });
  });
}

const BUILD_TAG_OFFLINE = '20261215-0224';

// ---------- تحديث الـ Service Worker ----------
// الـSW الجديد بياخد المكان فورًا (skipWaiting + clients.claim) ويمسح كاش النسخة القديمة،
// وبعدين بيبعت EH_SW_UPDATED لكل تاب مفتوح. هنا بنعمل تحديث للصفحة مرة واحدة بس لكل إصدار،
// ومحفوظ في sessionStorage عشان مايتكررش ويعمل loop.
const SW_SEEN_KEY = 'eh-sw-seen-version';
const SW_PENDING_KEY = 'eh-sw-pending-version';
let swReloading = false;

function swReload(version: string): void {
  if (swReloading || sessionStorage.getItem(SW_SEEN_KEY) === version) return;
  // لو المستخدم في نص كتابة (فاتورة مفتوحة) بنأجّلها لحد ما يسيب الحقل
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
    sessionStorage.setItem(SW_PENDING_KEY, version);
    return;
  }
  sessionStorage.setItem(SW_SEEN_KEY, version);
  swReloading = true;
  location.reload();
}

function swFlushPending(): void {
  const pending = sessionStorage.getItem(SW_PENDING_KEY);
  if (!pending) return;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  sessionStorage.removeItem(SW_PENDING_KEY);
  swReload(pending);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string; version?: string } | null;
    if (data && data.type === 'EH_SW_UPDATED' && data.version) swReload(data.version);
  });
  document.addEventListener('focusout', () => setTimeout(swFlushPending, 300));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') swFlushPending();
  });
}


// ---------- متابعة الإصدار ----------
// الصيدلية بتسيب التاب مفتوح اليوم كله. لما ننشر إصدار جديد، التاب القديم بيحاول
// يحمّل ملفات مش موجودة تاني فيقع على "Failed to fetch dynamically imported module".
// هنا بنقارن إصدار الصفحة المفتوحة بالإصدار اللي على السيرفر، ولو اتغير بنحدّث الصفحة
// مرة واحدة بعد ما نطمن المستخدم إنه مش في نص عملية.
const BUILD_TAG = '20261213-2132';
document.documentElement.dataset['build'] = BUILD_TAG;

const VERSION_KEY = 'eh-app-version';
const RELOAD_FLAG = 'eh-app-reloaded-for';

function currentBundle(): string {
  const scripts = Array.from(document.querySelectorAll('script[src]')) as HTMLScriptElement[];
  const main = scripts.map(s => s.getAttribute('src') ?? '').find(s => /main-[\w-]+\.js/.test(s));
  return main ?? '';
}

async function serverBundle(): Promise<string> {
  const res = await fetch('/index.html?ts=' + Date.now(), { cache: 'no-store' });
  const html = await res.text();
  const m = html.match(/main-[\w-]+\.js/);
  return m ? m[0] : '';
}

function applyUpdate(): void {
  sessionStorage.setItem(RELOAD_FLAG, '1');
  location.reload();
}

async function checkVersion(): Promise<void> {
  try {
    const local = currentBundle();
    if (!local) return;
    const remote = await serverBundle();
    if (!remote || remote === local) return;
    // لو المستخدم في نص كتابة (فورم مفتوح) بنستنى لحد ما يسيبها
    const typing = document.activeElement;
    if (typing && /^(INPUT|TEXTAREA|SELECT)$/.test(typing.tagName)) {
      sessionStorage.setItem(VERSION_KEY, 'pending');
      return;
    }
    applyUpdate();
  } catch {
    // فحص الإصدار ما ينفعش يعطّل النظام — بنسكت ونعيد المحاولة بعد شوية
  }
}

// أول ما الصفحة تفتح: لو كان فيه تحديث معلّق من مرة فاتت، نكمله
if (sessionStorage.getItem(VERSION_KEY) === 'pending') {
  sessionStorage.removeItem(VERSION_KEY);
  void checkVersion();
}

// فحص دوري + عند الرجوع للتاب
setInterval(() => void checkVersion(), 3 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (sessionStorage.getItem(VERSION_KEY) === 'pending') {
      sessionStorage.removeItem(VERSION_KEY);
      void checkVersion();
    } else {
      void checkVersion();
    }
  }
});

// شبكة أمان: لو حصل خطأ تحميل ملف (إصدار قديم) نحدّث الصفحة مرة واحدة بس
window.addEventListener('unhandledrejection', (e) => {
  const msg = String((e.reason && (e.reason.message || e.reason)) ?? '');
  logError(e.reason, 'promise');
  if (/dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    if (sessionStorage.getItem(RELOAD_FLAG) === '1') {
      sessionStorage.removeItem(RELOAD_FLAG);
      return;
    }
    applyUpdate();
  }
});
window.addEventListener('error', (e) => {
  const msg = String(e.message ?? '');
  if (!/dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(msg)) logError(e.error ?? msg, 'error');
  if (/dynamically imported module|Importing a module script failed/i.test(msg)) {
    if (sessionStorage.getItem(RELOAD_FLAG) === '1') return;
    applyUpdate();
  }
});
