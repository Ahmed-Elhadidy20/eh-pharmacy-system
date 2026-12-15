import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Customer, PaymentMethod } from '../core/models';
import { fmtDate, fmtDateTime, money, moneyShort, paymentLabel, uid } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { A4Dialog, statementA4Html } from '../shared/a4';
import { Toast } from '../core/toast';

const BLANK: Customer = { id: '', name: '', phone: '', address: '', notes: '', active: true, createdAt: '' };

@Component({
  selector: 'app-customers',
  imports: [FormsModule, Icon, A4Dialog, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>العملاء والآجل</h1>
          <p class="muted small">{{ rows().length }} عميل — إجمالي المستحق على العملاء {{ moneyShort(totalDue()) }}</p>
        </div>
        <button class="btn" (click)="openNew()"><app-icon name="plus" [size]="16" /> عميل جديد</button>
      </div>

      <div class="grid stats">
        <div class="card kpi">
          <div class="row between"><span class="label">إجمالي الآجل</span><span class="ico" style="background:#fef3c7;color:#b45309"><app-icon name="users" [size]="18" /></span></div>
          <div class="value num" style="color:#b45309">{{ moneyShort(totalDue()) }}</div>
          <div class="foot">مستحق على {{ debtors() }} عميل</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">عملاء عليهم رصيد</span><span class="ico"><app-icon name="users" [size]="18" /></span></div>
          <div class="value num">{{ debtors() }}</div>
          <div class="foot">من إجمالي {{ rows().length }} عميل</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">تحصيل آخر 30 يوم</span><span class="ico" style="background:#dcfce7;color:#15803d"><app-icon name="check" [size]="18" /></span></div>
          <div class="value num" style="color:#15803d">{{ moneyShort(collected()) }}</div>
          <div class="foot">{{ payments30().length }} دفعة</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="search-wrap">
            <app-icon name="search" [size]="17" />
            <input [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="ابحث بالاسم أو رقم التليفون">
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>العميل</th><th>التليفون</th><th>آخر تعامل</th><th>الرصيد المستحق</th><th></th></tr></thead>
            <tbody>
              @for (c of rows(); track c.id) {
                <tr>
                  <td>
                    <div style="font-weight:700">{{ c.name }}</div>
                    @if (c.notes) { <div class="tiny muted">{{ c.notes }}</div> }
                  </td>
                  <td class="num tiny">{{ c.phone || '—' }}</td>
                  <td class="tiny muted">{{ lastDeal(c.id) }}</td>
                  <td>
                    <span class="badge" [class.warn]="balance(c.id) > 0" [class.ok]="balance(c.id) === 0">
                      {{ balance(c.id) > 0 ? money(balance(c.id)) : 'مسدد' }}
                    </span>
                  </td>
                  <td class="nowrap">
                    <button class="btn ghost xs" (click)="openStatement(c)">كشف حساب</button>
                    @if (balance(c.id) > 0) {
                      <button class="btn soft xs" (click)="openPayment(c)">دفعة</button>
                    }
                    <button class="icon-btn" (click)="openEdit(c)"><app-icon name="edit" [size]="14" /></button>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="5"><div class="empty"><span class="big">👥</span> مفيش عملاء مطابقين</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    @if (editing(); as c) {
      <div class="overlay" (click)="editing.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>{{ c.id ? 'تعديل عميل' : 'عميل جديد' }}</h3>
            <button class="icon-btn" (click)="editing.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="field"><label>اسم العميل *</label><input [(ngModel)]="c.name" placeholder="اسم العميل أو الشركة"></div>
              <div class="field"><label>التليفون</label><input [(ngModel)]="c.phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>
              <div class="field"><label>العنوان</label><input [(ngModel)]="c.address"></div>
              <div class="field"><label>ملاحظات</label><input [(ngModel)]="c.notes" placeholder="حد ائتمان، مواعيد سداد…"></div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="save()">حفظ</button>
            <button class="btn ghost" (click)="editing.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (paying(); as c) {
      <div class="overlay" (click)="paying.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>تسجيل دفعة — {{ c.name }}</h3>
            <button class="icon-btn" (click)="paying.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="row between" style="margin-bottom:12px">
              <span class="muted small">المستحق الحالي</span>
              <b class="num">{{ money(balance(c.id)) }}</b>
            </div>
            <div class="stack">
              <div class="field"><label>المبلغ</label><input class="num" type="number" min="0" [ngModel]="payAmount()" (ngModelChange)="payAmount.set(+$event || 0)"></div>
              <div class="field">
                <label>طريقة الدفع</label>
                <app-picker [options]="methodOptions" [value]="payMethod()" (valueChange)="setMethod($event)" placeholder="طريقة الدفع…" />
              </div>
              <div class="field"><label>ملاحظة</label><input [ngModel]="payNote()" (ngModelChange)="payNote.set($event)" placeholder="اختياري"></div>
            </div>
            @if (payAmount() > balance(c.id)) {
              <div class="tiny" style="color:#b45309;margin-top:8px">المبلغ أكبر من المستحق — هيتسجل كرصيد دائن للعميل.</div>
            }
          </div>
          <div class="modal-foot">
            <button class="btn" [disabled]="!payAmount()" (click)="savePayment()">تسجيل الدفعة</button>
            <button class="btn ghost" (click)="paying.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (statement(); as c) {
      <div class="overlay" (click)="statement.set(null)">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>كشف حساب — {{ c.name }}</h3>
              <div class="tiny muted">{{ c.phone || 'بدون رقم' }} — الرصيد {{ money(balance(c.id)) }}</div>
            </div>
            <button class="icon-btn" (click)="statement.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th>مرجع</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
              <tbody>
                @for (r of statementRows(c.id); track $index) {
                  <tr>
                    <td class="tiny">{{ when(r.date) }}</td>
                    <td class="small">{{ r.type }}</td>
                    <td class="tiny muted">{{ r.ref }}</td>
                    <td class="num">{{ r.debit ? money(r.debit) : '—' }}</td>
                    <td class="num" style="color:#15803d">{{ r.credit ? money(r.credit) : '—' }}</td>
                    <td class="num" style="font-weight:700">{{ money(r.balance) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6"><div class="empty">مفيش حركات على الحساب</div></td></tr>
                }
              </tbody>
            </table>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="printStatement(c)"><app-icon name="print" [size]="16" /> طباعة كشف الحساب A4</button>
            <button class="btn ghost" (click)="statement.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }

    @if (a4(); as h) {
      <app-a4-dialog [html]="h" title="كشف حساب A4" (close)="a4.set(null)" />
    }
  `,
  styles: [`
    .stats{grid-template-columns:repeat(3,minmax(0,1fr))}
    .search-wrap{display:flex;align-items:center;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:11px;padding:0 10px;color:#64748b;min-width:240px;max-width:380px;flex:1}
    .search-wrap input{border:none;background:transparent;padding:9px 0}
    .search-wrap input:focus{box-shadow:none}
    td .icon-btn{width:30px;height:30px;margin-inline-start:4px}
    td .btn{margin-inline-start:4px}
    @media(max-width:800px){.stats{grid-template-columns:1fr}}
  `],
})
export class CustomersPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  money = money;
  methodOptions = [
    { value: 'cash', label: 'نقدي' },
    { value: 'card', label: 'بطاقة' },
    { value: 'wallet', label: 'محفظة' },
  ];
  setMethod(v: string) { this.payMethod.set(v as PaymentMethod); }

  settings = this.db.settings;
  a4 = signal<string | null>(null);
  moneyShort = moneyShort;
  when = fmtDateTime;
  payLabel = paymentLabel;

  query = signal('');
  editing = signal<Customer | null>(null);
  paying = signal<Customer | null>(null);
  statement = signal<Customer | null>(null);
  payAmount = signal(0);
  payMethod = signal<PaymentMethod>('cash');
  payNote = signal('');

  rows = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.db.customers()
      .filter(c => c.active)
      .filter(c => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q))
      .sort((a, b) => this.db.balanceOf(b.id) - this.db.balanceOf(a.id));
  });

  debtors = computed(() => this.db.customers().filter(c => c.active && this.db.balanceOf(c.id) > 0).length);
  totalDue = computed(() => this.db.totalReceivables());

  payments30 = computed(() => {
    const from = new Date(Date.now() - 30 * 86400000).toISOString();
    return this.db.customerPayments().filter(p => p.createdAt >= from);
  });
  collected = computed(() => this.payments30().reduce((a, p) => a + p.amount, 0));

  balance(id: string) { return this.db.balanceOf(id); }
  statementRows(id: string) { return this.db.customerStatement(id); }

  lastDeal(id: string): string {
    const sale = [...this.db.sales()].filter(s => s.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return sale ? fmtDate(sale.createdAt) : '—';
  }

  openNew() { this.editing.set({ ...BLANK, createdAt: new Date().toISOString() }); }
  openEdit(c: Customer) { this.editing.set({ ...c }); }

  save() {
    const c = this.editing();
    if (!c) return;
    if (!c.name.trim()) { this.toast.show('اكتب اسم العميل', 'err'); return; }
    this.db.saveCustomer({ ...c, id: c.id || uid('cus-') });
    this.editing.set(null);
    this.toast.show('تم حفظ العميل', 'ok');
  }

  openPayment(c: Customer) {
    this.payAmount.set(this.db.balanceOf(c.id));
    this.payMethod.set('cash');
    this.payNote.set('');
    this.paying.set(c);
  }

  savePayment() {
    const c = this.paying();
    const u = this.auth.user();
    if (!c || !u) return;
    try {
      this.db.addCustomerPayment(c.id, this.payAmount(), this.payMethod(), this.payNote(), u.name);
      this.paying.set(null);
      this.toast.show('تم تسجيل الدفعة', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  openStatement(c: Customer) { this.statement.set(c); }

  /** كشف حساب رسمي على A4 يتسلّم للعميل */
  printStatement(c: Customer) {
    this.a4.set(statementA4Html(c, this.statementRows(c.id), this.settings()));
  }
}
