import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Supplier } from '../core/models';
import { moneyShort, uid } from '../core/util';
import { Icon } from '../shared/icon';
import { Toast } from '../core/toast';

const BLANK: Supplier = { id: '', name: '', phone: '', address: '', notes: '' };

@Component({
  selector: 'app-suppliers',
  imports: [FormsModule, Icon],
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

  openNew() { this.form = { ...BLANK }; this.editing.set(this.form); }
  openEdit(s: Supplier) { this.form = { ...s }; this.editing.set(this.form); }

  save() {
    if (!this.form.name.trim()) { this.toast.show('اكتب اسم المورد', 'err'); return; }
    this.db.saveSupplier({ ...this.form, id: this.form.id || uid('sup-') });
    this.editing.set(null);
    this.toast.show('تم حفظ المورد', 'ok');
  }
}
