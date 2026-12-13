import { Batch, Customer, CustomerPayment, DbState, Item, Purchase, Sale, SaleLine, Shift, Supplier, User } from './models';
import { addDays, todayISO, uid, ymd } from './util';

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ITEM_DEFS: Array<[string, string, string, string, string, number, number, number]> = [
  ['بنادول إكسترا 24 قرص', 'باراسيتامول + كافيين', '6221001100015', 'مسكنات وخوافض حرارة', 'علبة', 55, 42, 20],
  ['أوجمنتين 1 جم 14 قرص', 'أموكسيسيلين + حمض كلافولانيك', '6221002200022', 'مضادات حيوية', 'علبة', 195, 158, 15],
  ['كونجستال 20 قرص', 'باراسيتامول + كلورفينيرامين', '6221003300039', 'أدوية البرد', 'علبة', 72, 56, 18],
  ['كتافلام 50 مجم 20 قرص', 'ديكلوفيناك بوتاسيوم', '6221004400046', 'مسكنات وخوافض حرارة', 'علبة', 66, 50, 15],
  ['جلوكوفاج 850 مجم 30 قرص', 'ميتفورمين هيدروكلوريد', '6221005500053', 'أدوية السكر', 'علبة', 105, 84, 12],
  ['كونكور 5 مجم 30 قرص', 'بيسوبرولول فيومارات', '6221006600060', 'أدوية الضغط والقلب', 'علبة', 128, 102, 12],
  ['نيكسيوم 40 مجم 14 قرص', 'إيزوميبرازول', '6221007700077', 'أدوية المعدة', 'علبة', 245, 198, 10],
  ['أنتينال 20 قرص', 'ميترونيدازول + نيومايسين', '6221008800084', 'أدوية الجهاز الهضمي', 'علبة', 42, 31, 15],
  ['فلاجيل 500 مجم 20 قرص', 'ميترونيدازول', '6221009900091', 'مضادات حيوية', 'علبة', 48, 36, 12],
  ['زيرتك 10 مجم 10 قرص', 'سيتريزين', '6221010000107', 'مضادات حساسية', 'علبة', 58, 44, 20],
  ['كلاريتين 10 مجم 10 قرص', 'لوراتادين', '6221011100114', 'مضادات حساسية', 'علبة', 75, 58, 15],
  ['تلفاست 180 مجم 10 قرص', 'فيكسوفينادين', '6221012200121', 'مضادات حساسية', 'علبة', 115, 92, 10],
  ['سنتروم 30 قرص', 'فيتامينات ومعادن متعددة', '6221013300138', 'فيتامينات ومكملات', 'علبة', 520, 445, 8],
  ['فيتامين سي 1000 فوار 20 قرص', 'حمض الأسكوربيك', '6221014400145', 'فيتامينات ومكملات', 'أنبوب', 135, 104, 20],
  ['أوميجا 3 بلس 30 كبسولة', 'أوميجا 3', '6221015500152', 'فيتامينات ومكملات', 'علبة', 340, 275, 8],
  ['بروفين شراب 100 مل', 'أيبيوبروفين', '6221016600169', 'أدوية الأطفال', 'زجاجة', 62, 46, 15],
  ['موتيليوم 10 مجم 30 قرص', 'دومبيريدون', '6221017700176', 'أدوية المعدة', 'علبة', 56, 42, 15],
  ['ليبراكس 10 قرص', 'كلورديازيبوكسيد + كلينيوم بروميد', '6221018800183', 'أدوية القولون', 'علبة', 88, 68, 10],
  ['فنتولين بخاخ 100 ميكروجرام', 'سالبوتامول', '6221019900190', 'أدوية الجهاز التنفسي', 'بخاخ', 95, 74, 10],
  ['أوتريفين نقط أنف 10 مل', 'زايلوميتازولين', '6221020000206', 'أدوية الأنف', 'زجاجة', 68, 52, 20],
  ['كحول إيثيليك 70% 1 لتر', 'إيثانول', '6221021100213', 'مستلزمات طبية', 'زجاجة', 45, 32, 10],
  ['كمامات طبية 3 طبقات - 50 كيس', '—', '6221022200220', 'مستلزمات طبية', 'كيس', 65, 48, 15],
  ['شاش طبي 10×10 سم 12 طبقة', '—', '6221023300237', 'مستلزمات طبية', 'باكو', 28, 19, 25],
  ['سرنجة 5 مل - 100 قطعة', '—', '6221024400244', 'مستلزمات طبية', 'علبة', 120, 95, 10],
  ['ترمومتر رقمي', '—', '6221025500251', 'أجهزة طبية', 'قطعة', 180, 140, 5],
  ['جهاز قياس ضغط رقمي', '—', '6221026600268', 'أجهزة طبية', 'قطعة', 950, 790, 3],
  ['مرهم فوسيدين 15 جم', 'حمض الفيوسيديك', '6221027700275', 'مراهم وكريمات', 'أنبوب', 92, 72, 12],
  ['بيتادين مطهر 125 مل', 'بوفيدون أيودين', '6221028800282', 'مستلزمات طبية', 'زجاجة', 58, 44, 12],
];

