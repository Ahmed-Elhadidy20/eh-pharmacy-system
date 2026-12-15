import { DbState } from './models';

/**
 * وضع الديمو: أي حد بيفتح لينك الديمو بياخد النظام كامل ببيانات جاهزة،
 * ويقدر يضيف ويعدّل ويمسح براحته — بس مفيش أي حاجة بتتكتب على السيرفر.
 *
 * كل حاجة بتتحفظ في sessionStorage (جلسة التاب بس):
 * - لو الزائر عمل تحديث للصفحة، شغله لسه موجود.
 * - أول ما يقفل التاب أو يدوس «خروج من الديمو»، البيانات بتتمسح خلاص.
 * مفيش أي كتابة على Firestore في الوضع ده، ومفيش أي حساب حقيقي بيستخدم.
 */

const MODE_KEY = 'eh-demo-mode';
const STATE_KEY = 'eh-demo-state';

/** صيدلية وهمية للديمو — كل الحسابات والبيانات تحتها في الذاكرة بس */
export const DEMO_STORE_ID = 'demo-store';

export interface DemoSnapshot {
  state: DbState;
  dispensing: unknown[];
  plans: unknown[];
  claims: unknown[];
  backups: Array<{ meta: unknown; payload: string }>;
}

function session(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function isDemoSession(): boolean {
  try {
    return session()?.getItem(MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDemoSession(on: boolean): void {
  const s = session();
  if (!s) return;
  try {
    if (on) s.setItem(MODE_KEY, '1');
    else s.removeItem(MODE_KEY);
  } catch {
    /* ignore */
  }
}

/** بينفذ قبل أول شاشة: /demo أو ?demo في أي لينك بيدخل وضع الديمو */
export function enterDemoIfRequested(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const wantsDemo = url.searchParams.get('demo') === '1' || /^\/demo(\/|$)/.test(url.pathname);
  if (!wantsDemo) return;
  setDemoSession(true);
  // بنشيل ?demo من اللينك عشان الريلود ميعملش حاجة غريبة، ونفضل على /demo
  if (url.searchParams.has('demo')) {
    url.searchParams.delete('demo');
    const qs = url.searchParams.toString();
    window.history.replaceState(null, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
  }
}

export function readDemoSnapshot(): DemoSnapshot | null {
  try {
    const raw = session()?.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSnapshot;
    if (!parsed || !parsed.state || !Array.isArray(parsed.state.items)) return null;
    return {
      state: parsed.state,
      dispensing: Array.isArray(parsed.dispensing) ? parsed.dispensing : [],
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
      claims: Array.isArray(parsed.claims) ? parsed.claims : [],
      backups: Array.isArray(parsed.backups) ? parsed.backups : [],
    };
  } catch {
    return null;
  }
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;

/** بنكتب بعد لحظة هدوء عشان السلة والكتابة السريعة ما يبطّئوش الواجهة */
export function writeDemoSnapshot(snap: DemoSnapshot): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try {
      session()?.setItem(STATE_KEY, JSON.stringify(snap));
    } catch {
      /* لو مساحة الجلسة اتملت، الديمو بيكمل في الذاكرة عادي */
    }
  }, 250);
}

export function clearDemoSession(): void {
  const s = session();
  if (!s) return;
  try {
    s.removeItem(STATE_KEY);
    s.removeItem(MODE_KEY);
  } catch {
    /* ignore */
  }
}
