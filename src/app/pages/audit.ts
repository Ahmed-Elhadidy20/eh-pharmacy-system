import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Db } from '../core/store';
import { Toast } from '../core/toast';
import { AuditEntry } from '../core/models';
import { downloadCsv, fmtDate, fmtDateTime, moneyShort, ymd, addDays } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';

const ACTION_LABELS: Record<string, string> = {
  'sale': 'بيع',
  'sale.discount.approve': 'اعتماد خصم',
  'invoice.void': 'إلغاء فاتورة',
  'invoice.unvoid': 'تراجع عن إلغاء',
  'return': 'مرتجع',
  'return.test': 'تعليم أثر فحص (مرتجع)',
  'stock.test': 'تعليم أثر فحص (تسوية)',
  'test.effect.note': 'قيد توضيحي (أثر فحص)',
  'shift.open': 'فتح وردية',
  'shift.close': 'تقفيل وردية',
  'customer.pay': 'تحصيل من عميل',
  'stock.adjust': 'تسوية مخزون',
  'stock.writeoff': 'إعدام / تسوية تالف',
  'stock.count': 'جرد',
  'stock.opening': 'رصيد افتتاحي',
  'stocktake': 'جرد',
  'supplier.pay': 'دفعة لمورد',
  'supplier.return': 'مرتجع للمورد',
  'backup.create': 'نسخة احتياطية',
  'backup.restore': 'استعادة نسخة',
  'invoice.renumber': 'إعادة ترقيم فواتير',
  'item.price': 'تغيير سعر',
  'user.change': 'تعديل مستخدم',
};