const SUPPLIERS: Supplier[] = [
  { id: 'sup-ibnsina', name: 'شركة ابن سينا فارما', phone: '01001234567', address: 'المنصورة - طريق الجيش', notes: 'توريد أسبوعي أيام السبت' },
  { id: 'sup-multi', name: 'مخازن المتحدة للأدوية', phone: '01112345678', address: 'المنصورة - شارع عبد السلام عارف', notes: 'خصم 3% على الكاش' },
  { id: 'sup-nile', name: 'النيل للمستلزمات الطبية', phone: '01223456789', address: 'طلخا - شارع بورسعيد', notes: 'مستلزمات وأجهزة' },
  { id: 'sup-pharco', name: 'فاركو للأدوية', phone: '01555667788', address: 'المنصورة - المنطقة الصناعية', notes: '' },
];

const USERS: User[] = [
  { id: 'u-admin', username: 'admin', name: 'مدير الصيدلية', role: 'admin', password: '1234', active: true },
  { id: 'u-pharm', username: 'pharmacist', name: 'د. منى صيدلي', role: 'pharmacist', password: '1234', active: true },
  { id: 'u-cash', username: 'cashier', name: 'محمد كاشير', role: 'cashier', password: '1234', active: true },
  { id: 'u-demo', username: 'demo', name: 'عرض تجريبي', role: 'viewer', password: '1234', active: true },
];

const CUSTOMERS: Customer[] = [
  { id: 'cus-1', name: 'أ. محمود عبد الرحمن', phone: '01011112222', address: 'المنصورة - شارع الجيش', notes: 'عميل دائم - آجل شهري', active: true, createdAt: new Date(Date.now() - 90 * 86400000).toISOString() },
  { id: 'cus-2', name: 'د. هالة السيد', phone: '01122223333', address: 'طلخا - شارع بورسعيد', notes: 'عيادة أسنان - تورد روشتات', active: true, createdAt: new Date(Date.now() - 60 * 86400000).toISOString() },
  { id: 'cus-3', name: 'شركة النور للمقاولات', phone: '01233334444', address: 'المنصورة - المنطقة الصناعية', notes: 'صندوق إسعافات للموقع', active: true, createdAt: new Date(Date.now() - 30 * 86400000).toISOString() },
];

export const SEED_VERSION = 4;

