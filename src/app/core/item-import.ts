import { Item } from './models';

/** صف جاهز للاستيراد: الصنف + تشغيلته الافتتاحية (لو فيه كمية) */
export interface ImportRow {
    item: Omit<Item, 'id'>;
    qty: number;
    batchNo: string;
    expiry: string;
}

export interface ImportProblem {
    row: number;
    message: string;
}

export interface ImportResult {
    rows: ImportRow[];
    problems: ImportProblem[];
    totalRows: number;
}

/** أعمدة القالب: المفتاح الداخلي ← العناوين المقبولة في الملف */
const COLUMNS: Array<{ key: string; labels: string[] }> = [
    { key: 'tradeName', labels: ['الاسم التجاري', 'اسم الصنف', 'الصنف', 'trade name', 'name', 'item'] },
    { key: 'scientificName', labels: ['المادة الفعالة', 'العنصر الفعال', 'scientific name', 'active ingredient'] },
    { key: 'barcode', labels: ['الباركود', 'باركود', 'barcode'] },
    { key: 'category', labels: ['التصنيف', 'الفئة', 'category'] },
    { key: 'unit', labels: ['الوحدة', 'unit'] },
    { key: 'unitsPerBox', labels: ['وحدات في العلبة', 'عدد الوحدات في العلبة', 'units per box'] },
    { key: 'smallUnit', labels: ['الوحدة الصغرى', 'small unit'] },
    { key: 'sellPrice', labels: ['سعر البيع', 'سعر الجمهور', 'sell price'] },
    { key: 'buyPrice', labels: ['سعر الشراء', 'سعر التكلفة', 'buy price', 'cost'] },
    { key: 'minStock', labels: ['الحد الأدنى', 'حد الطلب', 'min stock'] },
    { key: 'qty', labels: ['الكمية', 'الرصيد', 'الكمية الافتتاحية', 'qty', 'quantity'] },
    { key: 'batchNo', labels: ['رقم التشغيلة', 'التشغيلة', 'batch', 'batch no'] },
    { key: 'expiry', labels: ['تاريخ الانتهاء', 'الانتهاء', 'الصلاحية', 'expiry', 'expiry date'] },
    { key: 'notes', labels: ['ملاحظات', 'notes'] },
];

/** أسماء الأعمدة اللي بنكتبها في القالب */
export const TEMPLATE_HEADERS = [
    'الاسم التجاري', 'المادة الفعالة', 'الباركود', 'التصنيف', 'الوحدة', 'وحدات في العلبة',
    'الوحدة الصغرى', 'سعر البيع', 'سعر الشراء', 'الحد الأدنى', 'الكمية', 'رقم التشغيلة', 'تاريخ الانتهاء', 'ملاحظات',
];

const MAX_ROWS = 5000;

export function norm(value: unknown): string {
    return String(value ?? '').replace(/[\u200b\u200e\u200f\u202a-\u202e]/g, '').trim();
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const raw = norm(value)
        .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/,/g, '')
        .replace(/[^\d.\-]/g, '');
    if (!raw || raw === '-' || raw === '.') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

/** تاريخ الانتهاء: بيقبل خلية تاريخ من إكسل، أو yyyy-mm-dd، أو dd/mm/yyyy */
export function parseExpiry(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date && !isNaN(value.getTime())) {
        const y = value.getFullYear(), m = String(value.getMonth() + 1).padStart(2, '0'), d = String(value.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    // خلية تاريخ في إكسل بتتخزن كرقم تسلسلي (يوم من 1900)
    if (typeof value === 'number' && value > 20000 && value < 80000) {
        const ms = Math.round((value - 25569) * 86400 * 1000);
        const d = new Date(ms);
        if (!isNaN(d.getTime())) {
            return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
        }
    }
    const raw = norm(value)
        .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) {
        // في مصر بنكتب يوم/شهر/سنة
        const day = Number(m[1]), month = Number(m[2]);
        if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
            return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }
    return null;
}

export function headerKey(cell: unknown): string | null {
    const h = norm(cell).toLowerCase();
    if (!h) return null;
    for (const col of COLUMNS) if (col.labels.some(l => h === l.toLowerCase())) return col.key;
    for (const col of COLUMNS) if (col.labels.some(l => h.includes(l.toLowerCase()))) return col.key;
    return null;
}

// ---------- قراءة الملف: CSV بنفسنا، و XLSX من غير أي مكتبة ----------

/** ملفات CSV من إكسل العربي بتيجي أحيانًا بترميز ويندوز 1256 — بنجرّب UTF-8 الأول وبعدين نرجع له */
function decodeText(buffer: ArrayBuffer): string {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        try {
            return new TextDecoder('windows-1256').decode(buffer);
        } catch {
            return new TextDecoder('utf-8').decode(buffer);
        }
    }
}

