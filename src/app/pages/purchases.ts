import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Item, Purchase, PurchaseLine } from '../core/models';
import { fmtDate, fmtDateTime, money, moneyShort, ymd, addDays } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';

@Component({
  selector: 'app-purchases',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>المشتريات والتوريد</h1>
          <p class="muted small">{{ list().length }} عملية توريد — إجمالي {{ moneyShort(totalValue()) }}</p>
        </div>
        @if (auth.can('purchases')) {
          <button class="btn" (click)="openNew()"><app-icon name="plus" [size]="16" /> توريد جديد</button>
        }
      </div>

      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>رقم العملية</th><th>المورد</th><th>التاريخ</th><th>الأصناف</th><th>القيمة</th><th></th></tr></thead>
            <tbody>
              @for (p of list(); track p.id) {
                <tr>
                  <td class="num" style="font-weight:700">{{ p.invoiceNo }}</td>
                  <td>{{ p.supplierName }}</td>
                  <td class="tiny muted">{{ when(p.createdAt) }}</td>
                  <td class="tiny">{{ p.lines.length }} صنف / {{ qty(p) }} وحدة</td>
                  <td class="num" style="font-weight:700">{{ money(p.total) }}</td>
                  <td><button class="icon-btn" (click)="detail.set(p)"><app-icon name="receipt" [size]="15" /></button></td>
                </tr>
              } @empty {
                <tr><td colspan="6"><div class="empty"><span class="big">🚚</span> مفيش عمليات توريد مسجلة</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      @if (!auth.can('purchases')) {
        <div class="card card-pad small muted">حساب العرض التجريبي للقراءة فقط — تسجيل التوريد متاح للمدير والصيدلي.</div>
      }
    </div>

    @if (detail(); as p) {
      <div class="overlay" (click)="detail.set(null)">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div><h3>{{ p.invoiceNo }}</h3><div class="tiny muted">{{ p.supplierName }} — {{ when(p.createdAt) }}</div></div>
            <button class="icon-btn" (click)="detail.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <table>
              <thead><tr><th>الصنف</th><th>التشغيلة</th><th>الانتهاء</th><th>الكمية</th><th>سعر الشراء</th><th>الإجمالي</th></tr></thead>
              <tbody>
                @for (l of p.lines; track l.itemId + l.batchNo) {
                  <tr>
                    <td>{{ l.name }}</td>
                    <td class="num tiny">{{ l.batchNo }}</td>
                    <td class="tiny">{{ date(l.expiry) }}</td>
                    <td class="num">{{ l.qty }}</td>
                    <td class="num">{{ moneyShort(l.buyPrice) }}</td>
                    <td class="num">{{ moneyShort(l.qty * l.buyPrice) }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <div class="row between" style="margin-top:14px;font-weight:800;font-size:17px">
              <span>إجمالي الفاتورة</span><span class="num">{{ money(p.total) }}</span>
            </div>
          </div>
          <div class="modal-foot"><button class="btn ghost" (click)="detail.set(null)">إغلاق</button></div>
        </div>
      </div>
    }

    @if (creating()) {
      <div class="overlay" (click)="creating.set(false)">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>توريد جديد</h3>
            <button class="icon-btn" (click)="creating.set(false)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label>المورد *</label>
                <app-picker [options]="supplierOptions()" [value]="supplierId" (valueChange)="supplierId = $event" placeholder="اكتب اسم المورد…" />
              </div>
              <div class="field">
                <label>رقم فاتورة المورد</label>
                <input [(ngModel)]="supplierInvoice" placeholder="مثال: 45871">
              </div>
            </div>

            <div class="divider"></div>
            <div class="row between">
              <b class="small">الأصناف</b>
              <button class="btn soft xs" (click)="addLine()"><app-icon name="plus" [size]="14" /> إضافة صنف</button>
            </div>

            <div class="lines">
              @for (l of lines(); track $index) {
                <div class="line-card">
                  <div class="field full">
                    @if (l.itemId) {
                      <div class="row between"><strong>{{ l.name }}</strong><button type="button" class="btn ghost xs" (click)="clearItem($index)">تغيير الصنف</button></div>
                    } @else {
                      <label class="tiny" [attr.for]="'purchase-search-' + $index">بحث عن صنف</label>
                      <input [id]="'purchase-search-' + $index" [ngModel]="searches()[$index] || ''" (ngModelChange)="searchItem($index, $event)" placeholder="اسم الصنف أو الباركود" autocomplete="off">
                      @if (searches()[$index]?.trim()) {
                        <div class="purchase-results stack" aria-label="نتائج البحث">
                          @for (i of findItems($index); track i.id) {
                            <button type="button" class="btn ghost sm" (click)="setLine($index, 'itemId', i.id)">{{ i.tradeName }} <span class="tiny muted">{{ i.barcode }}</span></button>
                          } @empty { <p class="tiny muted">مفيش صنف مطابق</p> }
                        </div>
                      }
                    }
                  </div>
                  <div class="line-grid">
                    <div class="field">
                      <label class="tiny">رقم التشغيلة</label>
                      <input [ngModel]="l.batchNo" (ngModelChange)="setLine($index, 'batchNo', $event)" placeholder="B1234">
                    </div>
                    <div class="field">
                      <label class="tiny">تاريخ الانتهاء</label>
                      <input type="date" [ngModel]="l.expiry" (ngModelChange)="setLine($index, 'expiry', $event)">
                    </div>
                    <div class="field">
                      <label class="tiny">الكمية</label>
                      <input type="number" min="1" [ngModel]="l.qty" (ngModelChange)="setLine($index, 'qty', +$event)">
                    </div>
                    <div class="field">
                      <label class="tiny">سعر الشراء</label>
                      <input type="number" min="0" step="0.5" [ngModel]="l.buyPrice" (ngModelChange)="setLine($index, 'buyPrice', +$event)">
                    </div>
                  </div>
                  <button class="btn ghost xs" style="align-self:flex-start;color:#b91c1c" (click)="removeLine($index)">
                    <app-icon name="trash" [size]="13" /> حذف
                  </button>
                </div>
              } @empty {
                <div class="empty small">أضف صنف واحد على الأقل</div>
              }
            </div>
          </div>
          <div class="modal-foot" style="justify-content:space-between">
            <div style="font-weight:800">الإجمالي: {{ money(linesTotal()) }}</div>
            <div class="row">
              <button class="btn" (click)="save()">حفظ التوريد</button>
              <button class="btn ghost" (click)="creating.set(false)">إلغاء</button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .purchase-results{max-height:160px;overflow:auto;align-items:stretch}
    .lines{display:flex;flex-direction:column;gap:10px;margin-top:10px}
    .line-card{display:flex;flex-direction:column;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:12px;padding:12px}
    .line-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
    @media(max-width:700px){.line-grid{grid-template-columns:1fr 1fr}}
    td .icon-btn{width:30px;height:30px}
  `],
})
export class PurchasesPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  money = money;
  moneyShort = moneyShort;
  when = fmtDateTime;
  date = fmtDate;

  creating = signal(false);
  detail = signal<Purchase | null>(null);
  supplierOptions = () => [
    { value: '', label: '— بدون مورد —' },
    ...this.suppliers().map(x => ({ value: x.id, label: x.name })),
  ];
  supplierId = '';
  supplierInvoice = '';
  lines = signal<PurchaseLine[]>([]);
  searches = signal<string[]>([]);

  items = computed(() => this.db.items().filter(i => i.active));
  suppliers = this.db.suppliers;
  list = computed(() => [...this.db.purchases()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  totalValue = computed(() => this.list().reduce((a, p) => a + p.total, 0));

  qty(p: Purchase) { return p.lines.reduce((a, l) => a + l.qty, 0); }
  linesTotal() { return this.lines().reduce((a, l) => a + (l.qty || 0) * (l.buyPrice || 0), 0); }

  openNew() {
    this.supplierId = '';
    this.supplierInvoice = '';
    this.lines.set([]);
    this.searches.set([]);
    this.addLine();
    this.creating.set(true);
  }

  addLine() {
    this.searches.update(q => [...q, '']);
    this.lines.set([...this.lines(), {
      itemId: '',
      name: '',
      batchNo: '',
      expiry: ymd(addDays(new Date(), 365)),
      qty: 1,
      buyPrice: 0,
    }]);
  }

  setLine(idx: number, key: keyof PurchaseLine, value: string | number) {
    this.lines.set(this.lines().map((l, i) => {
      if (i !== idx) return l;
      const next: PurchaseLine = { ...l, [key]: value } as PurchaseLine;
      if (key === 'itemId') {
        const item = this.items().find(x => x.id === value);
        if (item) {
          next.name = item.tradeName;
          next.buyPrice = item.buyPrice;
        }
      }
      return next;
    }));
  }

  searchItem(idx: number, value: string) {
    this.searches.update(q => q.map((s, i) => i === idx ? value : s));
  }

  findItems(idx: number): Item[] {
    const q = (this.searches()[idx] ?? '').trim().toLowerCase();
    return this.items().filter(i => [i.tradeName, i.scientificName, i.barcode].some(v => v?.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.barcode === q) - Number(a.barcode === q)).slice(0, 20);
  }

  clearItem(idx: number) {
    this.searchItem(idx, '');
    this.lines.update(lines => lines.map((l, i) => i === idx ? { ...l, itemId: '', name: '', buyPrice: 0 } : l));
  }

  removeLine(idx: number) {
    this.searches.update(q => q.filter((_, i) => i !== idx));
    this.lines.set(this.lines().filter((_, i) => i !== idx));
  }

  save() {
    if (!this.supplierId) { this.toast.show('اختر المورد', 'err'); return; }
    const clean = this.lines().filter(l => l.itemId && l.qty > 0);
    if (!clean.length) { this.toast.show('أضف صنف واحد على الأقل بكمية', 'err'); return; }
    const missing = clean.find(l => !l.batchNo.trim() || !l.expiry);
    if (missing) { this.toast.show(`كمّل رقم التشغيلة وتاريخ الانتهاء لـ «${missing.name}»`, 'err'); return; }
    const u = this.auth.user();
    if (!u) return;
    try {
      this.db.addPurchase({
        supplierId: this.supplierId,
        invoiceNo: this.supplierInvoice,
        lines: clean,
        userName: u.name,
      });
      this.creating.set(false);
      this.toast.show('تم تسجيل التوريد وإضافة الكميات للمخزون', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }
}