export function buildSeed(): DbState {
  const rnd = mulberry32(20261212);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
  const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const now = new Date();

  const items: Item[] = ITEM_DEFS.map((d, i) => ({
    id: 'it-' + (i + 1),
    tradeName: d[0],
    scientificName: d[1],
    barcode: d[2],
    category: d[3],
    unit: d[4],
    sellPrice: d[5],
    buyPrice: d[6],
    minStock: d[7],
    active: true,
  }));

  // حالات مقصودة: أصناف قاربت على الانتهاء، صنف منتهي، أصناف تحت الحد الأدنى
  const lowStockIds = ['it-12', 'it-19', 'it-26'];
  const nearExpiryIds = ['it-1', 'it-16', 'it-21', 'it-9'];
  const expiredIds = ['it-5'];

  const batches: Batch[] = [];
  items.forEach((it, idx) => {
    const nBatches = idx % 3 === 0 ? 2 : 1;
    for (let b = 0; b < nBatches; b++) {
      let qty: number;
      if (b === 0 && lowStockIds.includes(it.id)) qty = Math.max(0, it.minStock - between(1, 4));
      else if (it.id === 'it-25' && b === 0) qty = 0;
      else qty = between(it.minStock + 5, it.minStock + 45);

      let expDays: number;
      if (expiredIds.includes(it.id) && b === 0) expDays = -between(5, 25);
      else if (nearExpiryIds.includes(it.id) && b === 0) expDays = between(12, 70);
      else expDays = between(150, 780);

      batches.push({
        id: uid('b-'),
        itemId: it.id,
        batchNo: `${it.id.replace('it-', 'B')}${between(1000, 9999)}`,
        expiry: ymd(addDays(now, expDays)),
        qty,
        buyPrice: it.buyPrice,
        supplierId: pick(SUPPLIERS).id,
        createdAt: addDays(now, -between(20, 120)).toISOString(),
      });
    }
  });

  // مشتريات سابقة
  const purchases: Purchase[] = [];
  const purchaseTemplates = [
    { supplier: SUPPLIERS[0], daysAgo: 18, lines: [0, 1, 4, 9] },
    { supplier: SUPPLIERS[1], daysAgo: 11, lines: [2, 3, 10, 11, 16] },
    { supplier: SUPPLIERS[2], daysAgo: 6, lines: [20, 21, 22, 23] },
    { supplier: SUPPLIERS[0], daysAgo: 2, lines: [5, 6, 7, 12, 14] },
  ];
  purchaseTemplates.forEach((t, i) => {
    const lines = t.lines.map(li => {
      const it = items[li];
      const qty = between(10, 60);
      return {
        itemId: it.id,
        name: it.tradeName,
        batchNo: `${it.id.replace('it-', 'P')}${between(1000, 9999)}`,
        expiry: ymd(addDays(now, between(300, 900))),
        qty,
        buyPrice: it.buyPrice,
      };
    });
    purchases.push({
      id: uid('pur-'),
      supplierId: t.supplier.id,
      supplierName: t.supplier.name,
      invoiceNo: 'PUR-' + String(1001 + i),
      lines,
      total: lines.reduce((s, l) => s + l.qty * l.buyPrice, 0),
      createdAt: addDays(now, -t.daysAgo).toISOString(),
      userName: 'مدير الصيدلية',
    });
  });

  // سجل مبيعات 30 يوم (من غير أرقام فواتير — بتتحدد بعد الترتيب الزمني)
  const sales: Sale[] = [];
  for (let day = 29; day >= 0; day--) {
    const count = between(3, 7);
    for (let s = 0; s < count; s++) {
      const nLines = between(1, 4);
      const lines: SaleLine[] = [];
      const used = new Set<string>();
      for (let l = 0; l < nLines; l++) {
        const it = pick(items);
        if (used.has(it.id)) continue;
        used.add(it.id);
        const qty = between(1, 3);
        const itemBatches = batches.filter(b => b.itemId === it.id && b.qty > 0);
        const chosenBatch = itemBatches.length ? itemBatches[Math.floor(rnd() * itemBatches.length)] : null;
        lines.push({
          itemId: it.id,
          name: it.tradeName,
          batchId: chosenBatch ? chosenBatch.id : null,
          qty,
          price: it.sellPrice,
          cost: it.buyPrice,
          discount: 0,
        });
      }
      if (!lines.length) continue;
      const subtotal = lines.reduce((a, l) => a + l.qty * l.price, 0);
      const discount = rnd() > 0.82 ? Math.round(subtotal * 0.05) : 0;
      const total = Math.max(0, subtotal - discount);
      const r = rnd();
      const payment = r < 0.68 ? 'cash' : r < 0.9 ? 'card' : 'wallet';
      const d = addDays(now, -day);
      if (day === 0) {
        // النهاردة: أوقات عدت خلاص — من أول اليوم لحد قبل دلوقتي بـ20 دقيقة
        const startMs = new Date(d).setHours(0, 15, 0, 0);
        const endMs = Math.max(startMs + 10 * 60000, now.getTime() - 20 * 60000);
        d.setTime(startMs + Math.floor(rnd() * (endMs - startMs)));
        d.setSeconds(between(0, 59), 0);
      } else {
        d.setHours(between(9, 22), between(0, 59), between(0, 59), 0);
      }
      const cashier = rnd() < 0.5 ? USERS[2].name : USERS[1].name;
      sales.push({
        id: uid('sale-'),
        invoiceNo: '',
        lines,
        subtotal,
        discount,
        total,
        payment: payment as Sale['payment'],
        paid: payment === 'cash' ? total + (rnd() > 0.7 ? 50 : 0) : total,
        change: 0,
        createdAt: d.toISOString(),
        userId: cashier === USERS[2].name ? USERS[2].id : USERS[1].id,
        userName: cashier,
        status: 'completed',
        returnedTotal: 0,
      });
    }
  }
  sales.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // ترقيم الفواتير: شهر/سنة كل فاتورة + تسلسل بيتصفر مع كل شهر جديد
  const counters = new Map<string, number>();
  for (const s of sales) {
    const d = new Date(s.createdAt);
    const tag = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    const next = (counters.get(tag) ?? 0) + 1;
    counters.set(tag, next);
    s.invoiceNo = `INV-${tag}-${String(next).padStart(4, '0')}`;
  }
  // ورديتين مقفولتين في السجل (أمس وأول أمس) — الفواتير اللي جوه وقتهم بتتنسّب لهم
  const shifts: Shift[] = [];
  [1, 2].forEach(dayBack => {
    const d = addDays(now, -dayBack);
    const openAt = new Date(d); openAt.setHours(9, 0, 0, 0);
    const closeAt = new Date(d); closeAt.setHours(21, 0, 0, 0);
    const who = dayBack === 1 ? USERS[2] : USERS[1];
    const shift: Shift = {
      id: 'shf-seed-' + dayBack,
      userId: who.id,
      userName: who.name,
      openedAt: openAt.toISOString(),
      closedAt: closeAt.toISOString(),
      openingFloat: 200,
      status: 'closed',
      closedByName: USERS[0].name,
    };
    const inside = sales.filter(s => {
      const t = new Date(s.createdAt).getTime();
      return t >= openAt.getTime() && t <= closeAt.getTime() && !s.voided;
    });
    inside.forEach(s => { s.shiftId = shift.id; });
    const cashIn = inside.reduce((a, s) => a + (s.payment === 'cash' ? Math.max(0, s.paid - s.change) : 0), 0);
    const expected = Math.round((shift.openingFloat + cashIn) * 100) / 100;
    const counted = Math.round((expected + (dayBack === 1 ? -15 : 10)) * 100) / 100;
    shift.expectedCash = expected;
    shift.countedCash = counted;
    shift.difference = Math.round((counted - expected) * 100) / 100;
    shift.note = dayBack === 1 ? 'فرق 15 جنيه — خطأ فكة' : undefined;
    shifts.push(shift);
  });

  const monthTag = () => `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const seq = counters.get(monthTag()) ?? 0;
  sales.forEach(s => {
    if (s.payment === 'cash') s.change = Math.max(0, s.paid - s.total);
  });

  // تحويل بعض الفواتير لآجل على عملاء مسجلين
  const creditIdx = [3, 12, 25, 40, 55, 70, 88];
  creditIdx.forEach((idx, i) => {
    const sale = sales[idx];
    if (!sale) return;
    const cus = CUSTOMERS[i % CUSTOMERS.length];
    sale.payment = 'credit';
    sale.paid = 0;
    sale.change = 0;
    sale.customerId = cus.id;
    sale.customerName = cus.name;
  });

  const customerPayments: CustomerPayment[] = [
    {
      id: uid('pay-'),
      customerId: 'cus-1',
      amount: 300,
      method: 'cash',
      note: 'دفعة من الحساب',
      createdAt: addDays(now, -12).toISOString(),
      userName: 'مدير الصيدلية',
    },
    {
      id: uid('pay-'),
      customerId: 'cus-2',
      amount: 150,
      method: 'wallet',
      note: 'تحويل محفظة',
      createdAt: addDays(now, -5).toISOString(),
      userName: 'مدير الصيدلية',
    },
  ];

  // فاتورة مرجعية للمرتجع الجزئي: آخر فاتورة فيها «تلفاست» بكمية 2، واترجع منها 1
  const telfast = items.find(i => i.tradeName.startsWith('تلفاست'))!;
  const refSale = sales[sales.length - 1];
  {
    const idx = refSale.lines.findIndex(l => l.itemId === telfast.id);
    if (idx >= 0) refSale.lines[idx].qty = 2;
    else {
      const tb = batches.find(b => b.itemId === telfast.id && b.qty > 0);
      refSale.lines.push({ itemId: telfast.id, name: telfast.tradeName, batchId: tb ? tb.id : null, qty: 2, price: telfast.sellPrice, cost: telfast.buyPrice, discount: 0 });
    }
    refSale.subtotal = refSale.lines.reduce((a, l) => a + l.qty * l.price, 0);
    refSale.discount = Math.min(refSale.discount, refSale.subtotal);
    refSale.total = Math.max(0, refSale.subtotal - refSale.discount);
    refSale.paid = refSale.payment === 'cash' ? refSale.total : refSale.paid;
    refSale.change = Math.max(0, refSale.paid - refSale.total);
  }
  const refLine = refSale.lines.find(l => l.itemId === telfast.id)!;
  const refMs = new Date(refSale.createdAt).getTime();
  const retAt = new Date(Math.max(refMs + 5 * 60000, Math.min(refMs + 45 * 60000, now.getTime() - 2 * 60000)));
  const returns = [
    {
      id: uid('ret-'),
      saleId: refSale.id,
      invoiceNo: refSale.invoiceNo,
      lines: [{ itemId: telfast.id, name: telfast.tradeName, batchId: refLine.batchId, qty: 1, price: refLine.price, currentPrice: telfast.sellPrice }],
      total: refLine.price,
      reason: 'العميل رجع علبة بالغلط',
      createdAt: retAt.toISOString(),
      userName: 'د. منى صيدلي',
    },
  ];
  refSale.returnedTotal = refLine.price;
  refSale.status = refSale.returnedTotal >= refSale.total ? 'returned' : 'partial';

  return {
    version: SEED_VERSION,
    seededAt: new Date().toISOString(),
    items,
    batches,
    sales,
    returns,
    purchases,
    suppliers: SUPPLIERS,
    supplierPayments: [],
    supplierReturns: [],
    customers: CUSTOMERS,
    customerPayments,
    shifts,
    stocktakes: [],
    audit: [],
    users: USERS,
    settings: {
      storeName: 'صيدلية النور',
      phone: '',
      address: 'المنصورة - شارع الجيش',
      receiptFooter: 'شكراً لزيارتكم - الفاتورة ضمان الاستبدال خلال 3 أيام',
      expiryAlertDays: 90,
    },
    invoiceSeq: seq,
  };
}
