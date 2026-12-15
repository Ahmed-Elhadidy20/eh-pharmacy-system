/**
 * قراءة كود التتبع الدوائي (DataMatrix / GS1).
 *
 * الماسح الضوئي بيبعت النص الخام زي ده:
 *   010622100880008417270831102ABC12321SN0001
 *   (01) GTIN · (17) الصلاحية YYMMDD · (10) التشغيلة · (21) الرقم التسلسلي
 *
 * الملف ده بيفك النص لأجزاء، وبيدوّر على الصنف بالباركود أو بالـGTIN،
 * وبيطلع التشغيلة والصلاحية والرقم التسلسلي عشان تتحفظ على الفاتورة.
 * الكاميرا بتقرأ نفس النص عن طريق مكتبة قراءة، والناتج بيتفسّر هنا برضه.
 */

export interface Gs1Code {
  /** النص الخام زي ما جه من الماسح/الكاميرا */
  raw: string;
  /** GTIN أو الباركود (14 رقم عادة) */
  gtin: string;
  /** الصلاحية بصيغة YYYY-MM-DD (فاضية لو مش موجودة) */
  expiry: string;
  /** الصلاحية من التطبيق 17 فقط، من غير تاريخ أفضل استخدام (15). */
  expiryAi17?: string;
  /** رقم التشغيلة */
  batch: string;
  /** الرقم التسلسلي للعلبة */
  serial: string;
}

/** تطبيقات GS1 اللي بنستخدمها: طول ثابت (fixed) أو متغير لآخر النص */
const FIXED_LEN: Record<string, number> = {
  '01': 14, // GTIN
  '17': 6,  // الصلاحية YYMMDD
  '11': 6,  // تاريخ الإنتاج YYMMDD
  '13': 6,  // تاريخ التعبئة YYMMDD
  '15': 6,  // أفضل استخدام قبل
  '30': 0,  // كمية متغيرة — بنقراها للنهاية
};

const GS = '\u001d'; // فاصل المجموعات في GS1

/** YYMMDD → YYYY-MM-DD (بحد أقصى 2099) */
function ymdToIso(v: string): string {
  if (!/^\d{6}$/.test(v)) return '';
  const yy = Number(v.slice(0, 2));
  const mm = Number(v.slice(2, 4));
  const dd = Number(v.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  const year = 2000 + yy;
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * بيفك نص GS1 لأجزاء. بيرجع null لو النص مش فيه (01) خالص،
 * عشان الباركود العادي يفضل يتعامل معاه زي الأول.
 */
export function parseGs1(input: string): Gs1Code | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (!/\d{14}/.test(raw)) return null;

  // الأقواس (01)0622… بتعتبر فواصل بين التطبيقات — بنحوّل كل «(AI)» لفاصل GS
  let text = raw;
  if (/\(\d{2,4}\)/.test(raw)) {
    text = raw.replace(/\s+/g, '').replace(/\((\d{2,4})\)/g, (_m, ai) => GS + ai);
    if (text.startsWith(GS)) text = text.slice(1);
    if (text.endsWith(GS)) text = text.slice(0, -1);
  }
  // النص لازم يبدأ بـ (01)
  if (!/^01\d{14}/.test(text)) {
    const i = text.indexOf('01');
    if (i < 0) return null;
    text = text.slice(i);
  }

  const segments = text.split(GS).filter(Boolean);
  let gtin = '';
  let expiry = '';
  let expiryAi17 = '';
  let batch = '';
  let serial = '';

  const takeVariable = (value: string) => {
    // لو فيه أكثر من تطبيق متغير في نفس المقطع بدون فاصل، منقدرش نفصلهم —
    // بناخد الباقي كله كقيمة واحدة (الأمان أهم من التخمين)
    if (!value) return;
    if (!batch) { batch = value; return; }
    if (!serial) serial = value;
  };

  const readSegment = (seg: string) => {
    let i = 0;
    while (i < seg.length) {
      const ai = seg.slice(i, i + 2);
      const fixed = FIXED_LEN[ai];
      if (fixed && fixed > 0) {
        const value = seg.slice(i + 2, i + 2 + fixed);
        if (value.length < fixed) return;
        if (ai === '01') gtin = value;
        if (ai === '17' || ai === '15') expiry = ymdToIso(value);
        if (ai === '17') expiryAi17 = expiry;
        i += 2 + fixed;
        continue;
      }
      if (ai === '10' || ai === '21' || ai === '30') {
        const value = seg.slice(i + 2);
        if (ai === '10') { if (!batch) batch = value; }
        else if (ai === '21') { if (!serial) serial = value; }
        else takeVariable(value);
        return;
      }
      i++;
    }
  };

  segments.forEach(readSegment);

  if (!gtin && !expiry && !batch && !serial) return null;
  return { raw, gtin, expiry, expiryAi17, batch, serial };
}

/** أرقام بس — للمقارنة بين GTIN (14) والباركود المخزّن (13 أو 12) */
function digitsOnly(v: string): string {
  return String(v ?? '').replace(/\D/g, '');
}

/**
 * بيدوّر على الصنف المطابق لكود GS1.
 * GTIN-14 = صفر + EAN-13 غالبًا، فبنقارن آخر 12-13 رقم.
 */
export function matchByGs1<T extends { barcode: string }>(code: Gs1Code, items: T[]): T | undefined {
  const target = digitsOnly(code.gtin);
  if (!target) return undefined;
  const tail = (v: string) => digitsOnly(v).replace(/^0+/, '');
  const t = tail(target);
  return items.find(it => {
    const b = tail(it.barcode);
    return !!b && (b === t || b.endsWith(t) || t.endsWith(b));
  });
}
