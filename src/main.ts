import { bootstrapApplication } from '@angular/platform-browser';
import { logError } from './app/core/error-log';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));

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
