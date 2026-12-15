/**
 * بناء نسخة احتياطية كاملة من المصدر (فايرستور) — منفصل عن الواجهة عشان يتختبر لوحده.
 *
 * ليه الملف ده موجود:
 * - الحالة المحمّلة في الشاشة بتاخد آخر 300 فاتورة/سجل بس، فأي نسخة مبنية من `state()`
 *   بتطلع ناقصة من غير ما حد ياخد باله.
 * - `snap.size === rows.length` تحقق دائري (نفس النتيجة بتتقارن بنفسها). هنا بنقارن
 *   بعدد مستقل من السيرفر عبر aggregation (`getCountFromServer`).
 * - القراءة من السيرفر مش من الكاش (`getDocsFromServer`).
 * - لو المتجر أو الدور اتغير أثناء القراءة، أو البيانات اتغيرت في النص، بنرمي خطأ
 *   ومفيش نسخة بتتكتب.
 *
 * حد مهم: مقارنة البصمة بين قراءتين **مش لقطة ذرية**. لو البيانات اتعدلت واتعدلت تاني
 * (رجعت لنفس القيمة) بين القراءتين، الفحص بيمر. النسخة دي بتثبت «مفيش تغيير ملحوظ أثناء
 * القراءة»، مش «نسخة متسقة زمنيًا». أي وعد باسترجاع لنقطة زمنية محتاج تحقق إضافي
 * (نسخة واحدة ذرية أو قفل كتابة)، ومش حاصل هنا.
 */

import {
  collection,
  doc,
  DocumentReference,
  Firestore,
  getCountFromServer,
  getDocFromServer,
  getDocsFromServer,
  query,
  Query,
} from 'firebase/firestore';

export interface SnapshotSpec {
  storeId: string;
  /** مفتاح الحالة → اسم المجموعة */
  collections: Record<string, string>;
  settingsDoc: string;
  /** المفاتيح اللي بتتحفظ في النسخة، بنفس ترتيب الصيغة الحالية */
  keys: string[];
  /**
   * مجموعات اختيارية لازم تتحدد صراحةً (زي أرشيف التكلفة الخاص).
   * مش بتتضاف تلقائيًا: الصيغة الخاصة لسه تحضيرية، والضم بيحصل بعد اعتمادها.
   */
  optionalKeys?: string[];
}

export interface SnapshotResult {
  payload: string;
  /** عدد المستندات المقروءة فعليًا لكل مجموعة (ده اللي بيتحاسب عليه الحد اليومي) */
  counts: Record<string, number>;
  /** إجمالي المستندات المقروءة — بيتسجل في التقرير عشان الحد اليومي يبقى معروف */
  totalReads: number;
  /** عدد مستندات الإعدادات المقروءة (1) */
  settingsReads: number;
}

const CHUNK_MSG = 'قراءة ناقصة';

/** بصمة محتوى مستقرة: نفس المستندات بنفس القيم = نفس البصمة (الترتيب مش مؤثر) */
function digest(rows: Array<Record<string, unknown>>): string {
  const items = rows.map((r) => JSON.stringify(r)).sort();
  let h = 2166136261;
  for (const line of items) {
    for (let i = 0; i < line.length; i++) {
      h ^= line.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return (h >>> 0).toString(16) + ':' + items.length;
}

export async function readFullSnapshot(
  db: Firestore,
  spec: SnapshotSpec,
  stillValid: () => boolean,
): Promise<SnapshotResult> {
  if (!spec.storeId) throw new Error('مفيش متجر في الجلسة');
  const counts: Record<string, number> = {};
  const out: Record<string, Array<Record<string, unknown>>> = {};
  let totalReads = 0;

  const allKeys = [...spec.keys, ...(spec.optionalKeys ?? [])];
  for (const key of allKeys) {
    const colName = spec.collections[key];
    if (!colName) throw new Error(`مجموعة مش معروفة: ${key}`);
    if (!stillValid()) throw new Error('الجلسة اتغيرت أثناء القراءة — مفيش نسخة');

    const colRef = collection(db, 'stores', spec.storeId, colName) as Query;
    const snap = await getDocsFromServer(colRef);
    const rows = snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }));

    // عدّ مستقل من السيرفر (مش نفس نتيجة القراءة) — يكشف أي قطع أو تغيير في النص
    const independent = await getCountFromServer(colRef);
    const expected = independent.data().count;

    if (rows.length !== expected) {
      throw new Error(`${CHUNK_MSG} في ${colName}: اتقرأ ${rows.length} والمتوقع ${expected}`);
    }
    if (snap.metadata.fromCache) {
      throw new Error(`القراءة جت من الكاش في ${colName} — مفيش نسخة`);
    }

    out[key] = rows;
    counts[key] = rows.length;
    totalReads += rows.length + 1; // +1 لطلب العدّ
  }

  if (!stillValid()) throw new Error('الجلسة اتغيرت أثناء القراءة — مفيش نسخة');

  const sRef: DocumentReference = doc(db, 'stores', spec.storeId, 'settings', spec.settingsDoc);
  const sSnap = await getDocFromServer(sRef);
  if (!sSnap.exists()) throw new Error('مستند الإعدادات مش موجود — مفيش نسخة');
  const sData = sSnap.data() as { settings?: unknown; invoiceSeq?: number; seededAt?: string; version?: number };
  if (!sData?.settings) throw new Error('مستند الإعدادات فاضي — مفيش نسخة');
  // settings/main برضه بيتقرأ مرتين ويتقارن: لو اتعدّل في النص، النسخة مش متسقة
  const sAgain = await getDocFromServer(sRef);
  if (digest([{ ...(sData as Record<string, unknown>) }]) !== digest([{ ...((sAgain.data() ?? {}) as Record<string, unknown>) }])) {
    throw new Error('settings/main اتغيّر أثناء القراءة — أعد المحاولة');
  }

  // اتساق حقيقي: قراءة تانية ومقارنة بصمة المحتوى (id + البيانات) لكل مجموعة.
  // تساوي العدّ قبل/بعد مش ضمان: تعديل مستند قائم أو حذف+إضافة بنفس العدد بيعدّي العدّ.
  // التكلفة: القراءة بتتضاعف (النسخة الكاملة بتقرأ كل حاجة مرتين) — بنرجّع الرقم صريح.
  for (const key of allKeys) {
    if (!stillValid()) throw new Error('الجلسة اتغيرت أثناء القراءة — مفيش نسخة');
    const colName = spec.collections[key];
    const again = await getDocsFromServer(collection(db, 'stores', spec.storeId, colName) as Query);
    totalReads += again.docs.length;
    const againRows = again.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
    if (digest(againRows) !== digest(out[key])) {
      throw new Error(`البيانات اتغيرت أثناء القراءة في ${colName} — أعد المحاولة`);
    }
  }

  const body: Record<string, unknown> = {
    version: sData.version ?? 0,
    seededAt: sData.seededAt ?? new Date().toISOString(),
  };
  for (const key of allKeys) body[key] = out[key];
  body['settings'] = sData.settings;
  body['invoiceSeq'] = sData.invoiceSeq ?? 0;

  return { payload: JSON.stringify(body), counts, totalReads, settingsReads: 1 };
}
