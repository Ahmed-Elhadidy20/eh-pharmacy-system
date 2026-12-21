import { computed, Injectable, signal } from '@angular/core';
import { collection, deleteDoc, doc, Firestore, getDoc, getDocs, setDoc, onSnapshot, orderBy, limit, query, runTransaction, Unsubscribe, where, writeBatch } from 'firebase/firestore';
import { fbAuth, fbDb } from './firebase';
import { DEMO_STORE_ID, isDemoSession, readDemoSnapshot, writeDemoSnapshot } from './demo';
import { DiscountMode, discountLimit, quoteDiscounts, refundAmount } from './discounts';
import { buildSeed, SEED_VERSION } from './seed';
import {
  AuditEntry, BackupMeta, Batch, CartLine, Customer, CustomerPayment, DbState, DispensingRecord, DraftClaim, InsurancePlan, Item, PaymentMethod, PayLine, Purchase, PurchaseLine,
  ReturnDoc, ReturnLine, Role, Sale, SaleLine, Settings, Shift, Supplier, SupplierPayment, SupplierReturn, SupplierReturnLine, User, Stocktake, StocktakeLine } from './models';
import { daysUntil, paymentLabel, round2, todayISO, uid, ymd, addDays } from './util';
import { ImportRow } from './item-import';
import { LocalEngine } from './local-engine';
import { invoiceCost, splitInvoiceCosts, splitStockCost, type PrivateInvoiceCosts } from './private-costs';
import { PrivateCostStore } from './private-cost-store';
import { FirestoreBackup, FirestoreBackupStore, parseFirestoreBackup } from './firestore-backup';

/** اسم كل مجموعة في Firestore مقابل الحقل اللي في الحالة */
const COLLECTIONS = {
  items: 'items',
  batches: 'batches',
  sales: 'invoices',
  returns: 'returns',
  purchases: 'purchases',
  suppliers: 'suppliers',
  supplierPayments: 'supplierPayments',
  supplierReturns: 'supplierReturns',
  customers: 'customers',
  customerPayments: 'customerPayments',
  shifts: 'shifts',
  stocktakes: 'stocktakes',
  audit: 'audit',
  users: 'users',
} as const;

type ArrayKey = keyof typeof COLLECTIONS;

const SETTINGS_DOC = 'main';

/** المجموعات اللي بتكبر كل يوم — بنحمّل منها نافذة زمنية بدل الكل */
const WINDOWED: Record<string, { field: string }> = {
  invoices: { field: 'createdAt' },
  audit: { field: 'at' },
};
/** عدد المستندات المحمّلة افتراضيًا من كل مجموعة كبيرة (الأحدث) */
const WINDOW_SIZE = 300;

const PENDING_KEY = 'eh-offline-pending';

function readPendingIds(): string[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PENDING_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writePendingIds(ids: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PENDING_KEY, JSON.stringify(ids));
  } catch { /* ignore */ }
}

@Injectable({ providedIn: 'root' })
export class Db {
  /**
   * وضع الديمو: النظام كامل ببيانات جاهزة، وكل كتابة بتفضل في جلسة التاب بس.
   * مفيش أي قراءة أو كتابة على Firestore في الوضع ده.
   */
  readonly demo = isDemoSession();

  private state = signal<DbState>(this.demo ? (readDemoSnapshot()?.state ?? buildSeed()) : buildSeed());

  /** بيانات الديمو اللي مش جزء من DbState (صرف الروشتات، التأمين، النسخ) */
  private demoDispensing: DispensingRecord[] = [];
  private demoPlans: InsurancePlan[] = [];
  private demoClaims: DraftClaim[] = [];
  private demoBackups: Array<{ meta: BackupMeta; payload: string }> = [];

  constructor() {
    if (!this.demo) return;
    const snap = readDemoSnapshot();
    this.storeId = DEMO_STORE_ID;
    this.writable = true;
    this.canReadPurchases = true;
    this.canReadUsers = true;
    this.canReadAudit = true;
    this.demoDispensing = (snap?.dispensing ?? []) as DispensingRecord[];
    this.demoPlans = (snap?.plans ?? []) as InsurancePlan[];
    this.demoClaims = (snap?.claims ?? []) as DraftClaim[];
    this.demoBackups = (snap?.backups ?? []) as Array<{ meta: BackupMeta; payload: string }>;
    if (this.demoBackups.length) this.backups.set(this.demoBackups.map(b => b.meta));
  }

  /** حفظ حالة الديمو في جلسة التاب (بتتمسح أول ما الزائر يخرج أو يقفل التاب) */
  private demoSave(st: DbState): void {
    writeDemoSnapshot({
      state: st,
      dispensing: this.demoDispensing,
      plans: this.demoPlans,
      claims: this.demoClaims,
      backups: this.demoBackups,
    });
  }

  /** آخر نسخة اتكتبت على Firestore (عشان نكتب الفرق بس) */
  private written: Record<string, Map<string, string>> = {};
  private settingsWritten = '';
  /** بداية النافذة الزمنية المحمّلة لكل مجموعة كبيرة (invoices/audit) */
  loadedFrom: Record<string, string> = {};

  /** الواجهة بتقفل الكتابة لحساب العرض فقط — والقواعد على السيرفر هي اللي بتمنع فعليًا */
  writable = false;

  /** الصيدلية الحالية — كل بيانات التشغيل تحت stores/{storeId}/… */
  storeId = '';

  // ---------- الوضع المحلي ----------
  /** المحرك: البيانات أصلها على الجهاز. null = الوضع القديم (Firestore) */
  localEngine: LocalEngine | null = null;
  readonly localMode = signal(false);

  ensureDeviceId(): string {
    let id = localStorage.getItem('eh-device-id') ?? '';
    if (!id) {
      id = 'dev-' + Math.random().toString(36).slice(2, 8);
      localStorage.setItem('eh-device-id', id);
    }
    return id;
  }

  async enableLocal(deviceId: string, storeId = 'local'): Promise<void> {
    this.storeId = storeId;
    this.localEngine = await LocalEngine.open({
      storeId,
      deviceId,
      collections: COLLECTIONS as unknown as Record<string, string>,
      settingsDoc: SETTINGS_DOC,
      seed: () => buildSeed(),
      snapshotMaps: (st) => this.snapshotMaps(st),
      settingsJson: (st) => this.settingsJson(st),
      applyState: (st) => {
        this.written = this.snapshotMaps(st);
        this.settingsWritten = this.settingsJson(st);
        this.state.set(st);
        this.ready.set(true);
      },
    });
    this.localMode.set(true);
  }

  private storeCol(name: string) {
    return collection(fbDb, 'stores', this.storeId, name);
  }

  private storeDoc(name: string, id: string) {
    return doc(fbDb, 'stores', this.storeId, name, id);
  }

  /** مين مسموح له يقرأ المشتريات (أسعار الشراء) وقائمة المستخدمين — نفس قواعد Firestore */
  canReadPurchases = false;
  canReadCost = false;
  /** تعليم أثر الفحص للمدير بس (نفس شرط القواعد على السيرفر: role == admin) */
  canManageTestEffect = false;
  canReadInvoices = true;
  canReadShifts = true;
  canDispense = true;
  private readonly batchCosts = signal<ReadonlyMap<string, number>>(new Map());
  private readonly itemCosts = signal<ReadonlyMap<string, number>>(new Map());
  private readonly oldInvoiceCosts = signal<ReadonlyMap<string, PrivateInvoiceCosts>>(new Map());
  private get separateCosts(): boolean { return !this.demo && !this.localEngine; }

  clearPrivateCosts(): void {
    this.batchCosts.set(new Map());
    this.itemCosts.set(new Map());
    this.oldInvoiceCosts.set(new Map());
  }

  private async loadPrivateCosts(sales: readonly Sale[], stock = true): Promise<void> {
    const storeId = this.storeId;
    const uid = fbAuth.currentUser?.uid;
    if (!this.separateCosts || !this.canReadCost || !uid) return;
    const api = new PrivateCostStore(fbDb, storeId);
    const ids = sales.filter(s => !this.oldInvoiceCosts().has(s.id)).map(s => s.id);
    try {
      const [inventory, archives] = await Promise.all([stock ? api.readStockCosts() : null, api.readHistoricalInvoices(ids)]);
      if (this.storeId !== storeId || fbAuth.currentUser?.uid !== uid || !this.canReadCost) return;
      if (inventory) {
        this.batchCosts.set(inventory.batches);
        this.itemCosts.set(inventory.items);
      }
      this.oldInvoiceCosts.update(prev => new Map([...prev, ...archives]));
    } catch { /* Cost reporting stays unknown without a verified private read. */ }
  }

  private stockWithCosts<T extends { id: string; buyPrice: number }>(records: T[], key: 'items' | 'batches'): T[] {
    if (!this.separateCosts) return records;
    const prices = this.canReadCost ? (key === 'items' ? this.itemCosts() : this.batchCosts()) : new Map<string, number>();
    return records.map(row => {
      const { buyPrice, ...data } = row;
      const cost = prices.get(row.id);
      // لو مفيش صف في الأرشيف، بنحتفظ بالتكلفة اللي على المستند نفسه لحد ما تتأرشف — بدل ما تختفي من الذاكرة
      if (cost !== undefined) return { ...data, buyPrice: cost } as T;
      if (this.canReadCost && typeof buyPrice === 'number') return { ...data, buyPrice } as T;
      return { ...data } as T;
    });
  }
  canReadUsers = false;
  canReadAudit = false;

  readonly ready = signal(false);
  readonly syncError = signal('');
  /** قائمة النسخ الاحتياطية المحفوظة على السيرفر */
  readonly backups = signal<BackupMeta[]>([]);

  /** اشتراكات المزامنة اللحظية (onSnapshot) */
  private subs: Unsubscribe[] = [];
  /**
   * فواتير اتسجلت على الجهاز ولسه ما وصلتش السيرفر (أرقامها OFF).
   * بتتسجل في localStorage عشان تفضل معروفة حتى لو التاب اتقفل قبل الرفع.
   */
  readonly pendingOffline = signal<string[]>(readPendingIds());

  private markPending(id: string) {
    const list = this.pendingOffline().slice();
    if (!list.includes(id)) list.push(id);
    this.pendingOffline.set(list);
    writePendingIds(list);
  }

  private clearPending(ids: string[]) {
    if (!ids.length) return;
    const set = new Set(ids);
    const list = this.pendingOffline().filter(x => !set.has(x));
    this.pendingOffline.set(list);
    writePendingIds(list);
  }

  /** المستمعات متوقفة مؤقتًا لأن التاب في الخلفية — توفير قراءات الخطة المجانية */
  private listenersOff = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityWatched = false;

  readonly data = this.state.asReadonly();
  readonly items = computed(() => this.state().items);
  readonly stocktakes = computed(() => this.state().stocktakes ?? []);
  readonly batches = computed(() => this.state().batches);
  readonly sales = computed(() => this.state().sales);
  readonly returns = computed(() => this.state().returns);
  readonly purchases = computed(() => this.state().purchases);
  readonly suppliers = computed(() => this.state().suppliers);
  readonly customers = computed(() => this.state().customers);
  readonly customerPayments = computed(() => this.state().customerPayments);
  readonly users = computed(() => this.state().users);
  readonly shifts = computed(() => this.state().shifts);
  readonly auditLog = computed(() => this.state().audit);
  readonly sessionReceipts = signal<AuditEntry[]>([]);
  /** الفواتير السارية (بدون الملغاة) — كل التقارير بتتحسب عليها */
  readonly validSales = computed(() => this.state().sales.filter(s => !s.voided));
  readonly settings = computed(() => this.state().settings);

  /** بيتنادى بعد كل حفظ ناجح — بيشغّل النسخة اللحظية على الجهاز */
  onWrite?: () => void;

  private async commit(next: DbState): Promise<boolean> {
    this.state.set(next);
    const ok = await this.flush(next);
    if (ok) this.onWrite?.();
    return ok;
  }

  private patch(part: Partial<DbState>): Promise<boolean> {
    return this.commit({ ...this.state(), ...part });
  }

  /**
   * زي commit بس بيرمي خطأ لو الحفظ على السيرفر فشل.
   * أي شاشة بتوري «تم» لازم تستخدم دي، عشان مايبقاش فيه نجاح كداب.
   */
  async save(next: DbState): Promise<void> {
    const ok = await this.commit(next);
    if (!ok) throw new Error(this.syncError() || 'الحفظ على السيرفر فشل — جرّب تاني');
  }

  // ---------- التحميل من Firestore ----------
  async loadAll(): Promise<void> {
    if (this.demo) {
      // الديمو مش محتاج سيرفر — البيانات جاهزة في الذاكرة
      this.ready.set(true);
      return;
    }
    // الوضع المحلي: الأصل على الجهاز
    if (this.localEngine) {
      await this.localEngine.hydrate();
      return;
    }
    const entries = Object.entries(COLLECTIONS) as Array<[ArrayKey, string]>;
    const allowed = (key: ArrayKey) =>
      key === 'purchases' ? this.canReadPurchases
        : ['supplierPayments','supplierReturns','stocktakes'].includes(key) ? this.canReadCost
        : ['sales','returns'].includes(key) ? this.canReadInvoices
        : key === 'shifts' ? this.canReadShifts
        : key === 'users' ? this.canReadUsers
          : key === 'audit' ? this.canReadAudit
            : true;
    const wanted = entries.filter(([key]) => allowed(key));
    const snaps = await Promise.all(wanted.map(([key, col]) => key === 'users'
      ? getDocs(query(collection(fbDb, 'users'), where('storeId', '==', this.storeId)))
      : WINDOWED[col]
        ? getDocs(query(this.storeCol(col), orderBy(WINDOWED[col].field, 'desc'), limit(WINDOW_SIZE)))
        : getDocs(this.storeCol(col))));
    const next: Partial<Record<ArrayKey, unknown[]>> = {};
    wanted.forEach(([key], idx) => {
      next[key] = snaps[idx].docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
    });
    for (const [key, col] of wanted) {
      if (!WINDOWED[col]) continue;
      const arr = ((next[key] ?? []) as Array<Record<string, unknown>>);
      const oldest = arr.reduce((m, d) => {
        const v = String(d[WINDOWED[col].field] ?? '');
        return v && (!m || v < m) ? v : m;
      }, '');
      this.loadedFrom[col] = oldest;
    }

    const sSnap = await getDoc(this.storeDoc('settings', SETTINGS_DOC));
    const sData = (sSnap.exists() ? sSnap.data() : null) as
      | { settings?: Settings; invoiceSeq?: number; seededAt?: string; version?: number }
      | null;

    const fallback = buildSeed();
    this.clearPrivateCosts();
    await this.loadPrivateCosts((next.sales ?? []) as Sale[]);
    const st: DbState = {
      version: sData?.version ?? SEED_VERSION,
      seededAt: sData?.seededAt ?? new Date().toISOString(),
      items: this.stockWithCosts((next.items ?? []) as Item[], 'items'),
      batches: this.stockWithCosts((next.batches ?? []) as Batch[], 'batches'),
      sales: (next.sales ?? []) as Sale[],
      returns: (next.returns ?? []) as ReturnDoc[],
      purchases: (next.purchases ?? []) as Purchase[],
      suppliers: (next.suppliers ?? []) as Supplier[],
      supplierPayments: (next.supplierPayments ?? []) as SupplierPayment[],
      supplierReturns: (next.supplierReturns ?? []) as SupplierReturn[],
      customers: (next.customers ?? []) as Customer[],
      customerPayments: (next.customerPayments ?? []) as CustomerPayment[],
      shifts: (next.shifts ?? []) as Shift[],
      stocktakes: (next.stocktakes ?? []) as Stocktake[],
      audit: (next.audit ?? []) as AuditEntry[],
      users: ((next.users ?? []) as User[]).length ? ((next.users ?? []) as User[]) : fallback.users,
      settings: sData?.settings ?? fallback.settings,
      invoiceSeq: sData?.invoiceSeq ?? 1,
    };

    // قاعدة فاضية + الحساب بيقدر يكتب (مدير) → نزرع بيانات الديمو مرة واحدة
    if (!st.items.length && this.writable) {
      const fresh = buildSeed();
      this.state.set(fresh);
      this.written = {};
      this.settingsWritten = '';
      this.flush(fresh, true);
      this.ready.set(true);
      this.listen();
      this.watchVisibility();
      return;
    }

    this.written = this.snapshotMaps(st);
    this.settingsWritten = this.settingsJson(st);
    this.state.set(st);
    this.ready.set(true);
    this.listen();
    this.watchVisibility();
  }

