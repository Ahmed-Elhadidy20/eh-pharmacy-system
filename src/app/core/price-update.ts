import { Item } from './models';
import { headerKey, norm, readSheet, toNumber } from './item-import';

/** صف في ملف الأسعار */
export interface PriceFileRow {
  row: number;
  barcode: string;
  name: string;
  newPrice: number | null;
  newBuyPrice: number | null;
}

export interface PriceProblem { row: number; message: string; }

export interface PriceMatch {
  itemId: string;
  name: string;
  barcode: string;
  oldPrice: number;
  newPrice: number;
  oldBuyPrice: number;
  newBuyPrice: number | null;
}

export interface PricePreview {
  matches: PriceMatch[];
  problems: PriceProblem[];
  totalRows: number;
  unchanged: number;
}

const MAX_ROWS = 5000;

/**
 * بيقرأ ملف أسعار (إكسل أو CSV) بأي ترتيب أعمدة، ويطابق الأصناف بالباركود الأول
 * وبعدين بالاسم. بيطلع معاينة قبل أي تعديل، ومش بيلمس أي صنف لوحده.
 */
export async function previewPriceFile(file: File, items: Item[]): Promise<PricePreview> {
  const { headers, rows } = await readSheet(file);
  const map = new Map<number, string>();
  headers.forEach((h, index) => {
    const key = headerKey(h);
    if (key && ![...map.values()].includes(key)) map.set(index, key);
  });

  const problems: PriceProblem[] = [];
  const keys = new Set(map.values());
  if (!keys.has('sellPrice')) {
    return { matches: [], problems: [{ row: 1, message: 'مفيش عمود «سعر البيع» في الملف' }], totalRows: rows.length, unchanged: 0 };
  }
  if (!keys.has('barcode') && !keys.has('tradeName')) {
    return { matches: [], problems: [{ row: 1, message: 'لازم عمود «الباركود» أو «الاسم التجاري» عشان نعرف الصنف' }], totalRows: rows.length, unchanged: 0 };
  }
  if (rows.length > MAX_ROWS) {
    return { matches: [], problems: [{ row: 0, message: `الملف فيه ${rows.length} صف — الحد الأقصى ${MAX_ROWS}` }], totalRows: rows.length, unchanged: 0 };
  }

  const byBarcode = new Map<string, Item>();
  const byName = new Map<string, Item>();
  for (const it of items) {
    if (it.barcode) byBarcode.set(String(it.barcode).trim(), it);
    byName.set(norm(it.tradeName), it);
  }

  const matches: PriceMatch[] = [];
  const seen = new Set<string>();
  let unchanged = 0;

  rows.forEach((cells, index) => {
    const rowNo = index + 2;
    const get = (key: string): unknown => {
      for (const [col, k] of map) if (k === key) return cells[col];
      return null;
    };
    const barcode = String(get('barcode') ?? '').trim();
    const name = String(get('tradeName') ?? '').trim();
    const price = toNumber(get('sellPrice'));
    const buy = toNumber(get('buyPrice'));

    if (!barcode && !name) { problems.push({ row: rowNo, message: 'الصف فاضي — مفيش باركود ولا اسم' }); return; }
    if (price === null || price < 0) { problems.push({ row: rowNo, message: 'سعر البيع ناقص أو مش رقم' }); return; }

    const hit = (barcode ? byBarcode.get(barcode) : undefined) ?? byName.get(norm(name));
    if (!hit) { problems.push({ row: rowNo, message: `الصنف مش موجود في النظام: ${name || barcode}` }); return; }
    if (seen.has(hit.id)) { problems.push({ row: rowNo, message: `الصنف مكرر في الملف: ${hit.tradeName}` }); return; }
    seen.add(hit.id);

    if (Math.abs(hit.sellPrice - price) < 0.005 && (buy === null || Math.abs(hit.buyPrice - buy) < 0.005)) {
      unchanged++;
      return;
    }
    matches.push({
      itemId: hit.id,
      name: hit.tradeName,
      barcode: hit.barcode || '',
      oldPrice: hit.sellPrice,
      newPrice: Math.round(price * 100) / 100,
      oldBuyPrice: hit.buyPrice,
      newBuyPrice: buy === null ? null : Math.round(buy * 100) / 100,
    });
  });

  return { matches, problems, totalRows: rows.length, unchanged };
}

/** قالب فاضي بالأعمدة المطلوبة */
export function priceTemplateCsv(): string {
  return 'الباركود,الاسم التجاري,سعر البيع,سعر الشراء\n' +
    '6221008800084,بنادول إكسترا 24 قرص,55,40\n';
}
