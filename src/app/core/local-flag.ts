/**
 * مفتاح الوضع المحلي.
 * - تشغيل: افتح النظام بـ ?local=1 مرة واحدة (بيتخزن على الجهاز).
 * - إيقاف: ?local=0.
 * الافتراضي مقفول، فالنسخة المنشورة الحالية ما بتتأثرش.
 */
import { isDemoSession } from './demo';

const KEY = 'eh-local-first';

export function localFirstEnabled(): boolean {
  // الديمو مسار منفصل وممنوع عليه درايف/فايربيس/بيانات عميل — الوضع المحلي ما بيتفعّلش جواه
  if (isDemoSession()) return false;
  try {
    const q = new URLSearchParams(location.search).get('local');
    if (q === '1') {
      localStorage.setItem(KEY, '1');
      return true;
    }
    if (q === '0') {
      localStorage.removeItem(KEY);
      return false;
    }
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
