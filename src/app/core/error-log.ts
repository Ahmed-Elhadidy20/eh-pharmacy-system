import { ErrorHandler } from '@angular/core';

/**
 * سجل أخطاء محلي بالكامل — من غير أي خدمة مدفوعة.
 * بيحتفظ بآخر 60 خطأ على جهاز الصيدلية (localStorage) عشان لو حصلت مشكلة
 * نقدر نشوفها بعدين بدل ما تضيع.
 */

export interface LoggedError {
  id: string;
  at: string;
  kind: 'error' | 'promise' | 'http' | 'manual';
  message: string;
  stack?: string;
  url: string;
  user?: string;
  role?: string;
  build?: string;
}

const KEY = 'eh-error-log';
const MAX = 60;

function readRaw(): LoggedError[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as LoggedError[]) : [];
  } catch {
    return [];
  }
}

function writeRaw(list: LoggedError[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* لو التخزين اتملى، مش بنعطّل النظام عشان كده */
  }
}

function text(err: unknown): string {
  if (err === null || err === undefined) return 'خطأ غير معروف';
  if (typeof err === 'string') return err;
  const e = err as { message?: string; name?: string };
  if (e.message) return e.name ? `${e.name}: ${e.message}` : e.message;
  try {
    return JSON.stringify(err).slice(0, 400);
  } catch {
    return String(err);
  }
}

export function logError(err: unknown, kind: LoggedError['kind'] = 'error', who?: { user?: string; role?: string }): LoggedError {
  const e = err as { stack?: string };
  const item: LoggedError = {
    id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    kind,
    message: text(err).slice(0, 600),
    stack: typeof e?.stack === 'string' ? e.stack.slice(0, 1600) : undefined,
    url: typeof location !== 'undefined' ? location.pathname + location.search : '',
    user: who?.user,
    role: who?.role,
    build: typeof document !== 'undefined' ? document.documentElement.dataset['build'] : undefined,
  };
  const list = readRaw();
  // منع تكرار نفس الخطأ في نفس الدقيقة (زي خطأ شبكة متكرر)
  const dup = list.find(x => x.message === item.message && Math.abs(new Date(x.at).getTime() - Date.now()) < 60000);
  if (dup) return dup;
  list.unshift(item);
  writeRaw(list);
  return item;
}

export function readErrors(): LoggedError[] {
  return readRaw();
}

export function errorCount(): number {
  return readRaw().length;
}

export function clearErrors(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** نص جاهز للنسخ أو الإرسال للدعم */
export function errorsText(): string {
  const list = readRaw();
  if (!list.length) return 'مفيش أخطاء مسجلة.';
  return list
    .map((e, i) => `${i + 1}) ${new Date(e.at).toLocaleString('ar-EG')} — [${e.kind}] ${e.message}\n   صفحة: ${e.url || '—'}${e.user ? ` · مستخدم: ${e.user}` : ''}${e.build ? ` · إصدار: ${e.build}` : ''}${e.stack ? `\n   ${e.stack.split('\n').slice(0, 4).join('\n   ')}` : ''}`)
    .join('\n\n');
}

let installed = false;

/** يسمّع أخطاء المتصفح اللي Angular مش بيلقطها (وعود مرفوضة، سكربتات خارجية) */
export function installErrorLog(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => logError(e.reason, 'promise'));
  window.addEventListener('error', (e: ErrorEvent) => {
    // أخطاء تحميل الملفات بعد نشر إصدار جديد بتتحل بتحديث الصفحة — مش عايزين نزعّق المستخدم بيها
    if (/dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(String(e.message ?? ''))) return;
    logError(e.error ?? e.message, 'error');
  });
}

/** Angular بيبعت هنا أي خطأ في الدورة أو في الـ handlers */
export class AppErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    logError(error, 'error');
    console.error(error);
  }
}