function parseCsv(text: string): unknown[][] {
    const clean = text.replace(/^\uFEFF/, '');
    const rows: unknown[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (quoted) {
            if (ch === '"') {
                if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
            } else cell += ch;
            continue;
        }
        if (ch === '"') { quoted = true; continue; }
        if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; continue; }
        if (ch === '\r') continue;
        if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
        cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => norm(c) !== ''));
}

function isZip(buffer: ArrayBuffer): boolean {
    const b = new Uint8Array(buffer);
    return b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;
}

interface ZipEntry { name: string; method: number; compressedSize: number; offset: number }

function zipEntries(buffer: ArrayBuffer): ZipEntry[] {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('الملف مش ملف إكسل صالح');
    const count = view.getUint16(eocd + 10, true);
    let ptr = view.getUint32(eocd + 16, true);
    const entries: ZipEntry[] = [];
    for (let i = 0; i < count; i++) {
        if (view.getUint32(ptr, true) !== 0x02014b50) break;
        const method = view.getUint16(ptr + 10, true);
        const compressedSize = view.getUint32(ptr + 20, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const offset = view.getUint32(ptr + 42, true);
        const name = new TextDecoder('utf-8').decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        entries.push({ name, method, compressedSize, offset });
        ptr += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

async function readZipEntry(buffer: ArrayBuffer, entry: ZipEntry): Promise<string> {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    if (view.getUint32(entry.offset, true) !== 0x04034b50) throw new Error('ملف إكسل تالف');
    const nameLen = view.getUint16(entry.offset + 26, true);
    const extraLen = view.getUint16(entry.offset + 28, true);
    const start = entry.offset + 30 + nameLen + extraLen;
    const data = bytes.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return new TextDecoder('utf-8').decode(data);
    if (entry.method !== 8) throw new Error('نوع الضغط في الملف مش مدعوم');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder('utf-8').decode(await new Response(stream).arrayBuffer());
}

function colIndex(ref: string): number {
    const letters = (ref.match(/^[A-Z]+/i)?.[0] ?? 'A').toUpperCase();
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

async function readXlsx(buffer: ArrayBuffer): Promise<unknown[][]> {
    const entries = zipEntries(buffer);
    const sheets = entries
        .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!sheets.length) throw new Error('الملف مفيهوش شيت');
    const shared = entries.find(e => e.name === 'xl/sharedStrings.xml');
    const sharedStrings: string[] = [];
    if (shared) {
        const xml = new DOMParser().parseFromString(await readZipEntry(buffer, shared), 'application/xml');
        for (const si of Array.from(xml.getElementsByTagName('si'))) sharedStrings.push(si.textContent ?? '');
    }
    const doc = new DOMParser().parseFromString(await readZipEntry(buffer, sheets[0]), 'application/xml');
    const rows: unknown[][] = [];
    for (const rowEl of Array.from(doc.getElementsByTagName('row'))) {
        const cells: unknown[] = [];
        for (const c of Array.from(rowEl.getElementsByTagName('c'))) {
            const ref = c.getAttribute('r') ?? '';
            const type = c.getAttribute('t') ?? '';
            const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
            let value: unknown = v;
            if (type === 's') value = sharedStrings[Number(v)] ?? '';
            else if (type === 'inlineStr') value = c.getElementsByTagName('t')[0]?.textContent ?? '';
            else if (type === 'b') value = v === '1';
            else if (v !== '' && Number.isFinite(Number(v))) value = Number(v);
            cells[ref ? colIndex(ref) : cells.length] = value;
        }
        rows.push(cells);
    }
    return rows.filter(r => r.some(c => norm(c) !== ''));
}

/** بيقرأ ملف إكسل/CSV ويرجّع صفوف خام (أول صف = عناوين الأعمدة) */
export async function readSheet(file: File): Promise<{ headers: string[]; rows: unknown[][] }> {
    const buffer = await file.arrayBuffer();
    const matrix = isZip(buffer) ? await readXlsx(buffer) : parseCsv(decodeText(buffer));
    if (!matrix.length) throw new Error('الملف فاضي');
    const headers = (matrix[0] as unknown[]).map(c => norm(c));
    return { headers, rows: matrix.slice(1) as unknown[][] };
}

export interface ImportOptions {
    /** باركودات موجودة بالفعل في النظام */
    existingBarcodes: Set<string>;
}

/** بيحوّل الملف لصفوف جاهزة، وبيجمّع كل مشكلة برقم الصف عشان تتعرض للمستخدم */
export async function parseItemsFile(file: File, options: ImportOptions): Promise<ImportResult> {
    const { headers, rows } = await readSheet(file);
    const map = new Map<number, string>();
    headers.forEach((h, index) => {
        const key = headerKey(h);
        if (key && ![...map.values()].includes(key)) map.set(index, key);
    });
    const problems: ImportProblem[] = [];
    if (![...map.values()].includes('tradeName')) {
        return { rows: [], problems: [{ row: 1, message: 'مفيش عمود «الاسم التجاري» — نزّل القالب واملا الأعمدة زي ما هي' }], totalRows: rows.length };
    }
    if (rows.length > MAX_ROWS) {
        return { rows: [], problems: [{ row: 0, message: `الملف فيه ${rows.length} صف — الحد الأقصى ${MAX_ROWS} صف في المرة` }], totalRows: rows.length };
    }

    const seenBarcodes = new Set<string>();
    const out: ImportRow[] = [];

    rows.forEach((cells, index) => {
        const rowNo = index + 2; // أول صف بيانات = سطر 2 في الإكسل
        const get = (key: string): unknown => {
            for (const [col, k] of map) if (k === key) return cells[col];
            return null;
        };
        const tradeName = norm(get('tradeName'));
        const sellPrice = toNumber(get('sellPrice'));
        const buyPrice = toNumber(get('buyPrice')) ?? 0;
        const qty = toNumber(get('qty')) ?? 0;
        const expiryRaw = get('expiry');
        const expiry = parseExpiry(expiryRaw);
        const barcode = norm(get('barcode'));
        const unitsPerBox = Math.max(1, Math.round(toNumber(get('unitsPerBox')) ?? 1));
        const minStock = Math.max(0, Math.round(toNumber(get('minStock')) ?? 5));

        const empty = !tradeName && !barcode && sellPrice === null && qty === 0;
        if (empty) return; // صف فاضي بيتجاهل

        if (!tradeName) { problems.push({ row: rowNo, message: 'الاسم التجاري فاضي' }); return; }
        if (sellPrice === null || sellPrice <= 0) { problems.push({ row: rowNo, message: `«${tradeName}»: سعر البيع مطلوب وأكبر من صفر` }); return; }
        if (barcode && options.existingBarcodes.has(barcode)) { problems.push({ row: rowNo, message: `«${tradeName}»: الباركود ${barcode} موجود بالفعل في صنف تاني` }); return; }
        if (barcode && seenBarcodes.has(barcode)) { problems.push({ row: rowNo, message: `«${tradeName}»: الباركود ${barcode} مكرر جوه نفس الملف` }); return; }
        if (qty > 0 && !expiry) {
            problems.push({ row: rowNo, message: `«${tradeName}»: فيه كمية ${qty} بدون تاريخ انتهاء صالح (اكتبه يوم/شهر/سنة)` });
            return;
        }
        if (expiryRaw && !expiry) { problems.push({ row: rowNo, message: `«${tradeName}»: تاريخ الانتهاء «${norm(expiryRaw)}» مش مفهوم — اكتبه يوم/شهر/سنة` }); return; }

        if (barcode) seenBarcodes.add(barcode);
        out.push({
            item: {
                tradeName: tradeName.slice(0, 120),
                scientificName: norm(get('scientificName')).slice(0, 120),
                barcode,
                category: norm(get('category')).slice(0, 60),
                unit: norm(get('unit')) || 'علبة',
                unitsPerBox,
                smallUnit: norm(get('smallUnit')),
                favorite: false,
                prescriptionRequired: false,
                controlled: false,
                sellPrice,
                buyPrice: buyPrice > 0 ? buyPrice : 0,
                minStock,
                active: true,
                notes: norm(get('notes')).slice(0, 200),
            },
            qty: qty > 0 ? qty : 0,
            batchNo: norm(get('batchNo')),
            expiry: expiry ?? '',
        });
    });

    return { rows: out, problems, totalRows: rows.length };
}

/** ملف قالب CSV — بيفتح في إكسل بالعربي من غير ما الحروف تبوظ */
export function templateCsv(): string {
    const lines = [
        TEMPLATE_HEADERS.join(','),
        'بنادول اكسترا 24 قرص,باراسيتامول + كافيين,6221000000001,مسكنات,علبة,24,قرص,45,32,5,10,BT-2026-01,30/09/2027,',
        'أوجمنتين 1 جم 14 قرص,أموكسيسيلين + كلافولانيك,6221000000002,مضادات حيوية,علبة,14,قرص,120,95,3,6,BT-2026-02,31/03/2027,يحتاج روشتة',
    ];
    return '\uFEFF' + lines.join('\r\n');
}
