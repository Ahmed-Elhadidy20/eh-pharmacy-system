import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Batch } from '../core/models';
import { daysUntil, fmtDate, money, moneyShort } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';

@Component({
  selector: 'app-alerts',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div>
        <h1>التنبيهات</h1>
        <p class="muted small">متابعة الصلاحية والنواقص قبل ما تتحول لخسارة — ومن هنا تنفّذ الإجراء على طول</p>
      </div>

      <div class="grid stats">
        <div class="card kpi">
          <div class="row between"><span class="label">دفعات منتهية</span><span class="ico" style="background:#fee2e2;color:#b91c1c"><app-icon name="alert" [size]="18" /></span></div>
          <div class="value num" style="color:#b91c1c">{{ expired().length }}</div>
          <div class="foot">قيمتها {{ moneyShort(expiredValue()) }} — اعمل مرتجع للمورد</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">قربت تنتهي</span><span class="ico" style="background:#fef3c7;color:#b45309"><app-icon name="bell" [size]="18" /></span></div>
          <div class="value num" style="color:#b45309">{{ soon().length }}</div>
          <div class="foot">قيمتها {{ moneyShort(soonValue()) }}</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">تحت الحد الأدنى</span><span class="ico"><app-icon name="box" [size]="18" /></span></div>
          <div class="value num">{{ low().length }}</div>
          <div class="foot">أصناف محتاجة طلب توريد</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>الصلاحية</h3>
          <div style="min-width:170px">
            <app-picker [options]="dayOptions" [value]="days().toString()" (valueChange)="days.set(+$event || 30)" placeholder="المدة…" />
          </div>
        </div>
        <div class="filters">
          <input placeholder="فلترة بالصنف أو رقم التشغيلة…" [ngModel]="q()" (ngModelChange)="q.set($event)">
          <div style="min-width:170px">
            <app-picker [options]="statusOptions" [value]="status()" (valueChange)="setStatus($event)" placeholder="الحالة…" />
          </div>
          <span class="tiny muted">{{ filteredExpiry().length }} من {{ expiryList().length }} دفعة</span>
          @if (q() || status() !== 'all') {
            <button class="btn ghost tiny-btn" (click)="clearFilters()">مسح الفلاتر</button>
          }
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الصنف</th><th>التشغيلة</th><th>الانتهاء</th><th>المتبقي</th><th>الكمية</th><th>القيمة</th><th>الحالة</th><th>إجراء</th></tr></thead>
            <tbody>
              @for (b of filteredExpiry(); track b.id) {
                <tr>
                  <td data-l="الصنف" style="font-weight:600">{{ name(b.itemId) }}</td>
                  <td data-l="التشغيلة" class="num tiny">{{ b.batchNo }}</td>
                  <td data-l="الانتهاء" class="tiny">{{ date(b.expiry) }}</td>
                  <td data-l="المتبقي" class="tiny num">{{ daysUntil(b.expiry) }} يوم</td>
                  <td data-l="الكمية" class="num">{{ b.qty }}</td>
                  <td data-l="القيمة" class="num">{{ moneyShort(b.qty * b.buyPrice) }}</td>
                  <td data-l="الحالة">
                    @if (daysUntil(b.expiry) < 0) { <span class="badge danger">منتهية</span> }
                    @else if (daysUntil(b.expiry) <= 30) { <span class="badge warn">قريبة جداً</span> }
                    @else { <span class="badge">تحت المتابعة</span> }
                  </td>
                  <td data-l="إجراء">
                    <div class="row" style="gap:6px;flex-wrap:wrap">
                      @if (daysUntil(b.expiry) < 0) {
                        <button class="btn ghost tiny-btn" (click)="openWriteOff(b)">إعدام منتهي</button>
                      }
                      <button class="btn ghost tiny-btn" (click)="openReturn(b)">مرتجع مورد</button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="8"><div class="empty"><span class="big">✅</span> مفيش دفعات مطابقة للفلتر في الفترة دي</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>النواقص (تحت الحد الأدنى)</h3>
          <div class="row" style="gap:8px">
            @if (low().length) { <span class="badge warn">{{ low().length }} صنف</span> }
            @if (low().length) {
              <button class="btn tiny-btn" (click)="openOrder(low().map(i => ({ itemId: i.id, qty: i.minStock * 2 - stock(i.id) })))">
                <app-icon name="cart" [size]="15" /> طلب توريد لكل النواقص
              </button>
            }
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الصنف</th><th>المادة الفعالة</th><th>المخزون</th><th>الحد الأدنى</th><th>المطلوب طلبه</th><th>إجراء</th></tr></thead>
            <tbody>
              @for (i of low(); track i.id) {
                <tr>
                  <td data-l="الصنف" style="font-weight:600">{{ i.tradeName }}</td>
                  <td data-l="المادة الفعالة" class="tiny muted">{{ i.scientificName }}</td>
                  <td data-l="المخزون"><span class="badge" [class.danger]="stock(i.id) === 0" [class.warn]="stock(i.id) > 0">{{ stock(i.id) }}</span></td>
                  <td data-l="الحد الأدنى" class="num">{{ i.minStock }}</td>
                  <td data-l="المطلوب طلبه" class="num" style="font-weight:700">{{ i.minStock * 2 - stock(i.id) }}</td>
                  <td data-l="إجراء"><button class="btn ghost tiny-btn" (click)="openOrder([{ itemId: i.id, qty: i.minStock * 2 - stock(i.id) }])">طلب توريد</button></td>
                </tr>
              } @empty {
                <tr><td colspan="6"><div class="empty"><span class="big">✅</span> كل الأصناف فوق الحد الأدنى</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    @if (writeOffBatch(); as b) {
      <div class="overlay" (click)="writeOffBatch.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>إعدام دفعة منتهية</h3>
              <div class="tiny muted">{{ name(b.itemId) }} — تشغيلة {{ b.batchNo }} — انتهت {{ date(b.expiry) }}</div>
            </div>
            <button class="icon-btn" (click)="writeOffBatch.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label>الكمية المطلوب إعدامها (المتاح {{ b.qty }})</label>
              <input class="num" type="number" min="0" [max]="b.qty" placeholder="اكتب الكمية بنفسك" [ngModel]="woQty()" (ngModelChange)="woQty.set($event === null || $event === '' ? null : +$event)">
            </div>
            <div class="field">
              <label>سبب الإعدام</label>
              <input [ngModel]="woReason()" (ngModelChange)="woReason.set($event)">
            </div>
            @if (woAll()) {
              <div class="warn-all">
                <b>هتعدم التشغيلة كلها ({{ b.qty }} وحدة) — متأكد؟</b>
                <div class="tiny">الخطوة دي بتشيل كل الكمية من المخزون. لو مش قاصد، رجّع واكتب كمية أقل.</div>
              </div>
            }
            <p class="tiny muted">الإعدام بيسجّل تسوية مخزون باسمك ووقتها في سجل الحركات، والكمية بتتشال من رصيد الصنف.</p>
          </div>
          <div class="modal-foot">
            @if (woAll()) {
              <button class="btn danger" (click)="confirmWriteOff()">أيوه، اعدم التشغيلة كلها</button>
              <button class="btn ghost" (click)="woAll.set(false)">رجوع</button>
            } @else {
              <button class="btn danger" [disabled]="!woValid()" (click)="confirmWriteOff()">تأكيد الإعدام</button>
              <button class="btn ghost" (click)="writeOffBatch.set(null)">إلغاء</button>
            }
          </div>
        </div>
      </div>
    }

    @if (returnBatch(); as b) {
      <div class="overlay" (click)="returnBatch.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>مرتجع مورد</h3>
              <div class="tiny muted">{{ name(b.itemId) }} — تشغيلة {{ b.batchNo }} — انتهاء {{ date(b.expiry) }}</div>
            </div>
            <button class="icon-btn" (click)="returnBatch.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label>المورد</label>
              <app-picker [options]="supplierOptions()" [value]="retSupplier()" (valueChange)="retSupplier.set($event)" placeholder="اكتب اسم المورد…" />
            </div>
            <div class="field">
              <label>الكمية (المتاح {{ retAvail() }})</label>
              <input class="num" type="number" min="0" [max]="retAvail()" placeholder="اكتب الكمية بنفسك" [ngModel]="retQty()" (ngModelChange)="retQty.set($event === null || $event === '' ? null : +$event)">
            </div>
            <div class="field">
              <label>سبب المرتجع</label>
              <input [ngModel]="retReason()" (ngModelChange)="retReason.set($event)">
            </div>
            @if (retAll()) {
              <div class="warn-all">
                <b>هترجّع كل الكمية المتاحة ({{ retAvail() }} وحدة) للمورد — متأكد؟</b>
                <div class="tiny">الخطوة دي بتشيل الكمية كلها من المخزون.</div>
              </div>
            }
            <p class="tiny muted">المرتجع بيخصم الكمية من المخزون ويقلّل رصيد المورد، ومتسجّل في سجل الحركات.</p>
          </div>
          <div class="modal-foot">
            @if (retAll()) {
              <button class="btn" (click)="confirmReturn()">أيوه، رجّع الكمية كلها</button>
              <button class="btn ghost" (click)="retAll.set(false)">رجوع</button>
            } @else {
              <button class="btn" [disabled]="!retValid()" (click)="confirmReturn()">تأكيد المرتجع</button>
              <button class="btn ghost" (click)="returnBatch.set(null)">إلغاء</button>
            }
          </div>
        </div>
      </div>
    }

    @if (orderLines(); as lines) {
      <div class="overlay no-print" (click)="orderLines.set(null)">
        <div class="modal narrow receipt-print" (click)="$event.stopPropagation()">
          <div class="modal-head no-print">
            <div>
              <h3>طلب توريد</h3>
              <div class="tiny muted">{{ lines.length }} صنف — {{ date(today) }}</div>
            </div>
            <button class="icon-btn" (click)="orderLines.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="z-head">
              <b>{{ db.settings().storeName }}</b>
              <div class="tiny">{{ db.settings().address }}</div>
              <div class="tiny">طلب توريد — {{ date(today) }}</div>
              <div class="tiny">مقدّم الطلب: {{ auth.user()?.name }}</div>
            </div>
            <div class="field no-print" style="margin-bottom:10px">
              <label>المورد (للطباعة فقط)</label>
              <app-picker [options]="supplierOptions(true)" [value]="orderSupplier()" (valueChange)="orderSupplier.set($event)" placeholder="اكتب اسم المورد…" />
            </div>
            @if (orderSupplierName()) { <div class="tiny" style="margin-bottom:6px">المورد: <b>{{ orderSupplierName() }}</b></div> }
            <table>
              <thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الشراء</th><th>القيمة</th></tr></thead>
              <tbody>
                @for (l of lines; track l.itemId) {
                  <tr>
                    <td>{{ name(l.itemId) }}</td>
                    <td class="num">{{ l.qty }}</td>
                    <td class="num">{{ money(buyOf(l.itemId)) }}</td>
                    <td class="num">{{ money(l.qty * buyOf(l.itemId)) }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <div class="sum-rows" style="margin-top:8px">
              <div class="row between expected"><span>إجمالي الطلب التقديري</span><span class="num">{{ money(orderTotal(lines)) }}</span></div>
            </div>
            <p class="tiny muted" style="margin-top:8px">ده طلب توريد للطباعة أو الإرسال للمورد — مش بيدخل مخزون. التوريد الفعلي بيتسجّل من صفحة المشتريات والتوريد.</p>
          </div>
          <div class="modal-foot no-print">
            <button class="btn" (click)="printOrder()">طباعة الطلب</button>
            <button class="btn ghost" (click)="orderLines.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .stats{grid-template-columns:repeat(3,minmax(0,1fr))}
    @media(max-width:800px){.stats{grid-template-columns:1fr}}
    .filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:0 16px 12px}
    .filters input{flex:1;min-width:180px}
    .filters select{width:auto}
    .tiny-btn{padding:5px 10px;font-size:12px}
    .warn-all{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:12px;padding:10px 12px;margin:10px 0;display:grid;gap:4px}
    @media(max-width:640px){
      .filters{padding:0 12px 10px}
      .filters input{min-width:0;flex:1 1 100%}
      table thead{display:none}
      table,tbody,tr,td{display:block;width:100%}
      tr{border:1px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:10px;background:#fff}
      td{border:0;padding:3px 0;display:flex;justify-content:space-between;gap:10px;text-align:end}
      td::before{content:attr(data-l);color:var(--muted);font-size:12px;font-weight:600;text-align:start}
    }
  `],
})
export class AlertsPage {
  db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);
  moneyShort = moneyShort;
  money = money;
  date = fmtDate;
  daysUntil = daysUntil;
  today = new Date().toISOString().slice(0, 10);

  setStatus(v: string) { this.status.set(v as 'all' | 'expired' | 'very' | 'watch'); }

  dayOptions = [
    { value: '30', label: 'خلال 30 يوم' },
    { value: '60', label: 'خلال 60 يوم' },
    { value: '90', label: 'خلال 90 يوم' },
    { value: '180', label: 'خلال 180 يوم' },
  ];
  statusOptions = [
    { value: 'all', label: 'كل الحالات' },
    { value: 'expired', label: 'منتهية' },
    { value: 'very', label: 'قريبة جدًا (30 يوم)' },
    { value: 'watch', label: 'تحت المتابعة' },
  ];
  supplierOptions = (withEmpty = false) => [
    ...(withEmpty ? [{ value: '', label: '— بدون تحديد —' }] : []),
    ...this.db.suppliers().map(s => ({ value: s.id, label: s.name })),
  ];

  days = signal(90);
  q = signal('');
  status = signal<'all' | 'expired' | 'very' | 'watch'>('all');

  expired = computed(() => this.db.expiredBatches());
  expiredValue = computed(() => this.expired().reduce((a, b) => a + b.qty * b.buyPrice, 0));

  soon = computed(() => this.db.batches()
    .filter(b => b.qty > 0 && daysUntil(b.expiry) >= 0 && daysUntil(b.expiry) <= this.days())
    .sort((a, b) => a.expiry.localeCompare(b.expiry)));
  soonValue = computed(() => this.soon().reduce((a, b) => a + b.qty * b.buyPrice, 0));

  expiryList = computed(() => [...this.expired(), ...this.soon()].sort((a, b) => a.expiry.localeCompare(b.expiry)));

  filteredExpiry = computed(() => {
    const q = this.q().trim().toLowerCase();
    const st = this.status();
    return this.expiryList().filter(b => {
      const d = daysUntil(b.expiry);
      if (st === 'expired' && d >= 0) return false;
      if (st === 'very' && !(d >= 0 && d <= 30)) return false;
      if (st === 'watch' && d <= 30) return false;
      if (!q) return true;
      return (this.name(b.itemId) + ' ' + b.batchNo).toLowerCase().includes(q);
    });
  });

  clearFilters() {
    this.q.set('');
    this.status.set('all');
  }

  low = computed(() => this.db.lowStockItems().sort((a, b) => this.db.stockOf(a.id) - this.db.stockOf(b.id)));

  // ---------- إعدام منتهي ----------
  writeOffBatch = signal<Batch | null>(null);
  woQty = signal<number | null>(null);
  woReason = signal('');
  woAll = signal(false);

  openWriteOff(b: Batch) {
    this.woQty.set(null);
    this.woAll.set(false);
    this.woReason.set('إعدام دفعة منتهية — تشغيلة ' + b.batchNo);
    this.writeOffBatch.set(b);
  }

  woValid() {
    const b = this.writeOffBatch();
    const q = this.woQty();
    return !!b && q !== null && q > 0 && q <= b.qty;
  }

  confirmWriteOff() {
    const b = this.writeOffBatch();
    const u = this.auth.user();
    const qty = this.woQty();
    if (!b || !u) return;
    if (qty === null || !(qty > 0)) {
      this.toast.show('اكتب الكمية المطلوب إعدامها', 'err');
      return;
    }
    if (qty > b.qty) {
      this.toast.show(`المتاح من التشغيلة ${b.qty} بس`, 'err');
      return;
    }
    if (qty === b.qty && !this.woAll()) {
      this.woAll.set(true);
      return;
    }
    try {
      this.db.writeOff(b.itemId, qty, this.woReason(), u.name, u.id);
      this.toast.show(`اتعدم ${qty} من «${this.name(b.itemId)}»`, 'ok');
      this.writeOffBatch.set(null);
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  // ---------- مرتجع مورد ----------
  returnBatch = signal<Batch | null>(null);
  retQty = signal<number | null>(null);
  retReason = signal('');
  retSupplier = signal('');
  retAll = signal(false);

  retAvail() {
    const b = this.returnBatch();
    return b ? this.db.stockOf(b.itemId) : 0;
  }

  openReturn(b: Batch) {
    this.retQty.set(null);
    this.retAll.set(false);
    this.retReason.set('مرتجع دفعة — تشغيلة ' + b.batchNo);
    const sup = b.supplierId ?? this.db.suppliers()[0]?.id ?? '';
    this.retSupplier.set(sup);
    this.returnBatch.set(b);
  }

  retValid() {
    const q = this.retQty();
    return q !== null && q > 0 && q <= this.retAvail();
  }

  confirmReturn() {
    const b = this.returnBatch();
    const u = this.auth.user();
    const qty = this.retQty();
    if (!b || !u) return;
    if (qty === null || !(qty > 0)) {
      this.toast.show('اكتب الكمية المطلوب إرجاعها', 'err');
      return;
    }
    if (qty > this.retAvail()) {
      this.toast.show(`المتاح من الصنف ${this.retAvail()} بس`, 'err');
      return;
    }
    if (qty === this.retAvail() && !this.retAll()) {
      this.retAll.set(true);
      return;
    }
    try {
      this.db.returnToSupplier({
        supplierId: this.retSupplier(),
        lines: [{ itemId: b.itemId, qty }],
        reason: this.retReason(),
        userName: u.name,
        userId: u.id,
      });
      this.toast.show(`اتعمل مرتجع ${qty} من «${this.name(b.itemId)}» للمورد`, 'ok');
      this.returnBatch.set(null);
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  // ---------- طلب توريد ----------
  orderLines = signal<Array<{ itemId: string; qty: number }> | null>(null);
  orderSupplier = signal('');

  openOrder(lines: Array<{ itemId: string; qty: number }>) {
    this.orderLines.set(lines.filter(l => l.qty > 0));
  }

  orderSupplierName() {
    const id = this.orderSupplier();
    return id ? (this.db.suppliers().find(s => s.id === id)?.name ?? '') : '';
  }

  buyOf(itemId: string) { return this.db.item(itemId)?.buyPrice ?? 0; }
  orderTotal(lines: Array<{ itemId: string; qty: number }>) {
    return lines.reduce((a, l) => a + l.qty * this.buyOf(l.itemId), 0);
  }
  printOrder() { window.print(); }

  name(id: string) { return this.db.item(id)?.tradeName ?? id; }
  stock(id: string) { return this.db.stockOf(id); }
}
