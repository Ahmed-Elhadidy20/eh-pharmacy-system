import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Supplier } from '../core/models';
import { fmtDate, moneyShort, uid } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';

const BLANK: Supplier = { id: '', name: '', phone: '', address: '', notes: '' };

@Component({
  selector: 'app-suppliers',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>الموردين</h1>
          <p class="muted small">{{ rows().length }} مورد — إجمالي المشتريات {{ moneyShort(totalSpend()) }}</p>
        </div>
        @if (auth.can('suppliers.edit')) {
          <button class="btn" (click)="openNew()"><app-icon name="plus" [size]="16" /> مورد جديد</button>
        }
      </div>

      <div class="grid cards">
        @for (s of rows(); track s.id) {
          <div class="card card-pad">
            <div class="row between">
              <div class="row">
                <span class="avatar" style="border-radius:12px">{{ s.name.charAt(0) }}</span>
                <div>
                  <div style="font-weight:700">{{ s.name }}</div>
                  <div class="tiny muted num">{{ s.phone || 'بدون رقم' }}</div>
                </div>
              </div>
              @if (auth.can('suppliers.edit')) {
                <button class="icon-btn" (click)="openEdit(s)"><app-icon name="edit" [size]="15" /></button>
              }
            </div>
            @if (s.address) { <div class="tiny muted" style="margin-top:10px">{{ s.address }}</div> }
            @if (s.notes) { <div class="tiny" style="margin-top:6px;color:#92400e">📝 {{ s.notes }}</div> }
            <div class="divider"></div>
            <div class="row between">
              <div><div class="tiny muted">عمليات التوريد</div><b>{{ count(s.id) }}</b></div>
              <div style="text-align:left"><div class="tiny muted">القيمة</div><b class="num">{{ moneyShort(value(s.id)) }}</b></div>
            </div>
            <div class="row between" style="margin-top:8px">
              <div>
                <div class="tiny muted">الرصيد المستحق</div>
                <b class="num" [style.color]="bal(s.id) > 0 ? '#b91c1c' : '#15803d'">{{ moneyShort(bal(s.id)) }}</b>
              </div>
              <div style="text-align:left">
                <div class="tiny muted">أقرب استحقاق</div>
                <b class="tiny">{{ due(s.id) || '—' }}</b>
              </div>
            </div>
            <div class="row" style="margin-top:10px;gap:6px">
              @if (auth.can('suppliers.edit')) {
                <button class="btn ghost sm" (click)="openPay(s)" [disabled]="bal(s.id) <= 0">
                  <app-icon name="plus" [size]="14" /> دفعة
                </button>
              }
              <button class="btn ghost sm" (click)="openStatement(s)">كشف حساب</button>
              @if (auth.can('suppliers.edit')) {
                <button class="btn ghost sm" (click)="openReturn(s)">مرتجع</button>
              }
            </div>
          </div>
        } @empty {
          <div class="card card-pad empty"><span class="big">🏬</span> مفيش موردين</div>
        }
      </div>
    </div>

    @if (editing()) {
      <div class="overlay" (click)="editing.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>{{ form.id ? 'تعديل مورد' : 'مورد جديد' }}</h3>
            <button class="icon-btn" (click)="editing.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="field"><label>اسم المورد *</label><input [(ngModel)]="form.name" placeholder="شركة / مخزن"></div>
              <div class="field"><label>رقم التليفون</label><input [(ngModel)]="form.phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>
              <div class="field"><label>العنوان</label><input [(ngModel)]="form.address"></div>
              <div class="field"><label>مدة الاستحقاق (يوم)</label><input type="number" min="0" [(ngModel)]="form.terms" placeholder="30"></div>
              <div class="field"><label>ملاحظات</label><input [(ngModel)]="form.notes" placeholder="شروط الدفع، أيام التوريد…"></div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="save()">حفظ</button>
            <button class="btn ghost" (click)="editing.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (paying()) {
      <div class="overlay" (click)="paying.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>دفعة لمورد {{ paying()!.name }}</h3>
            <button class="icon-btn" (click)="paying.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="row between small">
                <span class="muted">الرصيد المستحق</span>
                <b class="num">{{ moneyShort(bal(paying()!.id)) }}</b>
              </div>
              <div class="field"><label>المبلغ *</label><input class="num" type="number" min="0" [(ngModel)]="payAmount"></div>
              <div class="field">
                <label>طريقة الدفع</label>
                <app-picker [options]="methodOptions" [value]="payMethod" (valueChange)="payMethod = asMethod($event)" placeholder="طريقة الدفع…" />
              </div>
              <div class="field"><label>ملاحظة</label><input [(ngModel)]="payNote" placeholder="رقم التحويل / إيصال"></div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="submitPay()" [disabled]="saving()">تسجيل الدفعة</button>
            <button class="btn ghost" (click)="paying.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (returning()) {
      <div class="overlay" (click)="returning.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>مرتجع للمورد {{ returning()!.name }}</h3>
            <button class="icon-btn" (click)="returning.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="field">
                <label>الصنف *</label>
                <app-picker [options]="itemOptions()" [value]="retItem" (valueChange)="retItem = $event" placeholder="اكتب اسم الصنف…" />
              </div>
              <div class="field"><label>الكمية *</label><input class="num" type="number" min="1" [(ngModel)]="retQty"></div>
              <div class="field"><label>السبب *</label><input [(ngModel)]="retReason" placeholder="منتهي / تالف / زيادة توريد"></div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="submitReturn()" [disabled]="saving() || !retItem || !(retQty > 0)">تسجيل المرتجع</button>
            <button class="btn ghost" (click)="returning.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (statementOf()) {
      <div class="overlay" (click)="statementOf.set(null)">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>كشف حساب {{ statementOf()!.name }}</h3>
            <button class="icon-btn" (click)="statementOf.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="table-wrap">
              <table>
                <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين (عليها)</th><th>دائن (دفعات)</th></tr></thead>
                <tbody>
                  @for (r of statement(); track r.at + r.ref) {
                    <tr>
                      <td class="tiny num">{{ r.at.slice(0, 10) }}</td>
                      <td class="tiny">{{ r.kind === 'purchase' ? 'فاتورة توريد ' + r.ref : (r.kind === 'return' ? 'مرتجع — ' + r.ref : 'دفعة — ' + payLabel(r.ref)) }}</td>
                      <td class="num">{{ r.amount > 0 ? moneyShort(r.amount) : '—' }}</td>
                      <td class="num">{{ r.amount < 0 ? moneyShort(-r.amount) : '—' }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="4" class="muted tiny">مفيش حركات</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="row between" style="margin-top:10px">
              <b>الرصيد الحالي</b>
              <b class="num">{{ moneyShort(bal(statementOf()!.id)) }}</b>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .cards{grid-template-columns:repeat(auto-fill,minmax(270px,1fr))}
  `],
})
export class SuppliersPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  moneyShort = moneyShort;

  editing = signal<Supplier | null>(null);
  form: Supplier = { ...BLANK };

  rows = computed(() => [...this.db.suppliers()].sort((a, b) => a.name.localeCompare(b.name, 'ar')));
  totalSpend = computed(() => this.db.purchases().reduce((a, p) => a + p.total, 0));

  count(id: string) { return this.db.purchases().filter(p => p.supplierId === id).length; }
  value(id: string) { return this.db.purchases().filter(p => p.supplierId === id).reduce((a, p) => a + p.total, 0); }

  paying = signal<Supplier | null>(null);
  statementOf = signal<Supplier | null>(null);
  saving = signal(false);
  payAmount = 0;
  asMethod(v: string) { return v as 'cash' | 'card' | 'wallet'; }

  methodOptions = [
    { value: 'cash', label: 'نقدي' },
    { value: 'card', label: 'بطاقة' },
    { value: 'wallet', label: 'محفظة' },
  ];
  itemOptions = () => this.items().map(i => ({ value: i.id, label: i.tradeName, hint: `متاح ${this.stockOf(i.id)}` }));

  payMethod: 'cash' | 'card' | 'wallet' = 'cash';
  payNote = '';

  bal(id: string) { return this.db.supplierBalance(id); }
  due(id: string) { const d = this.db.supplierDueDate(id); return d ? fmtDate(d) : ''; }
  statement = computed(() => { const s2 = this.statementOf(); return s2 ? this.db.supplierStatement(s2.id) : []; });
  payLabel(m: string) { return m === 'cash' ? 'نقدي' : m === 'card' ? 'بطاقة' : 'محفظة'; }

  returning = signal<Supplier | null>(null);
  retItem = '';
  retQty = 1;
  retReason = '';
  items = computed(() => this.db.items().filter(i => i.active).slice().sort((a, b) => a.tradeName.localeCompare(b.tradeName)));
  stockOf(id: string) { return this.db.stockOf(id); }

  openReturn(s: Supplier) { this.returning.set(s); this.retItem = ''; this.retQty = 1; this.retReason = ''; }

  submitReturn() {
    const s = this.returning();
    if (!s || !this.retItem) return;
    this.saving.set(true);
    try {
      this.db.returnToSupplier({
        supplierId: s.id, lines: [{ itemId: this.retItem, qty: Number(this.retQty) || 0 }],
        reason: this.retReason, userName: this.auth.user()?.name ?? '—', userId: this.auth.user()?.id,
      });
      this.toast.show('اتسجل المرتجع واتخصم من المخزون', 'ok');
      this.returning.set(null);
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.saving.set(false);
    }
  }

  openPay(s: Supplier) { this.paying.set(s); this.payAmount = this.db.supplierBalance(s.id); this.payMethod = 'cash'; this.payNote = ''; }
  openStatement(s: Supplier) { this.statementOf.set(s); }

  submitPay() {
    const s = this.paying();
    if (!s) return;
    this.saving.set(true);
    try {
      this.db.paySupplier({
        supplierId: s.id, amount: Number(this.payAmount) || 0, method: this.payMethod,
        note: this.payNote, userName: this.auth.user()?.name ?? '—', userId: this.auth.user()?.id,
      });
      this.toast.show('اتسجلت الدفعة', 'ok');
      this.paying.set(null);
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.saving.set(false);
    }
  }

  openNew() { this.form = { ...BLANK }; this.editing.set(this.form); }
  openEdit(s: Supplier) { this.form = { ...s }; this.editing.set(this.form); }

  save() {
    if (!this.form.name.trim()) { this.toast.show('اكتب اسم المورد', 'err'); return; }
    this.db.saveSupplier({ ...this.form, id: this.form.id || uid('sup-') });
    this.editing.set(null);
    this.toast.show('تم حفظ المورد', 'ok');
  }
}