  /** مزامنة لحظية: أي تغيير على Firestore (من جهاز تاني) بيوصل هنا فورًا */
  private listen() {
    // الوضع المحلي: مفيش مستمعات Firestore — المزامنة بتيجي من محرك درايف
    if (this.localEngine) return;
    if (this.demo) return;
    this.unlisten();
    this.listenersOff = false;
    for (const [key, col] of Object.entries(COLLECTIONS) as Array<[ArrayKey, string]>) {
      if (col === COLLECTIONS.users && !this.canReadUsers) continue;
      if (col === COLLECTIONS.purchases && !this.canReadPurchases) continue;
      if (col === COLLECTIONS.audit && !this.canReadAudit) continue;
      if ((key === 'sales' || key === 'returns') && !this.canReadInvoices) continue;
      if (key === 'shifts' && !this.canReadShifts) continue;
      if (['supplierPayments','supplierReturns','stocktakes'].includes(col) && !this.canReadCost) continue;
      const win = WINDOWED[col];
      const colRef = key === 'users'
        ? query(collection(fbDb, 'users'), where('storeId', '==', this.storeId))
        : win
          ? (this.loadedFrom[col]
            ? query(this.storeCol(col), where(win.field, '>=', this.loadedFrom[col]))
            : query(this.storeCol(col), orderBy(win.field, 'desc'), limit(WINDOW_SIZE)))
          : this.storeCol(col);
      this.subs.push(onSnapshot(
        colRef,
        snap => {
          let arr: Array<Record<string, unknown> & { id:string }> = snap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
          if (key === 'items' || key === 'batches') arr = this.stockWithCosts(arr as Array<{ id:string; buyPrice:number }>, key);
          if (key === 'sales') void this.loadPrivateCosts(arr as unknown as Sale[], false);
          // المجموعات الكبيرة: بنضيف/بنحدّث اللي في النافذة ونسيب الأقدم المحمّل زي ما هو
          const merged = win ? this.mergeById((this.state() as unknown as Record<string, Array<{ id: string }>>)[key] ?? [], arr) : arr;
          const m = new Map<string, string>();
          for (const e of merged) m.set(e['id'] as string, JSON.stringify(this.sharedSnapshotRow(e, key)));
          this.written[col] = m;
          this.state.set({ ...this.state(), [key]: merged } as DbState);
          // الفواتير الأوفلاين اللي وصلت السيرفر خلاص: نشيلها من العدّاد
          if (col === COLLECTIONS.sales && !snap.metadata.fromCache) {
            const ids = snap.docs.map(d => d.id);
            this.clearPending(ids.filter(id => this.pendingOffline().includes(id)));
          }
        },
        () => { /* مفيش صلاحية قراءة لهذه المجموعة */ },
      ));
    }
    if (this.canReadCost) {
      const storeId = this.storeId;
      const actor = fbAuth.currentUser?.uid;
      this.subs.push(onSnapshot(query(this.storeCol('privateCosts'), where('source', 'in', ['items', 'batches'])), snapshot => {
        if (!this.canReadCost || this.storeId !== storeId || fbAuth.currentUser?.uid !== actor) return;
        const items = new Map<string, number>();
        const batches = new Map<string, number>();
        const written = new Map<string, string>();
        for (const d of snapshot.docs) {
          const { buyPrice, id, source } = d.data();
          if (typeof id !== 'string' || typeof buyPrice !== 'number' || !Number.isFinite(buyPrice) || buyPrice < 0 ||
              (source !== 'items' && source !== 'batches') || d.id !== `${source}:${id}`) continue;
          (source === 'items' ? items : batches).set(id, buyPrice);
          written.set(d.id, JSON.stringify({ source, id, buyPrice }));
        }
        this.written['privateCosts'] = written;
        this.itemCosts.set(items);
        this.batchCosts.set(batches);
        const st = this.state();
        this.state.set({ ...st, items:this.stockWithCosts(st.items,'items'), batches:this.stockWithCosts(st.batches,'batches') });
      }, () => { this.clearPrivateCosts(); }));
    }
    if (this.canReadUsers) {
      this.subs.push(onSnapshot(
        query(this.storeCol('settings'), where('kind', '==', 'backup')),
        snap => {
          const list = snap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id }) as unknown as BackupMeta);
          list.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
          this.backups.set(list);
        },
        () => { /* مفيش صلاحية */ },
      ));
    }
    this.subs.push(onSnapshot(
      this.storeDoc('settings', SETTINGS_DOC),
      snap => {
        if (!snap.exists()) return;
        const d = snap.data() as { settings?: Settings; invoiceSeq?: number; seededAt?: string; version?: number };
        this.state.set({
          ...this.state(),
          settings: d.settings ?? this.state().settings,
          invoiceSeq: d.invoiceSeq ?? this.state().invoiceSeq,
          seededAt: d.seededAt ?? this.state().seededAt,
        });
        // بنسجّل الشكل بعد التطبيع: مستند الإعدادات اللي شكله مختلف عن اللي التطبيق بيفهمه
        // مايتعادش كتابته لوحده، وإلا أول عملية كتابة لأي مستخدم غير مدير هتترفض كلها.
        this.settingsWritten = this.settingsJson(this.state());
      },
      () => { /* ignore */ },
    ));
  }

  /**
   * التاب اللي في الخلفية بيوقف المزامنة اللحظية بعد دقيقة.
   * الصيدلية بتسيب النظام مفتوح اليوم كله، وكل مستمع شغال بيقرأ من Firestore مع أي تغيير —
   * ده أكبر بند في فاتورة الخطة المجانية. أول ما التاب يرجع يشتغل، المزامنة ترجع لوحدها.
   */
  watchVisibility() {
    if (this.demo) return;
    if (this.visibilityWatched || typeof document === 'undefined') return;
    this.visibilityWatched = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (this.hideTimer) clearTimeout(this.hideTimer);
        this.hideTimer = setTimeout(() => {
          this.hideTimer = null;
          this.unlisten();
          this.listenersOff = true;
        }, 60000);
        return;
      }
      if (this.hideTimer) {
        clearTimeout(this.hideTimer);
        this.hideTimer = null;
      }
      if (this.listenersOff) this.listen();
    });
  }

  /** المزامنة اللحظية شغالة دلوقتي ولا متوقفة لأن التاب في الخلفية */
  syncLive = () => !this.listenersOff;

  private mergeById<T extends { id: string }>(base: T[], incoming: T[]): T[] {
    const map = new Map<string, T>();
    for (const e of base) map.set(e.id, e);
    for (const e of incoming) map.set(e.id, e);
    return Array.from(map.values());
  }

  /** تحميل دفعة أقدم من مجموعة كبيرة (فواتير/سجل) */
  async loadOlder(col: 'invoices' | 'audit'): Promise<number> {
    if (this.demo) return 0;
    const win = WINDOWED[col];
    if (!win) return 0;
    const oldest = this.loadedFrom[col];
    const q = oldest
      ? query(this.storeCol(col), where(win.field, '<', oldest), orderBy(win.field, 'desc'), limit(WINDOW_SIZE))
      : query(this.storeCol(col), orderBy(win.field, 'desc'), limit(WINDOW_SIZE));
    const snap = await getDocs(q);
    const docs = snap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
    if (col === 'invoices') await this.loadPrivateCosts(docs as unknown as Sale[], false);
    if (!docs.length) return 0;
    const key = (Object.entries(COLLECTIONS).find(([, c]) => c === col)?.[0] ?? col) as ArrayKey;
    const current = (this.state() as unknown as Record<string, Array<{ id: string }>>)[key] ?? [];
    const merged = this.mergeById(current, docs as unknown as Array<{ id: string }>);
    const earliest = docs.reduce((m, d) => {
      const v = String((d as Record<string, unknown>)[win.field] ?? '');
      return v && (!m || v < m) ? v : m;
    }, oldest ?? '');
    this.loadedFrom[col] = earliest;
    this.state.set({ ...this.state(), [key]: merged } as DbState);
    const m = new Map<string, string>();
    for (const e of merged) m.set(e.id, JSON.stringify(this.sharedSnapshotRow(e as Record<string, unknown>, key)));
    this.written[col] = m;
    return docs.length;
  }

  /** ضمان إن كل بيانات الفترة دي محمّلة قبل أي حساب (تقارير مثلًا) */
  async ensureRange(col: 'invoices' | 'audit', fromISO: string): Promise<void> {
    if (this.demo) return;
    const win = WINDOWED[col];
    if (!win) return;
    const oldest = this.loadedFrom[col];
    if (oldest && fromISO >= oldest) return;
    const snap = await getDocs(query(this.storeCol(col), where(win.field, '>=', fromISO)));
    const docs = snap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
    if (col === 'invoices') await this.loadPrivateCosts(docs as unknown as Sale[], false);
    const key = (Object.entries(COLLECTIONS).find(([, c]) => c === col)?.[0] ?? col) as ArrayKey;
    const current = (this.state() as unknown as Record<string, Array<{ id: string }>>)[key] ?? [];
    const merged = this.mergeById(current, docs as unknown as Array<{ id: string }>);
    if (!oldest || fromISO < oldest) this.loadedFrom[col] = fromISO;
    this.state.set({ ...this.state(), [key]: merged } as DbState);
    const m = new Map<string, string>();
    for (const e of merged) m.set(e.id, JSON.stringify(this.sharedSnapshotRow(e as Record<string, unknown>, key)));
    this.written[col] = m;
  }

  /** بداية النافذة المحمّلة لمجموعة كبيرة */
  loadedFromOf(col: 'invoices' | 'audit'): string {
    return this.loadedFrom[col] ?? '';
  }

  unlisten() {
    this.subs.forEach(u => u());
    this.subs = [];
  }

  /** كلمة المرور مش بتتخزن على السيرفر — المصدر هو Firebase Auth */
  private clean(e: Record<string, unknown>): Record<string, unknown> {
    const { password, ...rest } = e ?? {};
    return rest;
  }

  private sharedSnapshotRow(row: Record<string, unknown>, key: ArrayKey): Record<string, unknown> {
    const clean = this.clean(row);
    if (!this.separateCosts) return clean;
    if (key === 'items' || key === 'batches') {
      // لو فيه تكلفة في المستند والجلسة دي مش مسموح لها تأرشفها، بنرفض الكتابة بدل ما التكلفة تضيع
      if (!this.canReadCost && typeof clean['buyPrice'] === 'number') {
        throw new Error('التكلفة مش هتتأرشف من الجلسة دي — العملية اتوقفت عشان التكلفة ما تضيعش');
      }
      return splitStockCost(clean).shared;
    }
    if (key === 'sales') return { ...splitInvoiceCosts(clean as { lines: SaleLine[] }).shared, costSchema: 2 };
    return clean;
  }

  private snapshotMaps(st: DbState): Record<string, Map<string, string>> {
    const out: Record<string, Map<string, string>> = {};
    const privateStock = new Map<string, string>();
    for (const [key, col] of Object.entries(COLLECTIONS) as Array<[ArrayKey, string]>) {
      const arr = ((st as unknown as Record<string, unknown[]>)[key] ?? []) as Array<Record<string, unknown>>;
      const m = new Map<string, string>();
      for (const e of arr) {
        if (!e || typeof e['id'] !== 'string' || !e['id']) continue;
        m.set(e['id'], JSON.stringify(this.sharedSnapshotRow(e, key)));
        if (this.separateCosts && this.canReadCost && (key === 'items' || key === 'batches') && typeof e['buyPrice'] === 'number') {
          const { cost } = splitStockCost(e);
          privateStock.set(`${key}:${e['id']}`, JSON.stringify({ source:key, id:e['id'], buyPrice:cost }));
        }
      }
      out[col] = m;
    }
    if (this.separateCosts && this.canReadCost) out['privateCosts'] = privateStock;
    return out;
  }

  private settingsJson(st: DbState): string {
    return JSON.stringify({ settings: st.settings, invoiceSeq: st.invoiceSeq, seededAt: st.seededAt, version: st.version });
  }

  /** بيكتب الفرق بين الحالة الحالية وآخر نسخة اتكتبت (مش كل حاجة كل مرة) */
  private flush(st: DbState, force = false): Promise<boolean> {
    if (this.demo) {
      this.demoSave(st);
      return Promise.resolve(true);
    }
    if (!this.writable) return Promise.resolve(false);

    const target = this.snapshotMaps(st);
    const ops: Array<{ path: string; data?: Record<string, unknown> }> = [];

    for (const [col, map] of Object.entries(target)) {
      // مجموعة users بتتدار من لوحة Firebase (الحساب الحقيقي في Auth) — مش بنكتبها من التطبيق
      if (col === COLLECTIONS.users) continue;
      const prev = force ? new Map<string, string>() : (this.written[col] ?? new Map<string, string>());
      for (const [id, json] of map) {
        if (prev.get(id) !== json) ops.push({ path: `${col}/${id}`, data: JSON.parse(json) as Record<string, unknown> });
      }
      if (!force) {
        // الفواتير والسجل عمرهم ما بيتحذفوا من التطبيق (إلغاء/عكس بالحركة) —
        // وكمان هم محمّلين بنافذة، فمينفعش نعتبر اللي بره النافذة محذوف
        if (!WINDOWED[col] && col !== 'privateCosts') {
          for (const id of prev.keys()) {
            if (!map.has(id)) ops.push({ path: `${col}/${id}` });
          }
        }
      }
    }

    const sJson = this.settingsJson(st);
    if (force || sJson !== this.settingsWritten) {
      ops.push({ path: `settings/${SETTINGS_DOC}`, data: JSON.parse(sJson) as Record<string, unknown> });
    }

    this.written = target;
    this.settingsWritten = sJson;

    if (!ops.length) return Promise.resolve(true);
    return this.push(ops);
  }

  private push(ops: Array<{ path: string; data?: Record<string, unknown> }>): Promise<boolean> {
    // الوضع المحلي: الكتابة على الجهاز أولًا، والرفع مسؤولية محرك المزامنة
    if (this.localEngine) {
      this.localEngine.write(ops, (m) => this.syncError.set(m));
      return Promise.resolve(true);
    }
    const groups = new Map<string, typeof ops>();
    for (const op of ops) {
      const counterpart = /^privateCosts\/(items|batches):(.+)$/.exec(op.path);
      const key = counterpart ? `${counterpart[1]}/${counterpart[2]}` : op.path;
      const group = groups.get(key) ?? [];
      group.push(op);
      groups.set(key, group);
    }
    const chunks: Array<typeof ops> = [[]];
    for (const group of groups.values()) {
      if (chunks.at(-1)!.length + group.length > 400) chunks.push([]);
      chunks.at(-1)!.push(...group);
    }
    return (async () => {
      try {
        for (const chunk of chunks) {
          const b = writeBatch(fbDb);
          for (const op of chunk) {
            const ref = doc(fbDb, `stores/${this.storeId}/${op.path}`);
            if (op.data) b.set(ref, op.data);
            else b.delete(ref);
          }
          await b.commit();
        }
        this.syncError.set('');
        return true;
      } catch (e) {
        this.written = {};
        this.settingsWritten = '';
        this.syncError.set((e as Error)?.message || 'فشل حفظ البيانات على السيرفر');
        console.error('Firestore sync failed', e);
        return false;
      }
    })();
  }

  // ---------- استعلامات ----------
  item(id: string): Item | undefined {
    return this.state().items.find(i => i.id === id);
  }

  stockOf(itemId: string): number {
    return this.state().batches
      .filter(b => b.itemId === itemId)
      .reduce((s, b) => s + Math.max(0, b.qty), 0);
  }

  /** الكمية القابلة للبيع: الدفعات غير المنتهية فقط */
  sellableStockOf(itemId: string): number {
    return this.state().batches
      .filter(b => b.itemId === itemId && daysUntil(b.expiry) >= 0)
      .reduce((s, b) => s + Math.max(0, b.qty), 0);
  }

  /** تعريف واحد للتنبيهات — نفس الرقم في الشارة والصفحة واللوحة */
  alertSummary(): { low: number; expired: number; soon: number; total: number } {
    const low = this.lowStockItems().length;
    const expired = this.expiredBatches().length;
    const soon = this.expiringBatches().filter(b => daysUntil(b.expiry) >= 0).length;
    return { low, expired, soon, total: low + expired + soon };
  }

  /** كمية منتهية الصلاحية متبقية في المخزون */
  expiredStockOf(itemId: string): number {
    return this.state().batches
      .filter(b => b.itemId === itemId && daysUntil(b.expiry) < 0)
      .reduce((s, b) => s + Math.max(0, b.qty), 0);
  }

  batchesOf(itemId: string): Batch[] {
    return this.state().batches
      .filter(b => b.itemId === itemId)
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  stockStatus(itemId: string): 'out' | 'low' | 'ok' {
    const it = this.item(itemId);
    const s = this.stockOf(itemId);
    if (!it) return 'ok';
    if (s <= 0) return 'out';
    if (s <= it.minStock) return 'low';
    return 'ok';
  }

  /** الدفعات الصالحة القريبة من الانتهاء */
  expiringBatches(days?: number): Batch[] {
    const limit = days ?? this.state().settings.expiryAlertDays;
    return this.state().batches
      .filter(b => b.qty > 0 && daysUntil(b.expiry) <= limit)
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  expiredBatches(): Batch[] {
    return this.state().batches
      .filter(b => b.qty > 0 && daysUntil(b.expiry) < 0)
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  lowStockItems(): Item[] {
    return this.state().items.filter(i => i.active && this.stockOf(i.id) <= i.minStock);
  }

  /** الكمية اللي اترجعت فعلاً من صنف معين في فاتورة معينة */
  returnedQty(saleId: string, itemId: string): number {
    return this.state().returns
      .filter(r => r.saleId === saleId)
      .reduce((sum, r) => sum + r.lines.filter(l => l.itemId === itemId).reduce((a, l) => a + l.qty, 0), 0);
  }

  /** الكمية المباعة من صنف في فاتورة (كل السطور) */
  soldQty(saleId: string, itemId: string): number {
    const sale = this.state().sales.find(s => s.id === saleId);
    if (!sale) return 0;
    return sale.lines.filter(l => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);
  }

  /** المتاح للمرتجع = المباع − اللي اترجع قبل كده */
  returnableQty(saleId: string, itemId: string): number {
    return Math.max(0, this.soldQty(saleId, itemId) - this.returnedQty(saleId, itemId));
  }

  returnsOfSale(saleId: string): ReturnDoc[] {
    return this.state().returns.filter(r => r.saleId === saleId);
  }

  /** المقارنة بالأرقام (epoch) مش بالنصوص — عشان التوقيت المحلي ما يزحلقش الفواتير */
  salesBetween(fromISO: string, toISO: string): Sale[] {
    const from = Date.parse(fromISO);
    const to = Date.parse(toISO);
    return this.state().sales.filter(s => {
      if (s.voided) return false;
      const t = Date.parse(s.createdAt);
      return t >= from && t <= to;
    });
  }

  profitOf(sale: Sale): number | null {
    const cost = this.separateCosts
      ? this.canReadCost ? invoiceCost(sale.lines, this.oldInvoiceCosts().get(sale.id), this.batchCosts()) : null
      : sale.lines.reduce((a, l) => a + l.qty * l.cost, 0);
    return cost === null ? null : sale.total - cost;
  }

  /** تكلفة الوحدة المباعة من سطر فاتورة (بتحل التكلفة المنفصلة/الأرشيف) */
  saleUnitCost(sale: Sale, itemId: string): number | null {
    const index = sale.lines.findIndex(l => l.itemId === itemId);
    if (index < 0) return null;
    const line = sale.lines[index];
    const qty = line.qty || 1;
    if (!this.separateCosts) return line.cost;
    if (!this.canReadCost) return null;
    const archive = this.oldInvoiceCosts().get(sale.id);
    const total = invoiceCost([line], archive
      ? { invoiceId: sale.id, unitCosts: [archive.unitCosts[index] ?? null] } : undefined, this.batchCosts());
    return total === null ? null : total / qty;
  }

  /** تكلفة البضاعة اللي رجعت: بتقلل الربح الصافي بقدر ما أثرها */
  returnCost(r: ReturnDoc): { cost: number; known: boolean } {
    const sale = r.saleId ? this.state().sales.find(s => s.id === r.saleId) : undefined;
    let cost = 0;
    let known = true;
    for (const l of r.lines) {
      let unit = l.cost;
      if (unit === undefined && sale) {
        const fromSale = this.saleUnitCost(sale, l.itemId);
        if (fromSale !== null) unit = fromSale;
      }
      if (unit === undefined && this.canReadCost) {
        const item = this.item(l.itemId);
        if (item && typeof item.buyPrice === 'number') unit = item.buyPrice / Math.max(1, item.unitsPerBox ?? 1);
      }
      if (unit === undefined) { known = false; unit = 0; }
      cost += l.qty * unit;
    }
    return { cost: round2(cost), known };
  }

  profitFor(sales: readonly Sale[]): number | null {
    let result = 0;
    for (const sale of sales) {
      const profit = this.profitOf(sale);
      if (profit === null) return null;
      result += profit;
    }
    return result;
  }

  topItems(sales: Sale[], limit = 8): Array<{ itemId: string; name: string; qty: number; revenue: number; profit: number | null }> {
    const map = new Map<string, { itemId:string; name:string; qty:number; revenue:number; profit:number | null }>();
    for (const sale of sales) {
      sale.lines.forEach((line, index) => {
        const cur = map.get(line.itemId) ?? { itemId:line.itemId, name:line.name, qty:0, revenue:0, profit:0 };
        const net = line.netTotal ?? line.qty * line.price;
        cur.qty += line.qty;
        cur.revenue += net;
        const archive = this.oldInvoiceCosts().get(sale.id);
        const cost = !this.separateCosts ? line.qty * line.cost : !this.canReadCost ? null : invoiceCost([line], archive
          ? { invoiceId:sale.id, unitCosts:[archive.unitCosts[index] ?? null] } : undefined, this.batchCosts());
        cur.profit = cur.profit === null || cost === null ? null : cur.profit + net - cost;
        map.set(line.itemId, cur);
      });
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, limit);
  }

  // ---------- العملاء والآجل ----------
  customer(id: string): Customer | undefined {
    return this.state().customers.find(c => c.id === id);
  }

  /** رصيد العميل المدين (موجب = عليه فلوس) */
  balanceOf(customerId: string): number {
    const sales = this.state().sales.filter(s => s.customerId === customerId);
    const creditSales = sales.filter(s => s.payment === 'credit');
    const due = creditSales.reduce((a, s) => a + (s.total - s.paid) - s.returnedTotal, 0);
    const paid = this.state().customerPayments.filter(p => p.customerId === customerId).reduce((a, p) => a + p.amount, 0);
    return Math.max(0, Math.round((due - paid) * 100) / 100);
  }

  totalReceivables(): number {
    return this.state().customers.reduce((a, c) => a + this.balanceOf(c.id), 0);
  }

  saveCustomer(c: Customer) {
    const customers = this.state().customers.slice();
    const i = customers.findIndex(x => x.id === c.id);
    if (i >= 0) customers[i] = { ...c };
    else customers.unshift({ ...c, id: c.id || uid('cus-') });
    this.patch({ customers });
  }

  deleteCustomer(id: string) {
    if (this.balanceOf(id) > 0) throw new Error('مينفعش تحذف عميل عليه رصيد — سدد الحساب الأول');
    const customers = this.state().customers.map(c => c.id === id ? { ...c, active: false } : c);
    this.patch({ customers });
  }

  addCustomerPayment(
    customerId: string, amount: number, method: PaymentMethod, note: string, userName: string,
    opts?: { userId?: string; shiftId?: string },
  ): CustomerPayment {
    if (!this.customer(customerId)) throw new Error('العميل غير موجود');
    if (!(amount > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
    const pay: CustomerPayment = {
      id: uid('pay-'),
      customerId,
      amount,
      method,
      note: note?.trim() || undefined,
      createdAt: new Date().toISOString(),
      userName,
      userId: opts?.userId,
      shiftId: opts?.shiftId,
    };
    const aud = this.makeAudit('customer.pay', 'customer', this.customer(customerId)?.name ?? customerId,
      `تحصيل ${amount} من ${this.customer(customerId)?.name ?? 'عميل'} (${paymentLabel(method)})`, userName, opts?.userId ?? '', amount);
    this.commit({
      ...this.state(),
      customerPayments: [pay, ...this.state().customerPayments],
      audit: [aud, ...this.state().audit],
    });
    return pay;
  }

  /** كشف حساب العميل: فواتير آجل (مدين) ومدفوعات ومرتجعات (دائن) */
  customerStatement(customerId: string): Array<{ date: string; type: string; ref: string; debit: number; credit: number; balance: number }> {
    const rows: Array<{ date: string; type: string; ref: string; debit: number; credit: number }> = [];
    this.state().sales.filter(s => s.customerId === customerId).forEach(s => {
      if (s.payment !== 'credit') return;
      rows.push({ date: s.createdAt, type: 'فاتورة آجل', ref: s.invoiceNo, debit: s.total - s.paid, credit: 0 });
      if (s.returnedTotal > 0) {
        rows.push({ date: s.createdAt, type: 'مرتجع', ref: s.invoiceNo, debit: 0, credit: s.returnedTotal });
      }
    });
    this.state().customerPayments.filter(p => p.customerId === customerId).forEach(p => {
      rows.push({ date: p.createdAt, type: 'دفعة', ref: p.method === 'cash' ? 'نقدي' : p.method === 'card' ? 'بطاقة' : 'محفظة', debit: 0, credit: p.amount });
    });
    rows.sort((a, b) => a.date.localeCompare(b.date));
    let bal = 0;
    return rows.map(r => {
      bal += r.debit - r.credit;
      return { ...r, balance: Math.round(bal * 100) / 100 };
    });
  }

  // ---------- الأصناف ----------
  saveItem(item: Item) {
    const items = this.state().items.slice();
    const i = items.findIndex(x => x.id === item.id);
    if (i >= 0) items[i] = { ...item };
    else items.unshift({ ...item, id: item.id || uid('it-') });
    this.patch({ items });
  }

  /** الاستلام حركة مستقلة؛ ما بنعيدش تسعير دفعة قديمة أو نكتب نجاح قبل تأكيد السيرفر. */
  async receiveStock(input: {
    itemId: string; qty: number; batchNo?: string; expiry?: string;
    supplierId?: string; buyPrice?: number; userName: string; userId: string;
  }): Promise<void> {
    const st = this.state();
    const storeId = this.storeId;
    if (!this.writable || !input.userId) throw new Error('الحساب ده مش مسموح له يسجل استلام');
    const item = st.items.find(i => i.id === input.itemId);
    if (!item?.active) throw new Error('الصنف غير موجود');
    if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error('الكمية لازم تكون أكبر من صفر');
    const perBox = Math.max(1, item.unitsPerBox ?? 1);
    const qty = round2(input.qty * perBox);
    if (!Number.isFinite(qty) || qty <= 0) throw new Error('الكمية غير صالحة');
    const expiry = (input.expiry || '').trim();
    const date = new Date(expiry + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== expiry || expiry < todayISO()) {
      throw new Error('اكتب تاريخ صلاحية صحيح من العبوة أو الباركود، وما تستلمش صنف منتهي');
    }
    if (input.buyPrice !== undefined && (!Number.isFinite(input.buyPrice) || input.buyPrice < 0)) {
      throw new Error('سعر الشراء غير صالح');
    }
    const supplier = input.supplierId ? st.suppliers.find(s => s.id === input.supplierId) : undefined;
    if (input.supplierId && !supplier) throw new Error('المورد غير موجود، اختاره من القائمة');
    const at = new Date();
    const id = uid('b-');
    const shared: Omit<Batch, 'buyPrice'> = {
      id, itemId: item.id, batchNo: input.batchNo?.trim() || 'RCV-' + ymd(at), expiry, qty,
      ...(supplier ? { supplierId: supplier.id } : {}), createdAt: at.toISOString(),
    };
    const aud = this.makeAudit('stock.receive', 'stock', item.tradeName,
      `استلام ${input.qty} ${item.unit} — تشغيلة ${shared.batchNo} — انتهاء ${expiry}${supplier ? ' — ' + supplier.name : ''}`,
      input.userName, input.userId);
    // التكلفة لازم تتأرشف مع التشغيلة في نفس المعاملة — استلام من غير تكلفة بيضيّع التكلفة أول تعديل على التشغيلة.
    // اللي مش مسموح له يشوف التكلفة (كاشير) ما ينفعش نطالبه بيها، والتشغيلة بتتسجل من غير تكلفة معروفة.
    if (input.buyPrice === undefined && this.canReadCost) {
      throw new Error('سعر الشراء مطلوب عشان تكلفة التشغيلة تتأرشف — اكتب سعر الشراء قبل الاستلام');
    }
    const buyPrice = input.buyPrice === undefined ? undefined : round2(input.buyPrice / perBox);
    if (buyPrice !== undefined && (!Number.isFinite(buyPrice) || buyPrice < 0)) throw new Error('سعر الشراء غير صالح');
    if (this.demo || this.localEngine) {
      const batch = { ...shared, buyPrice: buyPrice ?? round2(item.buyPrice / perBox) };
      this.commit({ ...st, batches: [...st.batches, batch], audit: [aud, ...st.audit] });
      return;
    }
    if (!storeId || fbAuth.currentUser?.uid !== input.userId) throw new Error('سجّل الدخول تاني قبل الاستلام');
    const paths = doc(fbDb, 'stores', storeId);
    try {
      await runTransaction(fbDb, async tx => {
        const liveItem = await tx.get(doc(paths, 'items', item.id));
        if (liveItem.data()?.['active'] !== true || Math.max(1, liveItem.data()?.['unitsPerBox'] ?? 1) !== perBox) {
          throw new Error('وحدة الصنف اتغيرت أو الصنف غير نشط. راجع بياناته الأول.');
        }
        tx.set(doc(paths, 'batches', id), shared);
        tx.set(doc(paths, 'audit', aud.id), JSON.parse(JSON.stringify(aud)));
        // الأرشفة جوه نفس المعاملة: لو فشلت، الاستلام كله يفشل (مفيش تشغيلة بتتسجل بتكلفة من غير أرشيف)
        if (buyPrice !== undefined) tx.set(doc(paths, 'privateCosts', `batches:${id}`), { source:'batches', id, buyPrice });
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') throw new Error('مقدرتش أسجل الاستلام. حسابك مش مسموح له بالعملية دي.');
      if (code === 'unavailable') throw new Error('الاستلام ما اتسجلش. اتأكد من الاتصال وحاول تاني.');
      throw error;
    }
    // Listener loads stock. Keep the confirmed event visible for a cashier who cannot read the audit collection.
    if (!this.canReadAudit && this.storeId === storeId && fbAuth.currentUser?.uid === input.userId) {
      this.sessionReceipts.update(current => [aud, ...current]);
    }
  }

  /** رصيد افتتاحي: يدخل تشغيلة أولى للصنف من غير فاتورة توريد */
  addOpeningBatch(input: { itemId: string; batchNo: string; expiry: string; qty: number; buyPrice: number; userName: string; userId?: string }): Batch {
    const st = this.state();
    const item = st.items.find(i => i.id === input.itemId);
    if (!item) throw new Error('الصنف غير موجود');
    const qty = round2(input.qty);
    if (!(qty > 0)) throw new Error('الكمية لازم تكون أكبر من صفر');
    if (!input.expiry) throw new Error('تاريخ الانتهاء مطلوب');
    const batch: Batch = {
      id: uid('b-'),
      itemId: item.id,
      batchNo: (input.batchNo || '').trim() || 'OPEN-' + ymd(new Date()),
      expiry: input.expiry,
      qty,
      buyPrice: round2(input.buyPrice) || item.buyPrice,
      createdAt: new Date().toISOString(),
    };
    const aud = this.makeAudit('stock.opening', 'stock', item.tradeName,
      `رصيد افتتاحي: ${qty} — تشغيلة ${batch.batchNo} — انتهاء ${input.expiry}`,
      input.userName, input.userId ?? '', qty * batch.buyPrice);
    this.commit({ ...st, batches: [...st.batches, batch], audit: [aud, ...st.audit] });
    return batch;
  }

  /**
   * استيراد أصناف من إكسل: بينشئ الأصناف وتشغيلاتها الافتتاحية ويسجّل حركة واحدة في السجل.
   * كل حاجة بتتحفظ مرة واحدة في الآخر (الـflush بيقسّم الكتابة على دفعات 400).
   */
  importItems(input: { rows: ImportRow[]; userName: string; userId: string }): { items: number; batches: number } {
    const st = this.state();
    const items = st.items.slice();
    const batches = st.batches.slice();
    let created = 0;
    let batched = 0;
    for (const row of input.rows) {
      const id = uid('it-');
      items.unshift({ ...row.item, id, active: true });
      created++;
      if (row.qty > 0 && row.expiry) {
        batches.push({
          id: uid('b-'),
          itemId: id,
          batchNo: row.batchNo || 'OPEN-' + ymd(new Date()),
          expiry: row.expiry,
          qty: round2(row.qty),
          buyPrice: round2(row.item.buyPrice) || 0,
          createdAt: new Date().toISOString(),
        });
        batched++;
      }
    }
    const aud = this.makeAudit('items.import', 'item', 'استيراد من إكسل',
      `${created} صنف و${batched} تشغيلة افتتاحية`, input.userName, input.userId);
    this.commit({ ...st, items, batches, audit: [aud, ...st.audit] });
    return { items: created, batches: batched };
  }

  /**
   * تحديث أسعار جماعي من ملف: كل صنف بيتسجل في سجل الحركات بقيمته القديمة والجديدة
   * (قبل/بعد) + سطر ملخّص للعملية كلها.
   */
  updatePrices(
    updates: Array<{ itemId: string; newPrice: number; newBuyPrice?: number | null }>,
    userName: string,
    userId: string,
  ): { changed: number } {
    if (!updates.length) return { changed: 0 };
    const st = this.state();
    const byId = new Map(updates.map(u => [u.itemId, u]));
    const audit: AuditEntry[] = [];
    let changed = 0;
    const items = st.items.map(it => {
      const u = byId.get(it.id);
      if (!u) return it;
      const sell = round2(u.newPrice);
      const buy = u.newBuyPrice === null || u.newBuyPrice === undefined ? it.buyPrice : round2(u.newBuyPrice);
      if (Math.abs(it.sellPrice - sell) < 0.005 && Math.abs(it.buyPrice - buy) < 0.005) return it;
      changed++;
      audit.push(this.makeAudit(
        'item.price', 'item', it.tradeName,
        `سعر البيع: ${it.sellPrice} → ${sell} · سعر الشراء: ${it.buyPrice} → ${buy}`,
        userName, userId,
      ));
      return { ...it, sellPrice: sell, buyPrice: buy };
    });
    if (!changed) return { changed: 0 };
    const summary = this.makeAudit(
      'items.price.bulk', 'item', 'تحديث أسعار من ملف',
      `${changed} صنف اتغيّر سعره`, userName, userId,
    );
    this.commit({ ...st, items, audit: [summary, ...audit, ...st.audit] });
    return { changed };
  }

  deleteItem(id: string) {
    // إخفاء الصنف بدل حذف تاريخه
    const items = this.state().items.map(i => i.id === id ? { ...i, active: false } : i);
    this.patch({ items });
  }

  restoreItem(id: string) {
    const items = this.state().items.map(i => i.id === id ? { ...i, active: true } : i);
    this.patch({ items });
  }

  // ---------- البيع ----------
  /** عداد فواتير محلي للبيع أوفلاين — أرقامه بتبدأ بـ OFF عشان متتعارضش مع أرقام السيرفر */
  private nextOfflineSeq(tag: string): number {
    const key = `eh-off-seq-${tag}`;
    let n = Number(localStorage.getItem(key) ?? '0');
    if (!Number.isSafeInteger(n) || n < 0) n = 0;
    n += 1;
    localStorage.setItem(key, String(n));
    return n;
  }

  /** بنجرّب الكتابة العادية، ولو النت قطع بنروح للطريق المحلي */
  private async withOffline<T>(online: () => Promise<T>, offline: () => Promise<T>): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return offline();
    try {
      return await online();
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (/offline|unavailable|network|Failed to get document|Failed to fetch/i.test(msg)) return offline();
      throw e;
    }
  }

  async sell(input: {
    lines: CartLine[];
    discount: number;
    discountMode?: DiscountMode;
    prescription?: { patientName: string; prescriberName: string; prescriptionRef: string };
    approveDiscount?: (write: (db: Firestore, manager: { userId: string; userName: string }) => Promise<Sale>) => Promise<Sale>;
    payments: PayLine[];
    customerName?: string;
    customerId?: string;
    shiftId?: string;
    userId: string;
    userName: string;
  }): Promise<Sale> {
    const st = this.state();
    const storeId = this.storeId;
    if (!this.writable || !storeId) throw new Error('الحساب غير مسموح له بالبيع');
    if (!input.lines.length) throw new Error('السلة فاضية');

    const controlled = input.lines.filter(line => {
      const item = st.items.find(i => i.id === line.itemId);
      return !!(item?.prescriptionRequired || item?.controlled);
    });
    const rx = input.prescription;
    if (controlled.length && (!this.canDispense || !rx ||
      [rx.patientName, rx.prescriberName, rx.prescriptionRef].some(value => !value.trim() || value.trim().length > 100))) {
      throw new Error('لازم مدير أو صيدلي يسجل اسم المريض والطبيب ورقم الروشتة قبل الصرف.');
    }

    const quote = quoteDiscounts(input.lines, input.discount, input.discountMode ?? 'amount');
    const limit = discountLimit(st.settings.discountLimitPercent);
    const needsApproval = quote.overLimit(limit);
    if (needsApproval && !input.approveDiscount) throw new Error('الخصم فوق الحد المسموح. اطلب اعتماد المدير.');

    const pays: PayLine[] = (input.payments ?? [])
      .filter(p => p && p.amount > 0)
      .map(p => ({ method: p.method, amount: round2(p.amount) }));
    if (!pays.length && !input.customerId && quote.total > 0) throw new Error('حدد طريقة الدفع والمبلغ');

    const batches = st.batches.map(b => ({ ...b }));
    const lines: SaleLine[] = [];

    for (const cl of input.lines) {
      const item = st.items.find(i => i.id === cl.itemId);
      if (!item) throw new Error('صنف غير موجود');
      const perBox = Math.max(1, item.unitsPerBox ?? 1);
      const needUnits = round2(cl.unit === 'unit' ? cl.qty : cl.qty * perBox);
      const available = batches
        .filter(b => b.itemId === cl.itemId && daysUntil(b.expiry) >= 0)
        .reduce((s2, b) => s2 + Math.max(0, b.qty), 0);
      if (available <= 0) {
        throw new Error(`«${item.tradeName}» منتهي الصلاحية أو غير متوفر — ممنوع البيع`);
      }
      if (needUnits > available) {
        const availBoxes = perBox > 1 ? ` (${round2(available / perBox)} ${item.unit})` : '';
        throw new Error(`الكمية الصالحة المتاحة من «${item.tradeName}» هي ${round2(available)} ${item.smallUnit ?? 'وحدة'}${availBoxes} فقط`);
      }
      let left = needUnits;
      let cost = 0;
      const allocs: Array<{ batchId: string; qty: number }> = [];
      const pool = batches
        .filter(b => b.itemId === cl.itemId && b.qty > 0 && daysUntil(b.expiry) >= 0)
        .sort((a, b) => a.expiry.localeCompare(b.expiry)); // FEFO: الأقرب انتهاءً يخرج الأول
      for (const b of pool) {
        if (left <= 0) break;
        const take = Math.min(left, b.qty);
        b.qty = round2(b.qty - take);
        left = round2(left - take);
        if (!this.separateCosts) cost += take * b.buyPrice;
        allocs.push({ batchId: b.id, qty: take });
      }
      lines.push({
        itemId: item.id,
        name: item.tradeName,
        batchId: allocs[0]?.batchId ?? null,
        qty: cl.qty,
        price: cl.price,
        cost: cost / cl.qty,
        discount: round2(cl.qty * cl.price - quote.net[lines.length]),
        netTotal: quote.net[lines.length],
        unit: cl.unit ?? 'pack',
        stockUnits: needUnits,
        unitLabel: cl.unit === 'unit' ? (item.smallUnit || 'وحدة') : item.unit,
        allocs,
      });
    }

    const { gross: subtotal, discount, total } = quote;
    const tendered = round2(pays.reduce((a, p) => a + p.amount, 0));
    const cashTendered = pays.filter(p => p.method === 'cash').reduce((a, p) => a + p.amount, 0);
    if (tendered > total && cashTendered < tendered) {
      throw new Error('المبلغ المدفوع أكبر من الإجمالي — الزيادة مسموحة في النقدي بس');
    }
    const paid = round2(Math.min(tendered, total));
    const creditPart = round2(Math.max(0, total - paid));
    if (creditPart > 0 && !input.customerId) {
      throw new Error('المتبقي على العميل لازم يكون آجل على عميل مسجل — اختر عميل أو خليه يدفع الكل');
    }
    const payment: PaymentMethod = creditPart > 0 ? 'credit' : (pays[0]?.method ?? 'cash');

    if (this.demo) {
      return this.demoSell({ st, batches, lines, subtotal, discount, total, pays, payment, paid, tendered, input, controlled, rx });
    }

    const write = (db: Firestore, manager?: { userId: string; userName: string }): Promise<Sale> => {
      if (this.storeId !== storeId || !this.writable) throw new Error('الجلسة اتغيرت. راجع السلة وسجّل الدخول تاني.');
      const discountApproval = manager ? { ...manager, at: new Date().toISOString(), amount: quote.discount, limitPercent: limit } : undefined;
      const path = doc(db, 'stores', storeId);
      const settingsRef = doc(path, 'settings', SETTINGS_DOC);
      const priorBatches = new Map(st.batches.map(b => [b.id, b]));
      const changedBatches = batches.filter(b => b.qty !== priorBatches.get(b.id)?.qty)
        .map(b => ({ batch: b, ref: doc(path, 'batches', b.id) }));
      const saleId = uid('sale-');
      const saleRef = doc(path, 'invoices', saleId);
      return runTransaction(db, async tx => {
        const [settingsSnap, ...batchSnaps] = await Promise.all([tx.get(settingsRef), ...changedBatches.map(b => tx.get(b.ref))]);
        const remoteSettings = settingsSnap.data();
        if (!remoteSettings) throw new Error('إعدادات الصيدلية مش موجودة. كلم المدير.');
        if (discountLimit(remoteSettings['settings']?.discountLimitPercent) !== limit) throw new Error('حد الخصم اتغير. راجع الإجمالي وحاول تاني.');
        changedBatches.forEach(({ batch }, i) => {
          const live = batchSnaps[i].data();
          const prior = priorBatches.get(batch.id);
          if (!live || !prior || live['qty'] !== prior.qty || live['expiry'] !== prior.expiry ||
            (!this.separateCosts && live['buyPrice'] !== prior.buyPrice) || live['itemId'] !== prior.itemId || daysUntil(prior.expiry) < 0) {
            throw new Error('رصيد المخزون اتغير. راجع السلة وحاول تاني.');
          }
        });
        const seq = Number(remoteSettings['invoiceSeq'] ?? 1);
        if (!Number.isSafeInteger(seq) || seq < 1) throw new Error('عداد الفواتير غير صالح. كلم المدير.');
        const date = new Date();
        const tag = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
        const invoiceNo = `INV-${tag}-${String(seq).padStart(4, '0')}`;
        const sale: Sale = {
          id: saleId,
          invoiceNo,
          lines,
          subtotal,
          discount,
          total,
          payment,
          paid,
          change: round2(Math.max(0, tendered - total)),
          payments: pays,
          customerName: input.customerId ? this.customer(input.customerId)?.name : (input.customerName?.trim() || undefined),
          customerId: input.customerId,
          createdAt: new Date().toISOString(),
          userId: input.userId,
          userName: input.userName,
          status: 'completed',
          returnedTotal: 0,
          ...(discountApproval ? { discountApproval } : {}),
          shiftId: input.shiftId,
        };

        const aud = this.makeAudit(
          'sale', 'invoice', sale.invoiceNo,
          `بيع ${lines.length} صنف بمبلغ ${total} (${payment === 'credit' ? 'آجل' : 'مدفوع'})` +
            (discount ? `، خصم ${discount} ج.م` : '') +
            (pays.length > 1 ? ` — دفع مقسم: ${pays.map(p => `${paymentLabel(p.method)} ${p.amount}`).join(' + ')}` : ''),
          input.userName, input.userId, total,
        );

        const approvalAudit = discountApproval ? [this.makeAudit(
          'sale.discount.approve', 'invoice', sale.invoiceNo,
          `اعتماد خصم ${discount} ج.م على فاتورة ${sale.invoiceNo} (الحد ${limit}٪)، الكاشير: ${input.userName}`,
          discountApproval.userName, discountApproval.userId, discountApproval.amount,
        )].map(entry => ({ ...entry, id: saleId + '-approval', at: discountApproval.at, invoiceId: saleId, cashierId: input.userId })) : [];
        tx.update(settingsRef, { invoiceSeq: seq + 1 });
        for (const { batch, ref } of changedBatches) tx.update(ref, { qty: batch.qty });
        tx.set(saleRef, JSON.parse(JSON.stringify(this.separateCosts ? { ...splitInvoiceCosts(sale).shared, costSchema:2 } : sale)));
        if (controlled.length && rx) {
          const ids = new Set(controlled.map(line => line.itemId));
          const record: DispensingRecord = {
            id: saleId, invoiceId: saleId, invoiceNo,
            patientName: rx.patientName.trim(), prescriberName: rx.prescriberName.trim(), prescriptionRef: rx.prescriptionRef.trim(),
            at: sale.createdAt, pharmacistId: input.userId, pharmacistName: input.userName,
            lines: lines.filter(line => ids.has(line.itemId)).map(line => ({
              name: line.name, qty: line.qty, unit: line.unitLabel || 'وحدة',
              controlled: !!st.items.find(i => i.id === line.itemId)?.controlled,
            })),
          };
          tx.set(doc(path, 'dispensing', saleId), record);
        }
        for (const entry of [aud, ...approvalAudit]) {
          tx.set(doc(path, 'audit', entry.id), JSON.parse(JSON.stringify(entry)));
        }
        return sale;
      });
    };
    const writeOffline = async (): Promise<Sale> => {
      if (this.storeId !== storeId || !this.writable) throw new Error('الجلسة اتغيرت. راجع السلة وسجّل الدخول تاني.');
      const date = new Date();
      const tag = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
      const seq = this.nextOfflineSeq(tag);
      // محلي: رقم فاتورة حقيقي متسلسل على الجهاز
      const invoiceNo = this.localEngine
        ? `INV-${tag}-${String(seq).padStart(4, '0')}`
        : `OFF-${tag}-${String(seq).padStart(4, '0')}`;
      const saleId = uid('sale-');
      const sale: Sale = {
        id: saleId,
        invoiceNo,
        lines,
        subtotal,
        discount,
        total,
        payment,
        paid,
        change: round2(Math.max(0, tendered - total)),
        payments: pays,
        customerName: input.customerId ? this.customer(input.customerId)?.name : (input.customerName?.trim() || undefined),
        customerId: input.customerId,
        createdAt: new Date().toISOString(),
        userId: input.userId,
        userName: input.userName,
        status: 'completed',
        returnedTotal: 0,
        shiftId: input.shiftId,
        offline: true,
      };
      const aud = this.makeAudit(
        'sale.offline', 'invoice', invoiceNo,
        `بيع أوفلاين ${lines.length} صنف بمبلغ ${total} — هيتزامن لما النت يرجع`,
        input.userName, input.userId, total,
      );
      const priorBatches = new Map(st.batches.map(x => [x.id, x]));
      const changed = batches
        .filter(x => x.qty !== priorBatches.get(x.id)?.qty)
        .map(x => ({ batch: x }));
      if (!this.localEngine) {
        const path = doc(fbDb, 'stores', storeId);
        const b = writeBatch(fbDb);
        for (const { batch } of changed) b.update(doc(path, 'batches', batch.id), { qty: batch.qty });
        b.set(doc(path, 'invoices', saleId), JSON.parse(JSON.stringify(this.separateCosts ? { ...splitInvoiceCosts(sale).shared, costSchema:2 } : sale)));
        b.set(doc(path, 'audit', aud.id), JSON.parse(JSON.stringify(aud)));
        await b.commit();
        this.markPending(saleId);
      }
      const cur = this.state();
      const nextState = {
        ...cur,
        sales: [sale, ...cur.sales],
        batches: cur.batches.map(x => {
          const hit = changed.find(c => c.batch.id === x.id);
          return hit ? { ...x, qty: hit.batch.qty } : x;
        }),
        audit: [aud, ...cur.audit],
      };
      if (this.localEngine) this.patch(nextState);
      else this.state.set(nextState);
      return sale;
    };
    if (needsApproval) return input.approveDiscount!(write);
    // الوضع المحلي: مفيش ترانزاكشن على سيرفر — الكتابة على الجهاز مباشرة
    if (this.localEngine) return writeOffline();
    return this.withOffline(() => write(fbDb), writeOffline);
  }

  /**
   * البيع في وضع الديمو: نفس حساب الفاتورة، بس الكتابة على الذاكرة بدل Firestore.
   * رقم الفاتورة بيتاخد من عداد الديمو، والكميات بتتخصم من نفس الدفعات اللي اختارها FEFO.
   */
  private demoSell(p: {
    st: DbState;
    batches: Batch[];
    lines: SaleLine[];
    subtotal: number;
    discount: number;
    total: number;
    pays: PayLine[];
    payment: PaymentMethod;
    paid: number;
    tendered: number;
    input: { customerId?: string; customerName?: string; shiftId?: string; userId: string; userName: string };
    controlled: CartLine[];
    rx?: { patientName: string; prescriberName: string; prescriptionRef: string };
  }): Sale {
    const { st, batches, lines, subtotal, discount, total, pays, payment, paid, tendered, input, controlled, rx } = p;
    const date = new Date();
    const tag = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
    const seq = Number.isSafeInteger(st.invoiceSeq) && st.invoiceSeq > 0 ? st.invoiceSeq : 1;
    const invoiceNo = `INV-${tag}-${String(seq).padStart(4, '0')}`;
    const saleId = uid('sale-');
    const sale: Sale = {
      id: saleId,
      invoiceNo,
      lines,
      subtotal,
      discount,
      total,
      payment,
      paid,
      change: round2(Math.max(0, tendered - total)),
      payments: pays,
      customerName: input.customerId ? this.customer(input.customerId)?.name : (input.customerName?.trim() || undefined),
      customerId: input.customerId,
      createdAt: new Date().toISOString(),
      userId: input.userId,
      userName: input.userName,
      status: 'completed',
      returnedTotal: 0,
      shiftId: input.shiftId,
    };
    const aud = this.makeAudit('sale', 'invoice', invoiceNo,
      `بيع ${lines.length} صنف بمبلغ ${total} (نسخة تجريبية)` + (discount ? `، خصم ${discount} ج.م` : ''),
      input.userName, input.userId, total);
    const prior = new Map(st.batches.map(b => [b.id, b.qty]));
    const nextBatches = st.batches.map(b => {
      const after = batches.find(x => x.id === b.id)?.qty;
      return after !== undefined && after !== prior.get(b.id) ? { ...b, qty: after } : b;
    });
    if (controlled.length && rx) {
      const ids = new Set(controlled.map(line => line.itemId));
      this.demoDispensing.unshift({
        id: saleId, invoiceId: saleId, invoiceNo,
        patientName: rx.patientName.trim(), prescriberName: rx.prescriberName.trim(), prescriptionRef: rx.prescriptionRef.trim(),
        at: sale.createdAt, pharmacistId: input.userId, pharmacistName: input.userName,
        lines: lines.filter(line => ids.has(line.itemId)).map(line => ({
          name: line.name, qty: line.qty, unit: line.unitLabel || 'وحدة',
          controlled: !!st.items.find(i => i.id === line.itemId)?.controlled,
        })),
      });
    }
    this.commit({
      ...st,
      batches: nextBatches,
      sales: [sale, ...st.sales],
      audit: [aud, ...st.audit],
      invoiceSeq: seq + 1,
    });
    return sale;
  }

  async dispensingRecords(): Promise<DispensingRecord[]> {
    if (this.demo) return this.demoDispensing.slice(0, 100);
    const records = await getDocs(query(this.storeCol('dispensing'), orderBy('at', 'desc'), limit(100)));
    return records.docs.map(d => d.data() as DispensingRecord);
  }

  async insuranceRecords(): Promise<{ plans: InsurancePlan[]; claims: DraftClaim[] }> {
    if (this.demo) return { plans: this.demoPlans.slice(), claims: this.demoClaims.slice() };
    const [plans, claims] = await Promise.all([
      getDocs(query(this.storeCol('insurancePlans'), orderBy('name'), limit(100))),
      getDocs(query(this.storeCol('insuranceClaims'), orderBy('createdAt', 'desc'), limit(100))),
    ]);
    return { plans: plans.docs.map(d => d.data() as InsurancePlan), claims: claims.docs.map(d => d.data() as DraftClaim) };
  }

  async addInsurancePlan(name: string, discountPercent: number, maxLimit: number) {
    const clean = name.trim();
    if (!clean || clean.length > 100 || !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      throw new Error('اكتب اسم الجهة ونسبة بين صفر و100.');
    }
    if (!Number.isFinite(maxLimit) || maxLimit <= 0) throw new Error('اكتب حد أقصى أكبر من صفر للمطالبة.');
    const id = uid('plan-');
    if (this.demo) {
      this.demoPlans.push({ id, name: clean, discountPercent: round2(discountPercent), maxLimit: round2(maxLimit) });
      this.demoSave(this.state());
      return;
    }
    await setDoc(this.storeDoc('insurancePlans', id), {
      id, name: clean, discountPercent: round2(discountPercent), maxLimit: round2(maxLimit),
    });
  }

  async addInsuranceClaim(planId: string, invoiceId: string) {
    const userId = fbAuth.currentUser?.uid ?? (this.demo ? 'u-demo' : undefined);
    if (!planId || !invoiceId || !userId) throw new Error('اختر جهة وفاتورة.');
    if (this.demo) {
      const plan = this.demoPlans.find(x => x.id === planId);
      const sale = this.state().sales.find(x => x.id === invoiceId);
      if (!plan || !sale || sale.voided) throw new Error('الجهة أو الفاتورة مش متاحة.');
      if (this.demoClaims.some(c => c.invoiceId === invoiceId)) throw new Error('الفاتورة دي لها مسودة مطالبة بالفعل.');
      const basis = round2(sale.total - sale.returnedTotal);
      if (basis <= 0) throw new Error('مفيش مبلغ متبقّي في الفاتورة.');
      const insurerEstimate = round2(basis * plan.discountPercent / 100);
      const maxLimit = round2(plan.maxLimit);
      this.demoClaims.unshift({
        id: invoiceId, planId, planName: plan.name, discountPercent: plan.discountPercent,
        coPayPercent: round2(100 - plan.discountPercent), maxLimit,
        invoiceId, invoiceNo: sale.invoiceNo, basis,
        insurerEstimate, estimate: round2(Math.min(insurerEstimate, maxLimit)), capped: insurerEstimate > maxLimit,
        createdAt: new Date().toISOString(), userId,
      });
      this.demoSave(this.state());
      return;
    }
    const planRef = this.storeDoc('insurancePlans', planId);
    const invoiceRef = this.storeDoc('invoices', invoiceId);
    const claimRef = this.storeDoc('insuranceClaims', invoiceId);
    await runTransaction(fbDb, async tx => {
      const [planSnap, saleSnap, claim] = await Promise.all([tx.get(planRef), tx.get(invoiceRef), tx.get(claimRef)]);
      const plan = planSnap.data() as InsurancePlan | undefined;
      const sale = saleSnap.data() as Sale | undefined;
      if (!plan || !sale || sale.voided) throw new Error('الجهة أو الفاتورة مش متاحة.');
      if (claim.exists()) throw new Error('الفاتورة دي لها مسودة مطالبة بالفعل.');
      const basis = round2(sale.total - sale.returnedTotal);
      if (basis <= 0) throw new Error('مفيش مبلغ متبقّي في الفاتورة.');
      const insurerEstimate = round2(basis * plan.discountPercent / 100);
      const maxLimit = round2(plan.maxLimit);
      const entry: DraftClaim = {
        id: invoiceId, planId, planName: plan.name, discountPercent: plan.discountPercent,
        coPayPercent: round2(100 - plan.discountPercent), maxLimit,
        invoiceId, invoiceNo: sale.invoiceNo, basis,
        insurerEstimate, estimate: round2(Math.min(insurerEstimate, maxLimit)), capped: insurerEstimate > maxLimit,
        createdAt: new Date().toISOString(), userId,
      };
      tx.set(claimRef, entry);
    });
  }

  /** المبلغ النقدي الفعلي اللي دخل الدرج من فاتورة */
  cashIn(sale: Sale): number {
    const cash = sale.payments?.length
      ? sale.payments.filter(p => p.method === 'cash').reduce((a, p) => a + p.amount, 0)
      : (sale.payment === 'cash' ? sale.paid : 0);
    return round2(Math.max(0, cash - (sale.change || 0)));
  }

  private methodTotals(sale: Sale): Record<string, number> {
    const out: Record<string, number> = { cash: 0, card: 0, wallet: 0 };
    if (sale.payments?.length) {
      for (const p of sale.payments) out[p.method] = round2((out[p.method] ?? 0) + p.amount);
      out['cash'] = this.cashIn(sale);
    } else if (sale.payment !== 'credit') {
      out[sale.payment] = round2((out[sale.payment] ?? 0) + sale.paid);
    }
    return out;
  }

  /** إلغاء فاتورة: يرجّع الكميات للتشغيلات اللي اتباعت منها ويسجّل الحركة */
  async voidSale(saleId: string, reason: string, userName: string, userId: string): Promise<Sale> {
    const st = this.state();
    const sale = st.sales.find(s => s.id === saleId);
    if (!sale) throw new Error('الفاتورة غير موجودة');
    if (sale.voided) throw new Error('الفاتورة ملغاة بالفعل');
    if (!reason.trim()) throw new Error('اكتب سبب الإلغاء');
    const batches = st.batches.map(b => ({ ...b }));
    // الكميات اللي رجعت قبل كده بمرتجع مربوط بالفاتورة ما ترجعش تاني — وإلا المخزون بيتضاعف
    const returnedByItem = new Map<string, number>();
    for (const r of st.returns.filter(x => x.saleId === sale.id)) {
      for (const rl of r.lines) returnedByItem.set(rl.itemId, round2((returnedByItem.get(rl.itemId) ?? 0) + rl.qty));
    }
    for (const l of sale.lines) {
      // الفواتير القديمة (قبل بيع الوحدة الصغرى) مفيهاش stockUnits — كمية البيع فيها بالعلبة
      const perBox = Math.max(1, this.item(l.itemId)?.unitsPerBox ?? 1);
      const stockQty = l.stockUnits ?? (l.qty * perBox);
      const returned = returnedByItem.get(l.itemId) ?? 0;
      const share = l.qty > 0 ? Math.max(0, l.qty - returned) / l.qty : 0;
      if (share <= 0) continue;
      const allocs = l.allocs?.length ? l.allocs : (l.batchId ? [{ batchId: l.batchId, qty: stockQty }] : []);
      const expected = round2(stockQty * share);
      let added = 0;
      for (const a of allocs) {
        const b = batches.find(x => x.id === a.batchId);
        if (!b) continue;
        const add = round2(a.qty * share);
        b.qty = round2(b.qty + add);
        added = round2(added + add);
      }
      if (Math.abs(added - expected) > 0.01) {
        throw new Error('الإلغاء مش هيقدر يرجّع الكميات بدقة على التشغيلات بعد المرتجع — راجع المرتجع الأول.');
      }
    }
    const voided: Sale = {
      ...sale, voided: true, status: 'voided',
      voidReason: reason.trim(), voidedBy: userName, voidedAt: new Date().toISOString(),
    };
    const aud = this.makeAudit('invoice.void', 'invoice', sale.invoiceNo,
      `إلغاء فاتورة ${sale.invoiceNo} بمبلغ ${sale.total} — ${reason.trim()}`, userName, userId, sale.total);
    await this.save({ ...st, batches, sales: st.sales.map(x => x.id === saleId ? voided : x), audit: [aud, ...st.audit] });
    return voided;
  }

  // ---------- الموردين: رصيد ومدفوعات وآجال ----------
  /** رصيد المورد = مجموع المشتريات − مجموع المدفوعات */
  supplierBalance(supplierId: string): number {
    const st = this.state();
    const bought = st.purchases.filter(p => p.supplierId === supplierId).reduce((a, p) => a + (p.total || 0), 0);
    const paid = st.supplierPayments.filter(p => p.supplierId === supplierId).reduce((a, p) => a + (p.amount || 0), 0);
    const returned = st.supplierReturns.filter(r => r.supplierId === supplierId).reduce((a, r) => a + (r.total || 0), 0);
    return round2(bought - paid - returned);
  }

  /** أقرب تاريخ استحقاق لم يُسدَّد (تقديري: أقدم فاتورة أولًا) */
  supplierDueDate(supplierId: string): string | null {
    const st = this.state();
    let outstanding = this.supplierBalance(supplierId);
    if (outstanding <= 0) return null;
    const list = st.purchases
      .filter(p => p.supplierId === supplierId)
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    for (const p of list) {
      const due = p.dueDate || ymd(addDays(new Date(p.createdAt || Date.now()), st.suppliers.find(s2 => s2.id === supplierId)?.terms ?? 30));
      if (outstanding > 0) {
        outstanding = round2(outstanding - (p.total || 0));
        if (outstanding <= 0) return due;
      }
    }
    return list.length ? (list[list.length - 1].dueDate ?? null) : null;
  }

  /** كشف حساب المورد: مشتريات ومدفوعات مرتبة بالتاريخ */
  supplierStatement(supplierId: string): Array<{ at: string; kind: 'purchase' | 'payment' | 'return'; ref: string; amount: number; user: string }> {
    const st = this.state();
    const rows = [
      ...st.purchases.filter(p => p.supplierId === supplierId).map(p => ({
        at: p.createdAt, kind: 'purchase' as const, ref: p.invoiceNo || p.id, amount: p.total || 0, user: p.userName || '',
      })),
      ...st.supplierPayments.filter(p => p.supplierId === supplierId).map(p => ({
        at: p.createdAt, kind: 'payment' as const, ref: p.method, amount: -(p.amount || 0), user: p.userName || '',
      })),
      ...st.supplierReturns.filter(r => r.supplierId === supplierId).map(r => ({
        at: r.createdAt, kind: 'return' as const, ref: r.reason || 'مرتجع', amount: -(r.total || 0), user: r.userName || '',
      })),
    ];
    return rows.sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  }

  /** مرتجع للمورد: يخصم من المخزون (FEFO) ويقلل رصيد المورد */
  returnToSupplier(input: { supplierId: string; lines: Array<{ itemId: string; qty: number }>; reason: string; userName: string; userId?: string }): SupplierReturn {
    const st = this.state();
    const sup = st.suppliers.find(s2 => s2.id === input.supplierId);
    if (!sup) throw new Error('المورد غير موجود');
    if (!input.lines.length) throw new Error('اختر صنف واحد على الأقل');
    if (!input.reason.trim()) throw new Error('اكتب سبب المرتجع');
    const batches = st.batches.map(b => ({ ...b }));
    const lines: SupplierReturnLine[] = [];
    for (const l of input.lines) {
      const item = st.items.find(i => i.id === l.itemId);
      if (!item) continue;
      const mine = batches.filter(b => b.itemId === l.itemId);
      const available = round2(mine.reduce((a, b) => a + Math.max(0, b.qty), 0));
      const qty = round2(l.qty);
      if (!(qty > 0)) continue;
      if (qty > available) throw new Error(`المتاح من «${item.tradeName}» ${available} بس`);
      let left = qty;
      const pool = mine.filter(b => b.qty > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
      let cost = 0;
      for (const b of pool) {
        if (left <= 0) break;
        const take = Math.min(left, b.qty);
        b.qty = round2(b.qty - take);
        left = round2(left - take);
        cost += take * b.buyPrice;
      }
      lines.push({ itemId: item.id, name: item.tradeName, qty, cost: round2(cost / qty) });
    }
    if (!lines.length) throw new Error('مفيش كميات صالحة');
    const total = round2(lines.reduce((a, l) => a + l.qty * l.cost, 0));
    const doc: SupplierReturn = {
      id: uid('sret-'), supplierId: sup.id, supplierName: sup.name, lines, total,
      reason: input.reason.trim(), createdAt: new Date().toISOString(),
      userName: input.userName, userId: input.userId,
    };
    const aud = this.makeAudit('supplier.return', 'supplier', sup.name,
      `مرتجع للمورد ${sup.name} — ${lines.length} صنف — ${input.reason.trim()}`, input.userName, input.userId ?? '', total);
    this.commit({ ...st, batches, supplierReturns: [doc, ...st.supplierReturns], audit: [aud, ...st.audit] });
    return doc;
  }

  /** تسجيل دفعة لمورد */
  paySupplier(input: { supplierId: string; amount: number; method: PaymentMethod; note?: string; userName: string; userId?: string }): SupplierPayment {
    const st = this.state();
    const sup = st.suppliers.find(s2 => s2.id === input.supplierId);
    if (!sup) throw new Error('المورد غير موجود');
    const amount = round2(input.amount);
    if (!(amount > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
    const balance = this.supplierBalance(input.supplierId);
    if (amount > balance) throw new Error(`المبلغ أكبر من رصيد المورد (${round2(balance)} ج.م)`);
    const doc: SupplierPayment = {
      id: uid('spay-'), supplierId: sup.id, supplierName: sup.name, amount,
      method: input.method, note: (input.note ?? '').trim(), createdAt: new Date().toISOString(),
      userName: input.userName, userId: input.userId,
    };
    const aud = this.makeAudit('supplier.pay', 'supplier', sup.name,
      `دفعة لمورد ${sup.name} بمبلغ ${amount} (${paymentLabel(input.method)})`, input.userName, input.userId ?? '', amount);
    this.commit({ ...st, supplierPayments: [doc, ...st.supplierPayments], audit: [aud, ...st.audit] });
    return doc;
  }

  /** جرد فعلي أو تسوية: يضبط رصيد المخزون على المعدود ويسجّل الفرق بالتفصيل */
  applyStocktake(
    lines: Array<{ itemId: string; countedQty: number }>,
    opts: {
      note?: string; userName: string; userId?: string; type?: 'count' | 'writeoff' | 'adjust'; shiftId?: string; test?: boolean;
      /** اختيار صريح لتشغيلة الفرق الموجب: تشغيلة موجودة، أو تشغيلة جديدة بصلاحية حقيقية */
      positive?: Record<string, { batchId?: string; newBatch?: { batchNo?: string; expiry?: string } }>;
    },
  ): Stocktake {
    const st = this.state();
    const batches = st.batches.map(b => ({ ...b }));
    const out: StocktakeLine[] = [];
    for (const l of lines) {
      const item = st.items.find(i => i.id === l.itemId);
      if (!item) continue;
      const mine = batches.filter(b => b.itemId === l.itemId);
      const systemQty = round2(mine.reduce((a, b) => a + Math.max(0, b.qty), 0));
      const counted = round2(Math.max(0, Number(l.countedQty) || 0));
      const diff = round2(counted - systemQty);
      const touched: Array<{ batchId: string; qty: number }> = [];
      let pending = false;
      let chosenBatchId: string | undefined;
      if (diff < 0) {
        // خصم: بنخصم من التشغيلات الحقيقية بالترتيب (الأقرب انتهاءً) ونسجّل اللي اتخصم منها
        let left = -diff;
        const pool = mine.filter(b => b.qty > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
        for (const b of pool) {
          if (left <= 0) break;
          const take = Math.min(left, b.qty);
          b.qty = round2(b.qty - take);
          left = round2(left - take);
          touched.push({ batchId: b.id, qty: take });
        }
      } else if (diff > 0) {
        // زيادة: ممنوع نخمّن تشغيلة أو صلاحية. لازم اختيار صريح، وإلا السطر يستنى قرار
        const pick = opts.positive?.[item.id];
        const target = pick?.batchId ? batches.find(b => b.id === pick.batchId && b.itemId === item.id) : undefined;
        const expiry = (pick?.newBatch?.expiry ?? '').trim();
        if (target && /^\d{4}-\d{2}-\d{2}$/.test((target.expiry || '').trim())) {
          target.qty = round2(target.qty + diff);
          chosenBatchId = target.id;
        } else if (!pick?.batchId && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
          const created = {
            id: uid('b-'), itemId: item.id,
            batchNo: (pick?.newBatch?.batchNo ?? '').trim() || ('ADJ-' + ymd(new Date())),
            expiry, qty: diff, buyPrice: item.buyPrice, createdAt: new Date().toISOString(),
          };
          batches.push(created);
          chosenBatchId = created.id;
        } else {
          pending = true; // مفيش دليل → منطقة مراجعة، والمخزون ما بيتغيرش
        }
      }
      out.push({
        itemId: item.id, name: item.tradeName,
        unit: (item.unitsPerBox ?? 1) > 1 ? (item.smallUnit || 'وحدة') : item.unit,
        systemQty, countedQty: counted, diff, cost: round2(diff * item.buyPrice),
        ...(pending ? { pending: true } : {}),
        ...(chosenBatchId ? { batchId: chosenBatchId } : {}),
        ...(touched.length ? { touched } : {}),
      });
    }
    const changed = out.filter(l => l.diff !== 0);
    if (!changed.length) throw new Error('مفيش أي فرق — كل الكميات مطابقة للنظام');
    const pendingLines = changed.filter(l => l.pending);
    const doc: Stocktake = {
      id: uid('stk-'), createdAt: new Date().toISOString(), type: opts.type ?? 'count',
      note: (opts.note ?? '').trim(), lines: out, userName: opts.userName,
      userId: opts.userId ?? '', shiftId: opts.shiftId, test: opts.test || undefined,
      ...(pendingLines.length ? { pendingCount: pendingLines.length } : {}),
    };
    const value = round2(changed.reduce((a, l) => a + Math.abs(l.cost), 0));
    const label = doc.type === 'writeoff' ? 'تسوية مخزون' : 'جرد';
    const aud = this.makeAudit(
      doc.type === 'writeoff' ? 'stock.writeoff' : 'stock.count', 'stock', 'جرد المخزون',
      `${label}: ${changed.length} صنف بفرق${doc.note ? ' — ' + doc.note : ''}${doc.test ? ' — أثر فحص' : ''}${pendingLines.length ? ` — ${pendingLines.length} صنف مستني قرار تشغيلة (ما دخلوش المخزون)` : ''}`, opts.userName, opts.userId ?? '', value,
    );
    this.commit({ ...st, batches, stocktakes: [doc, ...st.stocktakes], audit: [aud, ...st.audit] });
    return doc;
  }

  /**
   * قرار على سطر جرد مستني: المدير يختار تشغيلة موجودة بصلاحية مؤكدة، أو تشغيلة جديدة بصلاحية حقيقية،
   * أو يرفض إدخال الكمية. القرار بيتسجل في السجل بمين اختار إيه وامتى.
   */
  async resolveStocktakeLine(
    stocktakeId: string, itemId: string,
    decision: { action: 'stock'; batchId?: string; newBatch?: { batchNo?: string; expiry?: string } } | { action: 'reject' },
    userName: string, userId: string,
  ): Promise<Stocktake> {
    if (!this.writable || !userId) throw new Error('الحساب ده مش مسموح له يراجع الجرد');
    const st = this.state();
    const doc = st.stocktakes.find(x => x.id === stocktakeId);
    if (!doc) throw new Error('الجرد غير موجود');
    const idx = doc.lines.findIndex(l => l.itemId === itemId && l.pending);
    if (idx < 0) throw new Error('السطر ده مش مستني قرار');
    const line = doc.lines[idx];
    const batches = st.batches.map(b => ({ ...b }));
    let aud: AuditEntry;
    let chosenBatchId: string | undefined;

    if (decision.action === 'stock') {
      const target = decision.batchId ? batches.find(b => b.id === decision.batchId && b.itemId === itemId) : undefined;
      const expiry = (decision.newBatch?.expiry ?? '').trim();
      if (target) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test((target.expiry || '').trim())) throw new Error('التشغيلة دي صلاحيتها مش مؤكدة — ما ينفعش تدخل المخزون');
        target.qty = round2(target.qty + line.diff);
        chosenBatchId = target.id;
        aud = this.makeAudit('stock.pending.stock', 'stock', line.name,
          `مراجعة جرد: ${line.diff} × ${line.name} دخلت المخزون على تشغيلة ${target.batchNo} (صلاحية ${target.expiry})`,
          userName, userId, Math.abs(line.cost));
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
        const created = {
          id: uid('b-'), itemId, batchNo: (decision.newBatch?.batchNo ?? '').trim() || ('ADJ-' + ymd(new Date())),
          expiry, qty: line.diff, buyPrice: this.item(itemId)?.buyPrice ?? 0, createdAt: new Date().toISOString(),
        };
        batches.push(created);
        chosenBatchId = created.id;
        aud = this.makeAudit('stock.pending.stock', 'stock', line.name,
          `مراجعة جرد: ${line.diff} × ${line.name} دخلت المخزون على تشغيلة جديدة ${created.batchNo} (صلاحية ${expiry})`,
          userName, userId, Math.abs(line.cost));
      } else {
        throw new Error('اختار تشغيلة موجودة أو اكتب صلاحية حقيقية للتشغيلة الجديدة');
      }
    } else {
      aud = this.makeAudit('stock.pending.reject', 'stock', line.name,
        `مراجعة جرد: ${line.diff} × ${line.name} ما دخلتش المخزون — مفيش تشغيلة مؤكدة`, userName, userId, 0);
    }

    const lines = doc.lines.map((l, i) => i === idx
      ? { ...l, pending: undefined, ...(chosenBatchId ? { batchId: chosenBatchId } : {}) }
      : l);
    const pendingCount = lines.filter(l => l.pending).length;
    const updated: Stocktake = { ...doc, lines, ...(pendingCount ? { pendingCount } : { pendingCount: undefined }) };
    const saved = await this.commit({
      ...st,
      batches,
      stocktakes: st.stocktakes.map(x => x.id === stocktakeId ? updated : x),
      audit: [aud, ...st.audit],
    });
    if (!saved) throw new Error('القرار ما اتسجلش على السيرفر — مفيش حاجة اتغيرت');
    return updated;
  }

  /** تسوية تالف/منتهي: تخصم كمية بسبب واضح */
  writeOff(itemId: string, qty: number, reason: string, userName: string, userId?: string, test?: boolean): Stocktake {
    if (!(qty > 0)) throw new Error('الكمية لازم تكون أكبر من صفر');
    if (!reason.trim()) throw new Error('اكتب سبب التسوية');
    const current = this.stockOf(itemId);
    return this.applyStocktake([{ itemId, countedQty: round2(Math.max(0, current - qty)) }],
      { note: reason, userName, userId, type: 'writeoff', test });
  }

  /**
   * تسوية مخزون بسبب واضح (تصحيح آلي أو يدوي). السبب والتفاصيل بيتسجلوا زي ما هما،
   * وممنوع تتسجل تسوية من غير سبب حقيقي — عشان سجل الحركات يفضل مفهوم للمدير.
   */
  adjustStock(input: { itemId: string; qty: number; reason: string; details?: string; userName: string; userId?: string; test?: boolean }): Stocktake {
    if (!(input.qty > 0)) throw new Error('الكمية لازم تكون أكبر من صفر');
    const reason = (input.reason || '').trim();
    if (!reason) throw new Error('اكتب سبب التسوية');
    const details = (input.details || '').trim();
    const note = details ? `${reason} — ${details}` : reason;
    const current = this.stockOf(input.itemId);
    return this.applyStocktake([{ itemId: input.itemId, countedQty: round2(Math.max(0, current - input.qty)) }],
      { note, userName: input.userName, userId: input.userId, type: 'adjust', test: input.test });
  }

  /** تراجع عن الإلغاء (يرجّع الفاتورة ويخصم الكميات تاني) */
  async unvoidSale(saleId: string, userName: string, userId: string): Promise<Sale> {
    const st = this.state();
    const sale = st.sales.find(s => s.id === saleId);
    if (!sale) throw new Error('الفاتورة غير موجودة');
    if (!sale.voided) throw new Error('الفاتورة مش ملغاة');
    const batches = st.batches.map(b => ({ ...b }));
    const lines = sale.lines.map(l => {
      const perBox2 = Math.max(1, this.item(l.itemId)?.unitsPerBox ?? 1);
      let left = l.stockUnits ?? (l.qty * perBox2);
      const allocs: Array<{ batchId: string; qty: number }> = [];
      const pool = batches
        .filter(b => b.itemId === l.itemId && b.qty > 0 && daysUntil(b.expiry) >= 0)
        .sort((a, b) => a.expiry.localeCompare(b.expiry));
      for (const b of pool) {
        if (left <= 0) break;
        const take = Math.min(left, b.qty);
        b.qty = round2(b.qty - take);
        left = round2(left - take);
        allocs.push({ batchId: b.id, qty: take });
      }
      if (left > 0) throw new Error(`مفيش رصيد كافي لاسترجاع «${l.name}» — سجّل توريد الأول`);
      return { ...l, allocs, batchId: allocs[0]?.batchId ?? l.batchId };
    });
    const { voidReason, voidedBy, voidedAt, ...rest } = sale;
    const restored: Sale = {
      ...rest, lines, voided: false,
      status: sale.returnedTotal >= sale.total ? 'returned' : (sale.returnedTotal > 0 ? 'partial' : 'completed'),
    };
    const aud = this.makeAudit('invoice.unvoid', 'invoice', sale.invoiceNo,
      `تراجع عن إلغاء فاتورة ${sale.invoiceNo}`, userName, userId, sale.total);
    await this.save({ ...st, batches, sales: st.sales.map(x => x.id === saleId ? restored : x), audit: [aud, ...st.audit] });
    return restored;
  }

  // ---------- المرتجعات ----------
  refundForLine(sale: Sale, itemId: string, alreadyReturned: number, qty: number): number {
    let prior = 0;
    const gross = sale.lines.reduce((sum, l) => sum + round2(l.qty * l.price), 0);
    let left = qty;
    let skip = alreadyReturned;
    let result = 0;
    for (const line of sale.lines) {
      const next = round2(prior + round2(line.qty * line.price));
      const net = line.netTotal ?? (gross ? round2(sale.total * next / gross) - round2(sale.total * prior / gross) : 0);
      prior = next;
      if (line.itemId !== itemId || left <= 0) continue;
      const start = Math.min(skip, line.qty);
      skip -= start;
      const part = Math.min(left, line.qty - start);
      result += refundAmount(net, line.qty, start, part);
      left -= part;
    }
    return round2(result);
  }

  async createReturn(
    saleId: string,
    reqLines: Array<{ itemId: string; qty: number }>,
    reason: string,
    userName: string,
    opts?: { userId?: string; shiftId?: string; refundMethod?: ReturnDoc['refundMethod']; note?: string; test?: boolean },
  ): Promise<ReturnDoc> {
    const st = this.state();
    const sale = st.sales.find(s => s.id === saleId);
    if (!sale) throw new Error('الفاتورة غير موجودة');
    if (sale.voided) throw new Error('الفاتورة ملغاة — اعمل استرجاع الإلغاء الأول');
    if (!reqLines.length) throw new Error('اختر صنف واحد على الأقل');

    const alreadyReturned = new Map<string, number>();
    st.returns.filter(r => r.saleId === saleId).forEach(r => {
      r.lines.forEach(l => alreadyReturned.set(l.itemId, (alreadyReturned.get(l.itemId) ?? 0) + l.qty));
    });

    const batches = st.batches.map(b => ({ ...b }));
    const lines = reqLines.map(rl => {
      const sold = sale.lines.filter(l => l.itemId === rl.itemId).reduce((a, l) => a + l.qty, 0);
      const prev = alreadyReturned.get(rl.itemId) ?? 0;
      const name = sale.lines.find(l => l.itemId === rl.itemId)?.name ?? 'الصنف';
      if (rl.qty <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر');
      if (prev >= sold) throw new Error(`«${name}» اترجع بالكامل من الفاتورة دي، مفيش كمية متبقية`);
      if (rl.qty + prev > sold) throw new Error(`الكمية المتاحة للمرتجع من «${name}» هي ${sold - prev} فقط (اتباع ${sold} واترجع ${prev})`);
      const line = sale.lines.find(l => l.itemId === rl.itemId)!;
      // إرجاع الكمية لنفس الدفعة اللي اتباعت منها — لو مش موجودة أو صلاحيتها مش مؤكدة، السطر يروح المراجعة
      // (ممنوع نفتح تشغيلة جديدة بصلاحية مخترعة)
      const batch = batches.find(b => b.id === line.batchId);
      const batchExpiryOk = !!batch && /^\d{4}-\d{2}-\d{2}$/.test((batch.expiry || '').trim());
      const perBoxR = Math.max(1, this.item(rl.itemId)?.unitsPerBox ?? 1);
      const stockQty = round2(rl.qty * (line.unit === 'unit' ? 1 : perBoxR));
      const holding = !batch || !batchExpiryOk;
      if (!holding && batch) batch.qty = round2(batch.qty + stockQty);
      const nowItem = this.item(rl.itemId);
      const refund = this.refundForLine(sale, rl.itemId, prev, rl.qty);
      // تكلفة الوحدة المرتجعة: من سطر الفاتورة (أو من الأرشيف لو التكلفة منفصلة)
      const soldCost = this.saleUnitCost(sale, line.itemId);
      return {
        itemId: rl.itemId,
        name: line.name,
        batchId: batch?.id ?? null,
        qty: rl.qty,
        price: line.netTotal === undefined ? (line.price * (sale.subtotal ? sale.total / sale.subtotal : 0)) : line.netTotal / line.qty,
        total: refund,
        currentPrice: nowItem ? nowItem.sellPrice : undefined,
        cost: soldCost === null ? undefined : round2(soldCost),
        holding,
      };
    });

    const total = round2(lines.reduce((a, l) => a + (l.total ?? l.qty * l.price), 0));
    const doc: ReturnDoc = {
      id: uid('ret-'),
      saleId,
      invoiceNo: sale.invoiceNo,
      lines,
      total,
      reason: reason?.trim() || 'بدون سبب',
      createdAt: new Date().toISOString(),
      userName,
      shiftId: opts?.shiftId,
      refundMethod: opts?.refundMethod ?? 'cash',
      note: (opts?.note ?? '').trim() || undefined,
      test: opts?.test || undefined,
      holdingTotal: round2(lines.filter(l => l.holding).reduce((a, l) => a + (l.total ?? 0), 0)) || undefined,
    };

    if (round2(sale.returnedTotal + total) > sale.total) throw new Error('قيمة المرتجعات تتجاوز صافي الفاتورة بعد الخصم');
    const returnedTotal = round2(sale.returnedTotal + total);
    const sales = st.sales.map(s => s.id === saleId
      ? { ...s, returnedTotal, status: (returnedTotal >= s.total ? 'returned' : 'partial') as Sale['status'] }
      : s);

    const aud = this.makeAudit('return', 'invoice', sale.invoiceNo,
      `مرتجع ${total} من فاتورة ${sale.invoiceNo} — ${doc.reason}${doc.test ? ' — أثر فحص' : ''}${lines.some(l => l.holding) ? ' — فيه سطور محتاجة مراجعة (تشغيلة/صلاحية غير مؤكدة)' : ''}`, userName, opts?.userId ?? '', total);
    const saved = await this.commit({ ...st, batches, returns: [doc, ...st.returns], sales, audit: [aud, ...st.audit] });
    if (!saved) throw new Error('المرتجع ما اتسجلش على السيرفر — مفيش حاجة اتسجلت. راجع الاتصال وحاول تاني.');
    return doc;
  }

  /**
   * مرتجع من غير فاتورة: الكمية ترجع للمخزون على تشغيلة مؤكدة، والفلوس تخرج من الدرج.
   * - المخزون والفلوس بيتسجلوا في سطرين منفصلين في سجل الحركات، كل واحد بمبلغه وسببه ومين عمله.
   * - تشغيلة أو صلاحية غير مؤكدة: الكمية تروح منطقة المراجعة، ما تدخلش المخزون، وما يتدفعش فلوسها.
   * - requestId بيمنع التكرار: إعادة نفس الطلب بترجع نفس المستند من غير أي كتابة أو دفع تاني.
   */
  async returnWithoutInvoice(input: {
    requestId: string;
    lines: Array<{ itemId: string; qty: number; batchId?: string; refund?: number }>;
    reason: string;
    userName: string;
    userId: string;
    shiftId?: string;
    refundMethod?: ReturnDoc['refundMethod'];
    note?: string;
    test?: boolean;
  }): Promise<ReturnDoc> {
    const st = this.state();
    if (!this.writable || !input.userId) throw new Error('الحساب ده مش مسموح له يسجل مرتجع');
    const requestId = (input.requestId || '').trim();
    if (!requestId) throw new Error('الطلب غير صالح — جرّب تاني');
    const reason = (input.reason || '').trim();
    if (!reason) throw new Error('اكتب سبب المرتجع');
    if (!input.lines.length) throw new Error('اختر صنف واحد على الأقل');

    // منع التكرار: نفس مفتاح الطلب ما يعملش حركة تانية ولا يدفع تاني
    const done = st.returns.find(r => r.requestId === requestId);
    if (done) return done;

    const batches = st.batches.map(b => ({ ...b }));
    const lines: ReturnLine[] = [];
    let cashTotal = 0;
    let holdingTotal = 0;
    for (const rl of input.lines) {
      const item = st.items.find(i => i.id === rl.itemId);
      if (!item || !item.active) throw new Error('الصنف غير موجود');
      if (!Number.isFinite(rl.qty) || rl.qty <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر');
      const perBox = Math.max(1, item.unitsPerBox ?? 1);
      const stockQty = round2(rl.qty * perBox);
      const batch = rl.batchId ? batches.find(b => b.id === rl.batchId && b.itemId === item.id) : undefined;
      const expiryOk = !!batch && /^\d{4}-\d{2}-\d{2}$/.test((batch.expiry || '').trim());
      // مفيش تخمين تشغيلة: لو التشغيلة مش محددة أو صلاحيتها مش مؤكدة تروح المراجعة
      const holding = !batch || !expiryOk;
      if (!holding && batch) batch.qty = round2(batch.qty + stockQty);
      const unitPrice = round2(item.sellPrice / perBox);
      const refund = rl.refund === undefined ? round2(rl.qty * unitPrice) : round2(rl.refund);
      if (!Number.isFinite(refund) || refund < 0) throw new Error('مبلغ الاسترداد غير صالح');
      if (holding) holdingTotal = round2(holdingTotal + refund); else cashTotal = round2(cashTotal + refund);
      const unitCost = this.canReadPurchases
        ? round2((batch?.buyPrice ?? item.buyPrice) / perBox)
        : undefined;
      lines.push({
        itemId: item.id, name: item.tradeName, batchId: batch?.id ?? null, qty: rl.qty,
        price: unitPrice, total: refund, currentPrice: item.sellPrice, holding,
        cost: unitCost === undefined ? undefined : round2(unitCost),
      });
    }

    const aud: AuditEntry[] = [];
    const stockMoved = lines.filter(l => !l.holding);
    if (stockMoved.length) {
      const stockValue = round2(stockMoved.reduce((a, l) => a + (l.total ?? 0), 0));
      aud.push(this.makeAudit('return.stock', 'stock', stockMoved.map(l => l.name).join('، '),
        `مرتجع بدون فاتورة — ${stockMoved.map(l => `${l.qty} × ${l.name}`).join('، ')} دخلت المخزون — ${reason}`,
        input.userName, input.userId, stockValue));
    }
    if (cashTotal > 0) {
      aud.push(this.makeAudit('return.cash', 'cash', 'مرتجع بدون فاتورة',
        `كاش خارج للعميل ${cashTotal} — ${reason}`, input.userName, input.userId, cashTotal));
    }
    if (holdingTotal > 0) {
      aud.push(this.makeAudit('return.holding', 'stock', 'منطقة المراجعة',
        `مرتجع محتاج مراجعة — تشغيلة/صلاحية غير مؤكدة — قيمة ${holdingTotal} — ${reason}`,
        input.userName, input.userId));
    }

    const doc: ReturnDoc = {
      id: uid('ret-'),
      saleId: '',
      invoiceNo: 'بدون فاتورة',
      lines,
      total: cashTotal,
      reason,
      createdAt: new Date().toISOString(),
      userName: input.userName,
      shiftId: input.shiftId,
      refundMethod: input.refundMethod ?? 'cash',
      source: 'walk-in',
      requestId,
      holdingTotal,
      note: (input.note ?? '').trim() || undefined,
      test: input.test || undefined,
    };

    const saved = await this.commit({ ...st, batches, returns: [doc, ...st.returns], audit: [...aud, ...st.audit] });
    if (!saved) throw new Error('المرتجع ما اتسجلش على السيرفر — مفيش حاجة اتسجلت. راجع الاتصال وحاول تاني.');
    return doc;
  }

  /**
   * تعليم عملية كأثر فحص (أو إلغاء التعليم) — للمدير بس، وكل تعليم بيتسجل في السجل بمين وامتى.
   * الهدف إن عملية تجريبية تبان في التقارير منفصلة بدل ما تتشال أو تتعدل بصمت.
   */
  async markTestEffect(input: {
    kind: 'return' | 'stocktake';
    id: string;
    test: boolean;
    userName: string;
    userId: string;
    /** مين اللي نفّذ: شخص من الواجهة (الافتراضي) أو المساعد بكود مباشر */
    actor?: 'user' | 'assistant';
  }): Promise<void> {
    if (!this.canManageTestEffect) throw new Error('تعليم أثر الفحص للمدير بس');
    if (!input.userId) throw new Error('مفيش مستخدم مسجّل');
    const st = this.state();
    const test = !!input.test;

    if (input.kind === 'return') {
      const r = st.returns.find(x => x.id === input.id);
      if (!r) throw new Error('المرتجع غير موجود');
      if (!!r.test === test) throw new Error(test ? 'المرتجع معلّم أثر فحص بالفعل' : 'المرتجع مش معلّم أثر فحص');
      const details = test
        ? `تعليم مرتجع ${r.total} (${r.id}) كأثر فحص — ${r.reason}`
        : `إلغاء تعليم أثر الفحص عن مرتجع ${r.total} (${r.id}) — ${r.reason}`;
      const aud = this.makeAudit('return.test', 'return', r.invoiceNo || r.id, details, input.userName, input.userId, r.total, input.actor ?? 'user');
      const saved = await this.commit({
        ...st,
        returns: st.returns.map(x => x.id === r.id ? { ...x, test: test || undefined } : x),
        audit: [aud, ...st.audit],
      });
      if (!saved) throw new Error('التعليم ما اتسجلش على السيرفر — مفيش حاجة اتغيرت');
      return;
    }

    const doc = st.stocktakes.find(x => x.id === input.id);
    if (!doc) throw new Error('التسوية غير موجودة');
    if (!!doc.test === test) throw new Error(test ? 'التسوية معلّمة أثر فحص بالفعل' : 'التسوية مش معلّمة أثر فحص');
    const value = round2(doc.lines.reduce((a, l) => a + Math.abs(l.cost || 0), 0));
    const details = test
      ? `تعليم تسوية مخزون بقيمة ${value} (${doc.id}) كأثر فحص — ${doc.note || 'بدون سبب'}`
      : `إلغاء تعليم أثر الفحص عن تسوية مخزون بقيمة ${value} (${doc.id}) — ${doc.note || 'بدون سبب'}`;
    const aud = this.makeAudit('stock.test', 'stock', doc.note || doc.id, details, input.userName, input.userId, value, input.actor ?? 'user');
    const saved = await this.commit({
      ...st,
      stocktakes: st.stocktakes.map(x => x.id === doc.id ? { ...x, test: test || undefined } : x),
      audit: [aud, ...st.audit],
    });
    if (!saved) throw new Error('التعليم ما اتسجلش على السيرفر — مفيش حاجة اتغيرت');
  }

  /**
   * مراجعة سطر محجوز: المدير يقرر يدخّله المخزون على تشغيلة مؤكدة، أو إنه ما يدخلش.
   * القرار بيتسجل في السجل بمبلغه، والمخزون ما بيتغيرش غير بقرار صريح بتشغيلة صلاحيتها صحيحة.
   */
  async resolveHolding(
    returnId: string, lineIndex: number,
    decision: { action: 'stock'; batchId: string } | { action: 'reject' },
    userName: string, userId: string,
  ): Promise<ReturnDoc> {
    const st = this.state();
    if (!this.writable || !userId) throw new Error('الحساب ده مش مسموح له يراجع المرتجعات');
    const ret = st.returns.find(r => r.id === returnId);
    if (!ret) throw new Error('المرتجع غير موجود');
    const line = ret.lines[lineIndex];
    if (!line) throw new Error('السطر غير موجود');
    if (!line.holding) throw new Error('السطر ده مش محجوز — اتقرر فيه قبل كده');

    const batches = st.batches.map(b => ({ ...b }));
    let aud: AuditEntry;
    if (decision.action === 'stock') {
      const batch = batches.find(b => b.id === decision.batchId && b.itemId === line.itemId);
      if (!batch) throw new Error('اختار تشغيلة صحيحة للصنف ده');
      if (!/^\d{4}-\d{2}-\d{2}$/.test((batch.expiry || '').trim())) throw new Error('التشغيلة دي صلاحيتها مش مؤكدة — ما ينفعش تدخل المخزون');
      const perBox = Math.max(1, this.item(line.itemId)?.unitsPerBox ?? 1);
      const stockQty = round2(line.qty * perBox);
      batch.qty = round2(batch.qty + stockQty);
      aud = this.makeAudit('return.holding.stock', 'stock', line.name,
        `مراجعة مرتجع: ${line.qty} × ${line.name} دخلت المخزون على تشغيلة ${batch.batchNo} — ${ret.reason}`,
        userName, userId, line.total ?? 0);
    } else {
      aud = this.makeAudit('return.holding.reject', 'stock', line.name,
        `مراجعة مرتجع: ${line.qty} × ${line.name} ما دخلتش المخزون — ${ret.reason}`,
        userName, userId, 0);
    }

    const lines = ret.lines.map((l, i) => i === lineIndex
      ? { ...l, holding: false, ...(decision.action === 'reject' ? { rejected: true } : { batchId: decision.batchId }) }
      : l);
    const holdingTotal = round2(lines.filter(l => l.holding).reduce((a, l) => a + (l.total ?? 0), 0));
    const updated: ReturnDoc = { ...ret, lines, holdingTotal };
    const saved = await this.commit({
      ...st,
      batches,
      returns: st.returns.map(r => r.id === returnId ? updated : r),
      audit: [aud, ...st.audit],
    });
    if (!saved) throw new Error('قرار المراجعة ما اتسجلش على السيرفر — مفيش حاجة اتغيرت.');
    return updated;
  }

  // ---------- المشتريات ----------
  addPurchase(input: { supplierId: string; invoiceNo: string; lines: PurchaseLine[]; userName: string }): Purchase {
    const st = this.state();
    const supplier = st.suppliers.find(s => s.id === input.supplierId);
    if (!supplier) throw new Error('اختر المورد');
    if (!input.lines.length) throw new Error('أضف صنف واحد على الأقل');

    const batches = st.batches.map(b => ({ ...b }));
    for (const l of input.lines) {
      if (l.qty <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر');
      if (!l.expiry) throw new Error('تاريخ الانتهاء مطلوب');
      const existing = !this.separateCosts ? batches.find(b => b.itemId === l.itemId && b.batchNo === l.batchNo && b.expiry === l.expiry) : undefined;
      if (existing) {
        existing.qty += l.qty;
        existing.buyPrice = l.buyPrice;
      } else {
        batches.push({
          id: uid('b-'),
          itemId: l.itemId,
          batchNo: l.batchNo || 'P-' + uid(),
          expiry: l.expiry,
          qty: l.qty,
          buyPrice: l.buyPrice,
          supplierId: supplier.id,
          createdAt: new Date().toISOString(),
        });
      }
      // تحديث سعر الشراء على الصنف
      const items = st.items;
      const item = items.find(i => i.id === l.itemId);
      if (item) item.buyPrice = l.buyPrice;
    }

    const dueDate = ymd(addDays(new Date(), supplier.terms ?? 30));
    const purchase: Purchase = {
      id: uid('pur-'),
      supplierId: supplier.id,
      supplierName: supplier.name,
      dueDate,
      invoiceNo: input.invoiceNo?.trim() || 'PUR-' + uid(),
      lines: input.lines.map(l => ({ ...l })),
      total: input.lines.reduce((a, l) => a + l.qty * l.buyPrice, 0),
      createdAt: new Date().toISOString(),
      userName: input.userName,
    };

    this.commit({ ...st, batches, purchases: [purchase, ...st.purchases] });
    return purchase;
  }

  // ---------- الموردين ----------
  saveSupplier(s: Supplier) {
    const suppliers = this.state().suppliers.slice();
    const i = suppliers.findIndex(x => x.id === s.id);
    if (i >= 0) suppliers[i] = { ...s };
    else suppliers.unshift({ ...s, id: s.id || uid('sup-') });
    this.patch({ suppliers });
  }

  deleteSupplier(id: string) {
    this.patch({ suppliers: this.state().suppliers.filter(s => s.id !== id) });
  }

  // ---------- سجل الحركات ----------
  private makeAudit(action: string, entity: string, entityRef: string, details: string, userName: string, userId: string, amount?: number, actor?: AuditEntry['actor']): AuditEntry {
    return {
      id: uid('aud-'),
      at: new Date().toISOString(),
      userId: userId || '',
      userName: userName || '—',
      action, entity, entityRef, details,
      amount: amount === undefined ? undefined : round2(amount),
      actor,
    };
  }

  /** تسجيل حركة حساسة (مين عمل إيه وامتى) */
  log(input: { action: string; entity: string; entityRef: string; details: string; userName: string; userId?: string; amount?: number }) {
    const e = this.makeAudit(input.action, input.entity, input.entityRef, input.details, input.userName, input.userId ?? '', input.amount);
    this.patch({ audit: [e, ...this.state().audit] });
  }

  auditOf(action: string): AuditEntry[] {
    return this.state().audit.filter(a => a.action === action);
  }

  // ---------- الورديات وتقفيل الدرج ----------
  myOpenShift(userId: string): Shift | undefined {
    return this.state().shifts.find(s => s.status === 'open' && s.userId === userId);
  }

  openShifts(): Shift[] {
    return this.state().shifts.filter(s => s.status === 'open');
  }

  shift(id: string): Shift | undefined {
    return this.state().shifts.find(s => s.id === id);
  }

  openShift(userId: string, userName: string, openingFloat: number): Shift {
    const st = this.state();
    if (this.myOpenShift(userId)) throw new Error('عندك وردية مفتوحة بالفعل — اقفلها الأول');
    if (!(openingFloat >= 0)) throw new Error('اكتب مبلغ بداية الدرج (ممكن يكون صفر)');
    const shift: Shift = {
      id: uid('shf-'),
      userId, userName,
      openedAt: new Date().toISOString(),
      openingFloat: round2(openingFloat),
      status: 'open',
    };
    const aud = this.makeAudit('shift.open', 'shift', shift.id,
      `فتح وردية — بداية الدرج ${round2(openingFloat)}`, userName, userId);
    this.commit({ ...st, shifts: [shift, ...st.shifts], audit: [aud, ...st.audit] });
    return shift;
  }

  shiftSales(shiftId: string): Sale[] {
    return this.state().sales.filter(s => s.shiftId === shiftId && !s.voided);
  }

  shiftSummary(shift: Shift) {
    const sales = this.shiftSales(shift.id);
    const returns = this.state().returns.filter(r => r.shiftId === shift.id);
    const pays = this.state().customerPayments.filter(p => p.shiftId === shift.id);
    let cash = 0, card = 0, wallet = 0;
    for (const s of sales) {
      const m = this.methodTotals(s);
      cash += m['cash'] ?? 0;
      card += m['card'] ?? 0;
      wallet += m['wallet'] ?? 0;
    }
    const credit = round2(sales.reduce((a, s) => a + Math.max(0, round2(s.total - s.paid - s.returnedTotal)), 0));
    const returnsTotal = round2(returns.reduce((a, r) => a + r.total, 0));
    const cashReturns = round2(returns.filter(r => (r.refundMethod ?? 'cash') === 'cash').reduce((a, r) => a + r.total, 0));
    // مرتجعات كاش من غير وردية: بتقع في نفس الفترة بس مش من درج الوردية — بتتعرض في سطر منفصل
    const windowEnd = shift.closedAt ? Date.parse(shift.closedAt) : Date.now();
    const offShift = this.state().returns.filter(r =>
      !r.shiftId && !r.test && (r.refundMethod ?? 'cash') === 'cash'
      && Date.parse(r.createdAt) >= Date.parse(shift.openedAt) && Date.parse(r.createdAt) <= windowEnd);
    const offShiftReturns = round2(offShift.reduce((a, r) => a + r.total, 0));
    const cashPayments = round2(pays.filter(p => p.method === 'cash').reduce((a, p) => a + p.amount, 0));
    const otherPayments = round2(pays.filter(p => p.method !== 'cash').reduce((a, p) => a + p.amount, 0));
    const expectedCash = round2(shift.openingFloat + cash - cashReturns + cashPayments);
    return {
      count: sales.length,
      total: round2(sales.reduce((a, s) => a + s.total, 0)),
      cash: round2(cash), card: round2(card), wallet: round2(wallet), credit,
      returnsTotal, cashReturns, cashPayments, otherPayments, expectedCash,
      offShiftReturns, offShiftReturnsCount: offShift.length,
    };
  }

  closeShift(shiftId: string, countedCash: number, note: string, closedByName: string, closedById: string): Shift {
    const st = this.state();
    const shift = st.shifts.find(s => s.id === shiftId);
    if (!shift) throw new Error('الوردية غير موجودة');
    if (shift.status !== 'open') throw new Error('الوردية مقفولة بالفعل');
    if (!(countedCash >= 0)) throw new Error('اكتب المبلغ المعدود في الدرج');
    const sum = this.shiftSummary(shift);
    const difference = round2(countedCash - sum.expectedCash);
    const closed: Shift = {
      ...shift,
      status: 'closed',
      closedAt: new Date().toISOString(),
      countedCash: round2(countedCash),
      expectedCash: sum.expectedCash,
      difference,
      closedByName,
      note: note?.trim() || undefined,
    };
    const aud = this.makeAudit('shift.close', 'shift', shift.id,
      `تقفيل وردية ${shift.userName} — متوقع ${sum.expectedCash} / معدود ${round2(countedCash)} / فرق ${difference}`,
      closedByName, closedById, difference);
    this.commit({
      ...st,
      shifts: st.shifts.map(s => s.id === shiftId ? closed : s),
      audit: [aud, ...st.audit],
    });
    return closed;
  }

  // ---------- النسخ الاحتياطي ----------
  private backupRunning = false;

  /** آخر نسخة ناجحة */
  lastBackup(): BackupMeta | undefined {
    return this.backups()[0];
  }

  /** نص البيانات الحالي — بيستخدمه النسخ على جهاز العميل (قراءة بس، مش بيغيّر أي حاجة) */
  snapshotPayload(): string {
    return this.backupPayload();
  }

  /** كل بيانات النظام كنص واحد — ده اللي بيتحفظ وبيترجع */
  private backupPayload(): string {
    const st = this.state();
    return JSON.stringify({
      version: st.version,
      seededAt: st.seededAt,
      items: st.items,
      batches: st.batches,
      sales: st.sales,
      returns: st.returns,
      purchases: st.purchases,
      suppliers: st.suppliers,
      supplierPayments: st.supplierPayments,
      supplierReturns: st.supplierReturns,
      customers: st.customers,
      customerPayments: st.customerPayments,
      shifts: st.shifts,
      stocktakes: st.stocktakes,
      audit: st.audit,
      settings: st.settings,
      invoiceSeq: st.invoiceSeq,
      // أرشيف التكلفة لازم يبقى جوه النسخة، وإلا الاستعادة تضيّع التكاليف
      privateCosts: this.costArchiveRows(),
    });
  }

  /** أرشيف التكلفة في صورة مستندات privateCosts — نفس شكل اللي على السيرفر */
  private costArchiveRows(): Array<{ id: string; data: Record<string, unknown> }> {
    if (!this.separateCosts || !this.canReadCost) return [];
    const rows = new Map<string, { id: string; data: Record<string, unknown> }>();
    const st = this.state();
    // التكلفة اللي لسه على المستند نفسه (قبل الأرشفة) بتتحسب كمان، وإلا النسخة تطلع ناقصة
    for (const item of st.items as Array<{ id: string; buyPrice?: number }>) {
      if (typeof item.buyPrice === 'number') rows.set(`items:${item.id}`, { id: `items:${item.id}`, data: { source: 'items', id: item.id, buyPrice: item.buyPrice } });
    }
    for (const batch of st.batches as Array<{ id: string; buyPrice?: number }>) {
      if (typeof batch.buyPrice === 'number') rows.set(`batches:${batch.id}`, { id: `batches:${batch.id}`, data: { source: 'batches', id: batch.id, buyPrice: batch.buyPrice } });
    }
    for (const [id, buyPrice] of this.itemCosts()) rows.set(`items:${id}`, { id: `items:${id}`, data: { source: 'items', id, buyPrice } });
    for (const [id, buyPrice] of this.batchCosts()) rows.set(`batches:${id}`, { id: `batches:${id}`, data: { source: 'batches', id, buyPrice } });
    for (const [id, cost] of this.oldInvoiceCosts()) rows.set(`invoices:${id}`, { id: `invoices:${id}`, data: { source: 'invoices', id, unitCosts: cost.unitCosts } });
    return [...rows.values()];
  }

  /** ملخص نسخة الجهاز قبل الاستعادة — بيرمي خطأ لو النسخة ناقصة */
  snapshotSummary(payload: string): string {
    const p = JSON.parse(payload) as Partial<DbState>;
    const count = (key: keyof DbState) => Array.isArray(p[key] as unknown) ? (p[key] as unknown[]).length : -1;
    const parts: Array<[string, number]> = [
      ['فاتورة', count('sales')], ['مرتجع', count('returns')], ['صنف', count('items')],
      ['تشغيلة', count('batches')], ['وردية', count('shifts')],
    ];
    if (parts.some(([, n]) => n < 0)) throw new Error('نسخة الجهاز ناقصة أو تالفة.');
    return parts.map(([label, n]) => `${n} ${label}`).join(' — ');
  }

  /**
   * استعادة من نسخة الجهاز: بتراجع كل حاجة، وبتاخد نسخة أمان من الحالة الحالية الأول،
   * وبترفض لو فيه سجلات جديدة مش موجودة في النسخة (عشان مايتمسحش شغل أحدث).
   */
  async restoreFromSnapshot(payload: string, userName: string, userId: string): Promise<void> {
    if (!this.separateCosts) throw new Error('الاستعادة من نسخة الجهاز متاحة على النسخة المتصلة بالسيرفر بس.');
    const p = JSON.parse(payload) as Partial<DbState> & { privateCosts?: Array<{ id: string; data: Record<string, unknown> }> };
    this.snapshotSummary(payload);
    if (!Number.isSafeInteger(p.invoiceSeq) || (p.invoiceSeq as number) < 1) throw new Error('نسخة الجهاز ناقصة رقم الفواتير.');
    const strip = (rows: Array<Record<string, unknown>> | undefined) => (rows ?? []).map(row => {
      const { id, buyPrice, ...data } = row as { id: string; buyPrice?: number } & Record<string, unknown>;
      return { id, data };
    });
    const collections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {
      items: strip(p.items as unknown as Array<Record<string, unknown>>),
      batches: strip(p.batches as unknown as Array<Record<string, unknown>>),
      invoices: strip(p.sales as unknown as Array<Record<string, unknown>>),
      returns: strip(p.returns as unknown as Array<Record<string, unknown>>),
      purchases: strip(p.purchases as unknown as Array<Record<string, unknown>>),
      suppliers: strip(p.suppliers as unknown as Array<Record<string, unknown>>),
      supplierPayments: strip(p.supplierPayments as unknown as Array<Record<string, unknown>>),
      supplierReturns: strip(p.supplierReturns as unknown as Array<Record<string, unknown>>),
      customers: strip(p.customers as unknown as Array<Record<string, unknown>>),
      customerPayments: strip(p.customerPayments as unknown as Array<Record<string, unknown>>),
      shifts: strip(p.shifts as unknown as Array<Record<string, unknown>>),
      stocktakes: strip(p.stocktakes as unknown as Array<Record<string, unknown>>),
      privateCosts: p.privateCosts ?? [],
      audit: strip(p.audit as unknown as Array<Record<string, unknown>>),
    };
    const settingsDoc = { settings: p.settings, invoiceSeq: p.invoiceSeq, version: p.version, seededAt: p.seededAt };
    const target = parseFirestoreBackup(JSON.stringify({ schema: 'eh-firestore-private-v2', storeId: this.storeId, settings: settingsDoc, collections }), this.storeId);
    const backups = new FirestoreBackupStore(fbDb, this.storeId);
    const current = await backups.read();
    backups.preview(target, current);
    const rollback = await backups.save(current, userName, userId, 'نسخة ما قبل الاستعادة من الجهاز');
    const entry = this.makeAudit('backup.restore', 'backup', 'نسخة الجهاز',
      'استعادة من نسخة الجهاز — نسخة الرجوع: ' + rollback.id, userName, userId);
    // بنقرأ الوضع الحالي تاني قبل الكتابة مباشرة، عشان أي تغيير حصل بين المراجعة والتنفيذ ما يفشّلش الاستعادة
    const fresh = await backups.read();
    backups.preview(target, fresh);
    await backups.apply(target, fresh, entry);
    await this.loadAll();
  }

  async createBackup(userName: string, userId: string, reason = 'نسخة يومية تلقائية'): Promise<BackupMeta> {
    if (this.separateCosts) {
      const backups = new FirestoreBackupStore(fbDb,this.storeId);
      return backups.save(await backups.read(),userName,userId,reason);
    }
    const payload = this.backupPayload();
    // الوضع المحلي: النسخة على الجهاز وترفع على درايف العميل (مفيش سيرفر)
    if (this.localEngine) {
      const st = this.state();
      const meta = await this.localEngine.backup(payload, userName, userId, reason, {
        items: st.items.length, batches: st.batches.length, sales: st.sales.length,
        returns: st.returns.length, purchases: st.purchases.length, customers: st.customers.length,
        shifts: st.shifts.length, audit: st.audit.length,
      });
      const aud = this.makeAudit('backup.create', 'backup', meta.id,
        `نسخة احتياطية ${reason} — ${(payload.length / 1024).toFixed(0)} ك.ب`, userName, userId);
      this.patch({ audit: [aud, ...this.state().audit] });
      this.backups.set([meta, ...this.backups()]);
      return meta;
    }
    if (this.demo) {
      const at = new Date().toISOString();
      const id = 'bk-' + at.replace(/[-:T.]/g, '').slice(0, 14);
      const counts: Record<string, number> = {
        items: this.state().items.length,
        batches: this.state().batches.length,
        sales: this.state().sales.length,
        returns: this.state().returns.length,
        purchases: this.state().purchases.length,
        customers: this.state().customers.length,
        shifts: this.state().shifts.length,
        audit: this.state().audit.length,
      };
      const meta: BackupMeta = { id, at, by: userName, userId, reason, parts: 1, sizeBytes: payload.length, counts };
      this.demoBackups = [{ meta, payload }, ...this.demoBackups].slice(0, 10);
      this.backups.set(this.demoBackups.map(b => b.meta));
      const aud = this.makeAudit('backup.create', 'backup', id,
        `نسخة احتياطية (تجريبية) ${reason} — ${(payload.length / 1024).toFixed(0)} ك.ب`, userName, userId);
      this.patch({ audit: [aud, ...this.state().audit] });
      return meta;
    }
    throw new Error('مسار النسخ الحالي غير متاح.');
  }

  /** نسخة يومية تلقائية: لو آخر نسخة أقدم من 20 ساعة */
  async ensureDailyBackup(userName: string, userId: string): Promise<BackupMeta | null> {
    if (this.demo) return null;
    if (!this.writable || this.backupRunning) return null;
    const last = this.lastBackup();
    if (last && Date.now() - Date.parse(last.at) < 20 * 3600 * 1000) return null;
    this.backupRunning = true;
    try {
      return await this.createBackup(userName, userId, 'نسخة يومية تلقائية');
    } catch (e) {
      console.error('daily backup failed', e);
      return null;
    } finally {
      this.backupRunning = false;
    }
  }

  async backupPayloadOf(id: string): Promise<string> {
    if (this.demo) {
      const hit = this.demoBackups.find(b => b.meta.id === id);
      if (!hit) throw new Error('مفيش بيانات محفوظة في النسخة دي');
      return hit.payload;
    }
    if (this.separateCosts) return new FirestoreBackupStore(fbDb,this.storeId).readPayload(id);
    const snap = await getDocs(query(this.storeCol('settings'), where('kind', '==', 'backupPart')));
    const parts = snap.docs
      .map(d => d.data() as { backupId?: string; seq: number; data: string })
      .filter(d => d.backupId === id)
      .sort((a, b) => a.seq - b.seq);
    if (!parts.length) throw new Error('مفيش بيانات محفوظة في النسخة دي');
    return parts.map(p => p.data).join('');
  }

  /** اللي هيضيع لو رجعنا النسخة دي: عناصر موجودة دلوقتي ومش موجودة في النسخة */
  async restoreImpact(id: string): Promise<{ at: string; lost: Array<{ label: string; count: number }>; invoices: number; others: number; changed?:number }> {
    const raw = await this.backupPayloadOf(id);
    if (this.separateCosts) {
      const backups = new FirestoreBackupStore(fbDb,this.storeId);
      const target = parseFirestoreBackup(raw,this.storeId);
      const changed = backups.preview(target,await backups.read());
      return { at:this.backups().find(b=>b.id===id)?.at??'',lost:[],invoices:0,others:0,changed };
    }
    const p = JSON.parse(raw) as Partial<DbState>;
    const st = this.state() as unknown as Record<string, unknown>;
    const cmp = (key: string, label: string) => {
      const inBackup = new Set(((p as unknown as Record<string, Array<{ id: string }>>)[key] ?? []).map(x => x.id));
      const now = (st[key] as Array<{ id: string }> | undefined) ?? [];
      return { label, count: now.filter(x => !inBackup.has(x.id)).length };
    };
    const rows = [
      cmp('sales', 'فاتورة'),
      cmp('returns', 'مرتجع'),
      cmp('purchases', 'توريد'),
      cmp('supplierPayments', 'دفعة مورد'),
      cmp('supplierReturns', 'مرتجع مورد'),
      cmp('customerPayments', 'تحصيل عميل'),
      cmp('customers', 'عميل'),
      cmp('items', 'صنف'),
      cmp('batches', 'تشغيلة'),
      cmp('shifts', 'وردية'),
      cmp('stocktakes', 'تسوية مخزون'),
    ].filter(r => r.count > 0);
    const invoices = rows.find(r => r.label === 'فاتورة')?.count ?? 0;
    const others = rows.reduce((a, r) => a + r.count, 0) - invoices;
    return { at: this.backups().find(b => b.id === id)?.at ?? '', lost: rows, invoices, others };
  }

  /**
   * عدّ السجلات اللي زرار «مسح البيانات» هيمسحها — بيتعرض للمدير قبل التأكيد.
   * ملاحظة: الزرار ده مؤقت للتجربة، ولازم يتشال قبل أول عميل حقيقي (شوف README).
   */
  dataCounts(): Record<string, number> {
    const s = this.state();
    return {
      items: s.items.length,
      batches: s.batches.length,
      sales: s.sales.length,
      returns: s.returns.length,
      purchases: s.purchases.length,
      suppliers: s.suppliers.length,
      supplierPayments: s.supplierPayments.length,
      supplierReturns: s.supplierReturns.length,
      customers: s.customers.length,
      customerPayments: s.customerPayments.length,
      shifts: s.shifts.length,
      stocktakes: s.stocktakes.length,
    };
  }

  /**
   * مسح البيانات التجريبية (مؤقت — يتشال قبل أول عميل حقيقي).
   * - للمدير بس (نفس شرط القواعد على السيرفر: role == admin، والكتابة على المتجر أصلاً admin-only).
   * - بياخد نسخة كاملة في مكان منفصل الأول، والاسترجاع بيرجع منها بالظبط (restoreBackup).
   * - سجل التدقيق بيفضل، وبيتضاف عليه سطر المسح بعدد السجلات.
   */
  async wipeAllData(userName: string, userId: string): Promise<{ snapshotId: string; counts: Record<string, number>; total: number }> {
    if (!this.canManageTestEffect) throw new Error('مسح البيانات للمدير بس');
    if (!userId) throw new Error('مفيش مستخدم مسجّل');
    if (!this.separateCosts) throw new Error('المسح متاح على وضع السيرفر بس');
    const storeId = this.storeId;
    const backups = new FirestoreBackupStore(fbDb, storeId);
    const current = await backups.read();
    const snapshot = await backups.save(current, userName, userId, 'نسخة قبل مسح البيانات التجريبية');
    const counts = this.dataCounts();
    const total = Object.values(counts).reduce((a, n) => a + n, 0);
    if (this.storeId !== storeId || fbAuth.currentUser?.uid !== userId) throw new Error('جلسة المسح اتغيرت.');
    const entry = this.makeAudit('data.wipe', 'backup', snapshot.id,
      `مسح البيانات: ${total} سجل (${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join('، ')}) — نسخة قبل المسح ${snapshot.id}`,
      userName, userId);
    // المسح الفعلي: حذف مستندات كل مجموعة ما عدا سجل التدقيق (التاريخ بيفضل) — الإعدادات ما بتتمسحش
    let deleted = 0;
    for (const [name, rows] of Object.entries(current.collections)) {
      if (name === 'audit') continue;
      for (const row of rows) {
        await deleteDoc(doc(fbDb, 'stores', storeId, name, String((row as { id?: string }).id ?? '')));
        deleted++;
      }
    }
    // سطر المسح في السجل — بيتكتب بعد الحذف عشان يفضل موجود
    await setDoc(doc(fbDb, 'stores', storeId, 'audit', entry.id), entry as unknown as Record<string, unknown>);
    await this.loadAll();
    if (deleted !== total) throw new Error(`اتمسح ${deleted} من ${total} سجل — راجع البيانات`);
    return { snapshotId: snapshot.id, counts, total };
  }

  /** استعادة نسخة: بترجّع كل البيانات لحظة النسخة، وبتتسجل في سجل الحركات */
  async restoreBackup(id: string, userName: string, userId: string): Promise<void> {
    if (this.separateCosts) {
      const storeId=this.storeId;
      const backups = new FirestoreBackupStore(fbDb,storeId);
      const target=parseFirestoreBackup(await backups.readPayload(id),storeId);
      const current=await backups.read();
      backups.preview(target,current);
      const rollback=await backups.save(current,userName,userId,'نسخة ما قبل الاستعادة');
      if (this.storeId!==storeId || fbAuth.currentUser?.uid!==userId) throw new Error('جلسة الاستعادة اتغيرت.');
      const entry=this.makeAudit('backup.restore','backup',id,'مطابقة الأرصدة والفواتير وأرشيف التكلفة بعد الكتابة، نسخة الرجوع: '+rollback.id,userName,userId);
      await backups.apply(target,current,entry);
      await this.loadAll();
      return;
    }
    // نسخة أمان من الحالة الحالية قبل أي استعادة — عشان الاستعادة نفسها تبقى قابلة للتراجع
    await this.createBackup(userName, userId, 'نسخة ما قبل الاستعادة');
    const raw = await this.backupPayloadOf(id);
    const payload = JSON.parse(raw) as Partial<DbState>;
    if (!Array.isArray(payload.items) || !Array.isArray(payload.sales)) {
      throw new Error('النسخة تالفة أو مش نسخة نظام صالحة');
    }
    const meta = this.backups().find(b => b.id === id);
    const next: DbState = {
      ...this.state(),
      version: payload.version ?? this.state().version,
      seededAt: payload.seededAt ?? this.state().seededAt,
      items: payload.items ?? [],
      batches: payload.batches ?? [],
      sales: payload.sales ?? [],
      returns: payload.returns ?? [],
      purchases: payload.purchases ?? [],
      suppliers: payload.suppliers ?? [],
      supplierPayments: payload.supplierPayments ?? this.state().supplierPayments,
      supplierReturns: payload.supplierReturns ?? this.state().supplierReturns,
      customers: payload.customers ?? [],
      customerPayments: payload.customerPayments ?? [],
      shifts: payload.shifts ?? [],
      stocktakes: payload.stocktakes ?? this.state().stocktakes,
      settings: payload.settings ?? this.state().settings,
      invoiceSeq: payload.invoiceSeq ?? this.state().invoiceSeq,
      // سجل الحركات للقراءة بس على السيرفر — مبنمسحوش ومبنعدلوش، بنضيف عليه حركة الاستعادة
      audit: this.state().audit,
    };
    const aud = this.makeAudit('backup.restore', 'backup', id,
      `استعادة نسخة احتياطية بتاريخ ${meta ? meta.at : id} — ${next.sales.length} فاتورة و${next.items.length} صنف`,
      userName, userId);
    next.audit = [aud, ...next.audit];
    this.commit(next);
    if (this.demo) return;
    // تأكيد إن الكتابة نفذت فعلًا على السيرفر
    if (this.syncError()) throw new Error('الاستعادة ما وصلتش للسيرفر: ' + this.syncError());
  }

  // ---------- المستخدمين ----------
  saveUser(u: User) {
    const users = this.state().users.slice();
    const i = users.findIndex(x => x.id === u.id);
    if (i >= 0) users[i] = { ...u };
    else users.push({ ...u, id: u.id || uid('u-') });
    this.patch({ users });
  }

  /**
   * حذف ناعم: بنقفل الحساب ونعلّمه محذوف — المستند بيفضل زي ما هو (القواعد بتمنع الحذف النهائي).
   * مهم: مجموعة users مش بتتكتب من flush (الحساب الحقيقي في Auth)، فالكتابة هنا مباشرة
   * بـsetDoc merge زي updateUserDoc بالظبط — وإلا الحذف بيبقى في الذاكرة بس ويرجع بعد reload.
   */
  async softDeleteUser(id: string, by: { id: string; name: string }): Promise<void> {
    const now = new Date().toISOString();
    const users = this.state().users.map(u => u.id === id
      ? { ...u, active: false, deleted: true, deletedAt: now, deletedBy: by.name }
      : u);
    if (!users.some(u => u.role === 'admin' && !u.deleted)) throw new Error('لازم يفضل مدير واحد على الأقل');
    if (!this.demo) {
      try {
        await setDoc(doc(fbDb, 'users', id), { deleted: true, deletedAt: now, deletedBy: by.name, active: false }, { merge: true });
      } catch (e) {
        const msg = (e as { code?: string; message?: string })?.code || (e as Error)?.message || '';
        throw new Error(msg.includes('permission') ? 'مقدرتش أحذف — السيرفر رفض العملية (صلاحيات)' : 'مقدرتش أحذف — الكتابة على السيرفر فشلت');
      }
    }
    // الحالة بتتغير بعد نجاح الكتابة بس، عشان الصف مايختفيش وهو لسه موجود
    this.patch({ users });
  }

  deleteUser(id: string) {
    const users = this.state().users.filter(u => u.id !== id);
    if (!users.some(u => u.role === 'admin')) throw new Error('لازم يفضل مدير واحد على الأقل');
    this.patch({ users });
  }

  updateSettings(s: Settings) {
    this.patch({ settings: { ...s } });
  }

  resetDemo() {
    this.commit(buildSeed());
  }

  seedAgeDays(): number {
    const d = new Date(this.state().seededAt);
    return Math.floor((Date.now() - d.getTime()) / 86400000);
  }

  todayRange(): { from: string; to: string } {
    return { from: todayISO() + 'T00:00:00', to: todayISO() + 'T23:59:59' };
  }
}

export type { Role };