@Component({
  selector: 'app-audit',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>سجل الحركات</h1>
          <p class="muted small">كل حركة بتغيّر فلوس أو مخزون أو تاريخ مسجّلة هنا بمين عملها وامتى — السجل للقراءة بس ومينفعش يتعدل أو يتمسح.</p>
        </div>
        <button class="btn ghost sm" (click)="exportCsv()"><app-icon name="download" [size]="15" /> تصدير</button>
      </div>

      <div class="card">
        <div class="card-head" style="display:grid;gap:10px">
          <div class="window-bar">
            <span>{{ windowNote() }}</span>
            <button class="btn ghost xs" [disabled]="loadingOlder()" (click)="loadOlder()">
              @if (loadingOlder()) { <span class="spin"></span> } @else { اعرض الأقدم }
            </button>
          </div>
          <div class="row wrap" style="gap:10px;align-items:flex-end">
            <div class="search-wrap" style="flex:1">
              <app-icon name="search" [size]="17" />
              <input [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="ابحث في التفاصيل أو رقم الفاتورة أو المستخدم">
            </div>
            <div class="date-field">
              <label>الحركة</label>
              <app-picker [options]="actionOptions()" [value]="action()" (valueChange)="action.set($event)" placeholder="نوع الحركة…" />
            </div>
            <div class="date-field">
              <label>من</label>
              <input type="date" [ngModel]="from()" (ngModelChange)="from.set($event)">
            </div>
            <div class="date-field">
              <label>إلى</label>
              <input type="date" [ngModel]="to()" (ngModelChange)="to.set($event)">
            </div>
            <button class="btn ghost sm" (click)="reset()">مسح الفلاتر</button>
          </div>
          <div class="sum-bar">
            <span>عدد الحركات: <b>{{ rows().length }}</b></span>
            <span>إجمالي المبالغ المسجلة: <b class="num">{{ moneyShort(total()) }}</b></span>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الوقت</th><th>الحركة</th><th>المستخدم</th><th>المرجع</th><th>التفاصيل</th><th>المبلغ</th></tr></thead>
            <tbody>
              @for (r of paged(); track r.id) {
                <tr>
                  <td class="tiny muted nowrap">{{ when(r.at) }}</td>
                  <td><span class="badge" [class.danger]="r.action === 'invoice.void'">{{ label(r.action) }}</span></td>
                  <td class="tiny">{{ r.userName }}@if (r.actor === 'assistant') { <span class="badge warn" style="margin-inline-start:6px">المساعد</span> }</td>
                  <td class="tiny num">{{ r.entityRef }}</td>
                  <td class="small">{{ r.details }}</td>
                  <td class="num">{{ r.amount === undefined ? '—' : moneyShort(r.amount) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6"><div class="empty"><span class="big">📋</span> مفيش حركات مسجلة بالفترة دي</div></td></tr>
              }
            </tbody>
          </table>
        </div>
        @if (pages() > 1) {
          <div class="pager">
            <button class="btn ghost sm" [disabled]="page() === 0" (click)="page.set(page() - 1)">السابق</button>
            <span class="small muted">صفحة {{ page() + 1 }} من {{ pages() }}</span>
            <button class="btn ghost sm" [disabled]="page() >= pages() - 1" (click)="page.set(page() + 1)">التالي</button>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .window-bar{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;font-size:12px;color:#64748b;background:#fbfbf5;border:1px dashed #e2e8f0;border-radius:10px;padding:6px 10px}
    .search-wrap{display:flex;align-items:center;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:11px;padding:0 10px;color:#64748b;min-width:240px}
    .search-wrap input{border:none;background:transparent;padding:9px 0}
    .search-wrap input:focus{box-shadow:none}
    .date-field{display:flex;flex-direction:column;gap:3px}
    .date-field label{font-size:11px;color:#64748b;font-weight:700}
    .date-field input,.date-field select{width:auto;min-width:120px}
    .sum-bar{display:flex;gap:18px;flex-wrap:wrap;font-size:13px;color:#334155;background:#f1f7f6;border:1px solid #d9ece9;border-radius:11px;padding:8px 12px}
    .sum-bar b{color:#0f766e}
    .pager{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-top:1px solid #eef2f4}
  `],
})
export class AuditPage {
  private db = inject(Db);
  private toast = inject(Toast);

  moneyShort = moneyShort;
  when = fmtDateTime;

  loadingOlder = signal(false);
  windowNote() {
    return `السجل محمّل من ${fmtDate(this.db.loadedFromOf('audit'))} لحد النهاردة — لو محتاج أقدم اضغط «اعرض الأقدم».`;
  }
  async loadOlder() {
    if (this.loadingOlder()) return;
    this.loadingOlder.set(true);
    try {
      const n = await this.db.loadOlder('audit');
      this.toast.show(n ? `اتحمّل ${n} حركة أقدم` : 'مفيش حركات أقدم', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.loadingOlder.set(false);
    }
  }

  query = signal('');
  actionOptions = () => [
    { value: '', label: 'كل الحركات' },
    ...this.actions().map(a => ({ value: a.key, label: a.label })),
  ];

  action = signal('');
  from = signal(ymd(addDays(new Date(), -30)));
  to = signal(ymd(new Date()));
  page = signal(0);
  pageSize = 25;

  actions = computed(() => {
    const keys = [...new Set(this.db.auditLog().map(a => a.action))];
    return keys.map(k => ({ key: k, label: ACTION_LABELS[k] ?? k })).sort((a, b) => a.label.localeCompare(b.label));
  });

  rows = computed<AuditEntry[]>(() => {
    const q = this.query().trim().toLowerCase();
    const from = this.from() ? this.from() + 'T00:00:00' : '';
    const to = this.to() ? this.to() + 'T23:59:59' : '';
    return [...this.db.auditLog()]
      .filter(a => !this.action() || a.action === this.action())
      .filter(a => !from || a.at >= from)
      .filter(a => !to || a.at <= to)
      .filter(a => !q || a.details.toLowerCase().includes(q) || a.entityRef.toLowerCase().includes(q) || a.userName.toLowerCase().includes(q))
      .sort((a, b) => b.at.localeCompare(a.at));
  });

  total = computed(() => this.rows().reduce((a, r) => a + (r.amount ?? 0), 0));
  pages = computed(() => Math.max(1, Math.ceil(this.rows().length / this.pageSize)));
  paged = computed(() => {
    const p = Math.min(this.page(), this.pages() - 1);
    return this.rows().slice(p * this.pageSize, p * this.pageSize + this.pageSize);
  });

  label(action: string): string { return ACTION_LABELS[action] ?? action; }

  reset() {
    this.query.set('');
    this.action.set('');
    this.from.set(ymd(addDays(new Date(), -30)));
    this.to.set(ymd(new Date()));
    this.page.set(0);
  }

  exportCsv() {
    downloadCsv(`audit-${ymd(new Date())}.csv`, [
      ['الوقت', 'الحركة', 'المستخدم', 'المرجع', 'التفاصيل', 'المبلغ'],
      ...this.rows().map(r => [r.at, this.label(r.action), r.userName, r.entityRef, r.details, r.amount ?? '']),
    ]);
  }
}
