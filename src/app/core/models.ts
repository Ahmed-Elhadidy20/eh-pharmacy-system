import type { Perm } from './permissions';

export type Role = 'admin' | 'pharmacist' | 'cashier' | 'viewer';
export type PaymentMethod = 'cash' | 'card' | 'wallet' | 'credit';
export type PayLine = { method: Exclude<PaymentMethod, 'credit'>; amount: number };

export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  perms?: Perm[];
  password: string;
  active: boolean;
  /** حذف ناعم: الحساب مقفول ومش بيظهر في القايمة، ومستنده بيفضل عشان التقارير القديمة */
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export interface Item {
  id: string;
  tradeName: string;      // الاسم التجاري
  scientificName: string; // المادة الفعالة
  barcode: string;
  category: string;
  unit: string;           // علبة / زجاجة (وحدة الشراء والتخزين المعروضة)
  /** عدد الوحدات الصغرى داخل العلبة (شرائط/أقراص). 1 = بيتباع بالعلبة بس */
  unitsPerBox?: number;
  /** اسم الوحدة الصغرى: شريط / قرص / أمبول */
  smallUnit?: string;
  favorite?: boolean;
  prescriptionRequired?: boolean;
  /** دواء مراقب (جدول) — يتطلب روشتة وسجل صرف */
  controlled?: boolean;
  sellPrice: number;      // سعر العلبة
  buyPrice: number;       // سعر شراء العلبة
  minStock: number;       // بالوحدات الصغرى
  active: boolean;
  notes?: string;
}

export interface Batch {
  id: string;
  itemId: string;
  batchNo: string;   // رقم التشغيلة
  expiry: string;    // YYYY-MM-DD
  qty: number;
  buyPrice: number;
  supplierId?: string;
  purchaseId?: string;
  createdAt: string;
}

export interface SaleLine {
  itemId: string;
  name: string;
  batchId: string | null;
  qty: number;            // الكمية المباعة بوحدة البيع (علبة أو وحدة صغرى)
  price: number;          // سعر الوحدة المباعة
  cost: number;
  discount: number;
  /** الوحدة المباعة: علبة كاملة أو وحدة صغرى (شريط/قرص) */
  unit?: 'pack' | 'unit';
  /** عدد الوحدات الصغرى اللي اتخصمت من المخزون (qty × unitsPerBox لو البيع بالعلبة) */
  stockUnits?: number;
  /** Net line amount after all discounts; absent on legacy invoices. */
  netTotal?: number;
  /** اسم الوحدة المباعة وقت البيع (علبة / شريط) */
  unitLabel?: string;
  /** كود التتبع الدوائي (DataMatrix): التشغيلة والصلاحية والرقم التسلسلي زي ما اتقرأوا */
  scannedBatch?: string;
  scannedExpiry?: string;
  serial?: string;
  /** توزيع الكمية على التشغيلات (FEFO) — أساس إلغاء الفاتورة بدقة */
  allocs?: Array<{ batchId: string; qty: number }>;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export interface CustomerPayment {
  id: string;
  customerId: string;
  amount: number;
  method: PaymentMethod;
  note?: string;
  createdAt: string;
  userName: string;
  userId?: string;
  shiftId?: string;
}

export interface Sale {
  id: string;
  invoiceNo: string;
  lines: SaleLine[];
  subtotal: number;
  discount: number;
  total: number;
  payment: PaymentMethod;
  paid: number;
  change: number;
  customerName?: string;
  customerId?: string;
  createdAt: string;
  userId: string;
  userName: string;
  status: 'completed' | 'partial' | 'returned' | 'voided';
  returnedTotal: number;
  /** Demo approval recorded by the current manager during checkout. */
  discountApproval?: { userId: string; userName: string; at: string; amount: number; limitPercent: number };
  /** الوردية اللي اتعملت فيها الفاتورة */
  shiftId?: string;
  /** اتعملت والجهاز أوفلاين — رقمها بيبدأ بـ OFF واترفعت لما النت رجع */
  offline?: boolean;
  /** الدفع المقسم: أكتر من طريقة في نفس الفاتورة */
  payments?: PayLine[];
  voided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
}

export interface ReturnLine {
  itemId: string;
  name: string;
  batchId: string | null;
  qty: number;
  price: number;         // سعر الفاتورة وقت البيع (هو اللي بيتحسب منه المرتجع)
  currentPrice?: number; // سعر الصنف الحالي وقت المرتجع (للعرض لو اختلف)
  total?: number;
  /** الكمية دي في منطقة المراجعة: تشغيلة أو صلاحية غير مؤكدة، ما دخلتش المخزون القابل للبيع */
  holding?: boolean;
  /** المدير قرر إنها ما تدخلش المخزون */
  rejected?: boolean;
  /** تكلفة الوحدة المرتجعة وقت المرتجع — عشان الربح الصافي يتحسب صح */
  cost?: number;
}

export interface ReturnDoc {
  id: string;
  saleId: string;
  invoiceNo: string;
  lines: ReturnLine[];
  total: number;
  reason: string;
  createdAt: string;
  userName: string;
  shiftId?: string;
  /** طريقة رد الفلوس: نقدي بيخصم من الدرج */
  refundMethod?: 'cash' | 'card' | 'wallet' | 'none';
  /** مصدر المرتجع: من فاتورة، أو مرتجع بدون فاتورة */
  source?: 'invoice' | 'walk-in';
  /** مفتاح منع التكرار: نفس المفتاح مايتسجلش مرتين */
  requestId?: string;
  /** قيمة الكميات المحجوزة في منطقة المراجعة (مش مدفوعة للعميل) */
  holdingTotal?: number;
  /** ملاحظة حرة على المرتجع (سبب تفصيلي) */
  note?: string;
  /** أثر فحص: مرتجع تجريبي — بيتشال من إجماليات التقارير ويظهر في سطر منفصل */
  test?: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address?: string;
  notes?: string;
  /** مدة الاستحقاق بالأيام (آجل المورد) */
  terms?: number;
}

export interface SupplierReturnLine {
  itemId: string;
  name: string;
  qty: number;      // بالوحدة الصغرى
  cost: number;     // سعر شراء الوحدة
}

export interface SupplierReturn {
  id: string;
  supplierId: string;
  supplierName: string;
  lines: SupplierReturnLine[];
  total: number;
  reason: string;
  createdAt: string;
  userName: string;
  userId?: string;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  method: PaymentMethod;
  note?: string;
  createdAt: string;
  userName: string;
  userId?: string;
}

export interface PurchaseLine {
  itemId: string;
  name: string;
  batchNo: string;
  expiry: string;
  qty: number;
  buyPrice: number;
}

export interface Purchase {
  id: string;
  supplierId: string;
  supplierName: string;
  invoiceNo: string;
  lines: PurchaseLine[];
  total: number;
  createdAt: string;
  /** تاريخ استحقاق قيمة الفاتورة (آجل المورد) */
  dueDate?: string;
  userName: string;
}

export interface Shift {
  id: string;
  userId: string;
  userName: string;
  openedAt: string;
  closedAt?: string;
  openingFloat: number;
  countedCash?: number;
  expectedCash?: number;
  difference?: number;
  status: 'open' | 'closed';
  closedByName?: string;
  note?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string;
  userName: string;
  /** كود الحركة: sale / invoice.void / return / shift.open / shift.close / customer.pay / stock.adjust / item.price */
  action: string;
  entity: string;
  entityRef: string;
  details: string;
  amount?: number;
  /** مين اللي نفّذ الكتابة فعليًا: شخص بيده من الواجهة، أو المساعد بكود مباشر */
  actor?: 'user' | 'assistant';
}

export interface BackupMeta {
  id: string;
  at: string;
  by: string;
  userId?: string;
  reason: string;
  parts: number;
  sizeBytes: number;
  /** النسخة متخزنة مضغوطة (gzip) — القديمة اللي مش فيها العلامة دي بتتقرا زي ما هي */
  compressed?: boolean;
  /** حجم البيانات المخزنة فعليًا بعد الضغط */
  storedBytes?: number;
  counts: Record<string, number>;
}

export interface Settings {
  storeName: string;
  phone: string;
  address: string;
  receiptFooter: string;
  expiryAlertDays: number;
  taxNote?: string;
  discountLimitPercent?: number;
}

export interface StocktakeLine {
  itemId: string;
  name: string;
  unit: string;         // وحدة العرض وقت الجرد
  systemQty: number;    // رصيد النظام (بالوحدة الصغرى)
  countedQty: number;   // المعدود فعليًا
  diff: number;         // الفرق (المعدود − النظام)
  cost: number;         // قيمة الفرق بسعر الشراء
  /** الفرق الموجب مستني قرار: مش دخل المخزون لحد ما حد يختار تشغيلة بصلاحية مؤكدة */
  pending?: boolean;
  /** التشغيلة اللي اتحددت صريح لدخول الكمية (لو الفرق موجب) */
  batchId?: string;
  /** التشغيلات اللي اتخصم منها الفرق السالب (FEFO) — دليل على اللي حصل */
  touched?: Array<{ batchId: string; qty: number }>;
}

export interface Stocktake {
  id: string;
  createdAt: string;
  type: 'count' | 'writeoff' | 'adjust';   // جرد فعلي / تسوية تالف أو منتهي / تصحيح بسبب واضح
  note: string;
  lines: StocktakeLine[];
  userName: string;
  userId: string;
  shiftId?: string;
  /** أثر فحص: تسوية تجريبية — بتتشال من إجماليات الهالك وتظهر في سطر منفصل */
  test?: boolean;
  /** عدد السطور اللي مستنية قرار تشغيلة */
  pendingCount?: number;
}

export interface DispensingRecord {
  id: string;
  invoiceId: string;
  invoiceNo: string;
  patientName: string;
  prescriberName: string;
  prescriptionRef: string;
  at: string;
  pharmacistId: string;
  pharmacistName: string;
  lines: { name: string; qty: number; unit: string; controlled?: boolean }[];
}

export interface DbState {
  version: number;
  seededAt: string;
  items: Item[];
  batches: Batch[];
  sales: Sale[];
  returns: ReturnDoc[];
  purchases: Purchase[];
  suppliers: Supplier[];
  supplierPayments: SupplierPayment[];
  supplierReturns: SupplierReturn[];
  customers: Customer[];
  customerPayments: CustomerPayment[];
  shifts: Shift[];
  stocktakes: Stocktake[];
  audit: AuditEntry[];
  users: User[];
  settings: Settings;
  invoiceSeq: number;
}

export interface CartLine {
  itemId: string;
  qty: number;
  price: number;
  discount: number;
  /** الوحدة المباعة: علبة كاملة أو شريط/وحدة (بيع بالشريط) */
  unit?: 'pack' | 'unit';
}

export interface InsurancePlan {
  id: string; name: string;
  /** نسبة ما تتحمله جهة التعاقد من قيمة الفاتورة */
  discountPercent: number;
  /** الحد الأقصى اللي تدفعه الجهة في المطالبة الواحدة (ج.م) */
  maxLimit: number;
}
export interface DraftClaim {
  id: string; planId: string; planName: string; discountPercent: number;
  /** نسبة تحمل العميل = 100 − نسبة الجهة */
  coPayPercent: number;
  maxLimit: number;
  invoiceId: string; invoiceNo: string;
  /** أساس المطالبة = صافي الفاتورة بعد المرتجعات */
  basis: number;
  /** قيمة الجهة قبل تطبيق الحد الأقصى */
  insurerEstimate: number;
  /** المبلغ النهائي على الجهة بعد الحد الأقصى */
  estimate: number;
  capped: boolean;
  createdAt: string; userId: string;
}
