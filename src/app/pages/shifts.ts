import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Shift } from '../core/models';
import { fmtDateTime, money, moneyShort, paymentLabel, round2 } from '../core/util';
import { Icon } from '../shared/icon';
import { Toast } from '../core/toast';

@Component({
  selector: 'app-shifts',
  imports: [FormsModule, Icon],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>الورديات وتقفيل الدرج</h1>
          <p class="muted small">كل وردية بتتفتح برصيد فكة، وبتتقفل بعدّ النقدية ومقارنتها بالمتوقع من المبيعات والتحصيل والمرتجعات.</p>
        </div>
        @if (openCount() > 1) {
          <span class="badge warn">{{ openCount() }} ورديات مفتوحة دلوقتي</span>
        }
      </div>

      @if (mine(); as s) {
        <div class="card">
          <div class="card-head">
            <div>
              <h3>ورديتك مفتوحة</h3>
              <div class="tiny muted">اتفتحت {{ when(s.openedAt) }} — رصيد البداية {{ money(s.openingFloat) }}</div>
            </div>
            <span class="badge ok">مفتوحة</span>
          </div>
          <div class="card-body">
            @if (mineSummary(); as sum) {
              <div class="stats">
                <div class="stat"><span>فواتير</span><b class="num">{{ sum.count }}</b></div>
                <div class="stat"><span>إجمالي المبيعات</span><b class="num">{{ moneyShort(sum.total) }}</b></div>
                <div class="stat"><span>نقدي</span><b class="num">{{ moneyShort(sum.cash) }}</b></div>
                <div class="stat"><span>بطاقة</span><b class="num">{{ moneyShort(sum.card) }}</b></div>
                <div class="stat"><span>محفظة</span><b class="num">{{ moneyShort(sum.wallet) }}</b></div>
                <div class="stat"><span>آجل</span><b class="num">{{ moneyShort(sum.credit) }}</b></div>
                <div class="stat"><span>مرتجعات (نقدي)</span><b class="num danger">{{ moneyShort(sum.cashReturns) }}</b></div>
                <div class="stat"><span>تحصيل نقدي من العملاء</span><b class="num">{{ moneyShort(sum.cashPayments) }}</b></div>
                <div class="stat highlight"><span>المتوقع في الدرج</span><b class="num">{{ money(sum.expectedCash) }}</b></div>
              </div>
            }
          </div>
          <div class="card-foot row" style="gap:8px">
            <button class="btn" (click)="openClose(s)"><app-icon name="check" [size]="16" /> تقفيل الوردية وعدّ الدرج</button>
            <button class="btn ghost" (click)="openX(s)"><app-icon name="receipt" [size]="16" /> تقرير X (منتصف الوردية)</button>
            <span class="tiny muted">المتوقع = فكة البداية + النقدي − المرتجعات النقدية + التحصيل النقدي</span>
          </div>
        </div>
      } @else {
        <div class="card">
          <div class="card-head">
            <div>
              <h3>افتح وردية جديدة</h3>
              <div class="tiny muted">اكتب الفكة اللي في الدرج قبل أول عملية بيع.</div>
            </div>
          </div>
          <div class="card-body row wrap" style="gap:10px;align-items:flex-end">
            <div class="field" style="max-width:200px">
              <label>رصيد بداية الدرج (جنيه)</label>
              <input class="num" type="number" min="0" [ngModel]="openingFloat()" (ngModelChange)="openingFloat.set(+$event || 0)">
            </div>
            <div class="field" style="max-width:240px">
              <label>اكتب اسمك</label>
              <input [ngModel]="typedName()" (ngModelChange)="typedName.set($event)" placeholder="اسم اللي بيفتح الوردية" autocomplete="off">
            </div>
            <button class="btn" (click)="openShift()"><app-icon name="plus" [size]="16" /> فتح الوردية</button>
          </div>
        </div>
      }

      @if (others().length) {
        <div class="card">
          <div class="card-head"><h3>ورديات مفتوحة لحسابات تانية</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>الكاشير</th><th>اتفتحت</th><th>رصيد البداية</th><th>فواتير</th><th>نقدي</th><th>المتوقع في الدرج</th><th></th></tr></thead>
              <tbody>
                @for (s of others(); track s.id) {
                  <tr>
                    <td>{{ s.userName }}</td>
                    <td class="tiny muted">{{ when(s.openedAt) }}</td>
                    <td class="num">{{ moneyShort(s.openingFloat) }}</td>
                    <td class="num">{{ db.shiftSummary(s).count }}</td>
                    <td class="num">{{ moneyShort(db.shiftSummary(s).cash) }}</td>
                    <td class="num" style="font-weight:700">{{ moneyShort(db.shiftSummary(s).expectedCash) }}</td>
                    <td><button class="btn ghost sm" (click)="openClose(s)">تقفيل</button></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }

      <div class="card">
        <div class="card-head">
          <h3>سجل الورديات المقفولة</h3>
          <span class="tiny muted">{{ history().length }} وردية</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>الكاشير</th><th>اتفتحت</th><th>اتقفلت</th><th>فواتير</th><th>مبيعات</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th><th>قفلها</th><th></th></tr>
            </thead>
            <tbody>
              @for (s of history(); track s.id) {
                <tr>
                  <td>{{ s.userName }}</td>
                  <td class="tiny muted">{{ when(s.openedAt) }}</td>
                  <td class="tiny muted">{{ when(s.closedAt) }}</td>
                  <td class="num">{{ db.shiftSales(s.id).length }}</td>
                  <td class="num">{{ moneyShort(totalOf(s)) }}</td>
                  <td class="num">{{ moneyShort(s.expectedCash ?? 0) }}</td>
                  <td class="num">{{ moneyShort(s.countedCash ?? 0) }}</td>
                  <td class="num" [class.danger]="(s.difference ?? 0) < 0" [class.warn]="(s.difference ?? 0) > 0">
                    {{ (s.difference ?? 0) > 0 ? '+' : '' }}{{ moneyShort(s.difference ?? 0) }}
                  </td>
                  <td class="tiny">{{ s.closedByName || '—' }}</td>
                  <td><button class="icon-btn" (click)="lastClosed.set(s)" title="عرض التقفيل"><app-icon name="receipt" [size]="15" /></button></td>
                </tr>
              } @empty {
                <tr><td colspan="10"><div class="empty"><span class="big">🧾</span> مفيش ورديات مقفولة لسه</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    @if (xReport(); as x) {
      <div class="overlay no-print" (click)="xReport.set(null)">
        <div class="modal narrow receipt-print" (click)="$event.stopPropagation()">
          <div class="modal-head no-print">
            <div>
              <h3>تقرير X — وردية {{ x.shift.userName }}</h3>
              <div class="tiny muted">لقطة من {{ when(x.at) }} — الوردية لسه مفتوحة</div>
            </div>
            <button class="icon-btn" (click)="xReport.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="z-head">
              <b>{{ db.settings().storeName }}</b>
              <div class="tiny">{{ db.settings().address }}</div>
              <div class="tiny">تقرير X (منتصف الوردية) — {{ when(x.at) }}</div>
              <div class="tiny">الكاشير: {{ x.shift.userName }} — فتح {{ when(x.shift.openedAt) }}</div>
            </div>
            <div class="sum-rows">
              <div class="row between"><span class="small">فكة البداية</span><span class="num">{{ money(x.shift.openingFloat) }}</span></div>
              <div class="row between"><span class="small">عدد الفواتير</span><span class="num">{{ x.sum.count }}</span></div>
              <div class="row between"><span class="small">إجمالي المبيعات</span><span class="num">{{ money(x.sum.total) }}</span></div>
              <div class="row between"><span class="small">مبيعات نقدية</span><span class="num">{{ money(x.sum.cash) }}</span></div>
              <div class="row between"><span class="small">مبيعات بطاقة</span><span class="num">{{ money(x.sum.card) }}</span></div>
              <div class="row between"><span class="small">مبيعات محفظة</span><span class="num">{{ money(x.sum.wallet) }}</span></div>
              <div class="row between"><span class="small">مبيعات آجلة</span><span class="num">{{ money(x.sum.credit) }}</span></div>
              <div class="row between"><span class="small">مرتجعات نقدية</span><span class="num">-{{ money(x.sum.cashReturns) }}</span></div>
              <div class="row between"><span class="small">تحصيل نقدي من العملاء</span><span class="num">{{ money(x.sum.cashPayments) }}</span></div>
              <div class="row between expected"><span>المتوقع في الدرج</span><span class="num">{{ money(x.sum.expectedCash) }}</span></div>
            </div>
            <p class="tiny muted" style="margin-top:10px">تقرير X لقطة بتوقيت الطبع — مش بيسجّل حركة ومش بيقفل الوردية.</p>
          </div>
          <div class="modal-foot no-print">
            <button class="btn" (click)="printX()">طباعة</button>
            <button class="btn ghost" (click)="xReport.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }

    @if (closing(); as s) {
      <div class="overlay" (click)="closing.set(null)">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>تقفيل وردية {{ s.userName }}</h3>
              <div class="tiny muted">{{ when(s.openedAt) }}</div>
            </div>
            <button class="icon-btn" (click)="closing.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            @if (closingSummary(); as sum) {
              <div class="sum-rows">
                <div class="row between"><span class="muted small">فكة البداية</span><span class="num">{{ money(s.openingFloat) }}</span></div>
                <div class="row between"><span class="muted small">مبيعات نقدية</span><span class="num">{{ money(sum.cash) }}</span></div>
                <div class="row between"><span class="muted small">مرتجعات نقدية</span><span class="num">-{{ money(sum.cashReturns) }}</span></div>
                <div class="row between"><span class="muted small">تحصيل نقدي من العملاء</span><span class="num">{{ money(sum.cashPayments) }}</span></div>
                <div class="row between expected"><span>المتوقع في الدرج</span><span class="num">{{ money(sum.expectedCash) }}</span></div>
              </div>
            }
            <div class="field" style="margin-top:14px">
              <label>المبلغ المعدود فعليًا في الدرج</label>
              <input class="num big-input" type="number" min="0" [ngModel]="counted()" (ngModelChange)="counted.set(+$event || 0)">
            </div>
            <div class="diff-box" [class.ok]="diff() === 0" [class.bad]="diff() !== 0">
              {{ diff() === 0 ? 'الدرج مظبوط — مفيش فرق' : (diff() > 0 ? 'زيادة في الدرج: ' : 'عجز في الدرج: ') + moneyShort(Math.abs(diff())) }}
            </div>
            <div class="field" style="margin-top:10px">
              <label>ملاحظة (اختياري)</label>
              <input [ngModel]="note()" (ngModelChange)="note.set($event)" placeholder="مثال: فرق فكة / مصروف نقدي">
            </div>
            <p class="tiny muted" style="margin-top:10px">التقفيل بيسجّل الحركة باسمك ووقتها في سجل الحركات، ومينفعش يتعدل بعد كده.</p>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="confirmClose()">تأكيد التقفيل</button>
            <button class="btn ghost" (click)="closing.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (lastClosed(); as s) {
      <div class="overlay" (click)="lastClosed.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>تقفيل وردية {{ s.userName }}</h3>
            <button class="icon-btn" (click)="lastClosed.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body z-print">
            <div class="z-head">
              <b>{{ db.settings().storeName }}</b>
              <div class="tiny">{{ db.settings().address }}</div>
              <div class="tiny">تقرير تقفيل وردية — {{ when(s.closedAt) }}</div>
            </div>
            @if (closedSummary(); as sum) {
              <div class="sum-rows">
                <div class="row between"><span class="small">الكاشير</span><span class="small">{{ s.userName }}</span></div>
                <div class="row between"><span class="small">عدد الفواتير</span><span class="num">{{ sum.count }}</span></div>
                <div class="row between"><span class="small">إجمالي المبيعات</span><span class="num">{{ money(sum.total) }}</span></div>
                <div class="row between"><span class="small">نقدي</span><span class="num">{{ money(sum.cash) }}</span></div>
                <div class="row between"><span class="small">بطاقة</span><span class="num">{{ money(sum.card) }}</span></div>
                <div class="row between"><span class="small">محفظة</span><span class="num">{{ money(sum.wallet) }}</span></div>
                <div class="row between"><span class="small">آجل</span><span class="num">{{ money(sum.credit) }}</span></div>
                <div class="row between"><span class="small">مرتجعات</span><span class="num">{{ money(sum.returnsTotal) }}</span></div>
                @if (sum.offShiftReturnsCount) {
                  <div class="row between"><span class="small">مرتجعات كاش غير مربوطة بوردية (مش في تقفيل الوردية)</span><span class="num">{{ money(sum.offShiftReturns) }} — {{ sum.offShiftReturnsCount }} عملية</span></div>
                }
                <div class="row between"><span class="small">تحصيل من العملاء</span><span class="num">{{ money(sum.cashPayments + sum.otherPayments) }}</span></div>
                <div class="divider"></div>
                <div class="row between"><span class="small">فكة البداية</span><span class="num">{{ money(s.openingFloat) }}</span></div>
                <div class="row between"><span class="small">المتوقع</span><span class="num">{{ money(s.expectedCash ?? 0) }}</span></div>
                <div class="row between"><span class="small">المعدود</span><span class="num">{{ money(s.countedCash ?? 0) }}</span></div>
                <div class="row between" style="font-weight:800"><span>الفرق</span><span class="num">{{ money(s.difference ?? 0) }}</span></div>
              </div>
            }
            @if (s.note) { <p class="tiny muted" style="margin-top:8px">ملاحظة: {{ s.note }}</p> }
            <p class="tiny muted" style="margin-top:8px">قفلها: {{ s.closedByName }}</p>
          </div>
          <div class="modal-foot no-print">
            <button class="btn" (click)="printZ()"><app-icon name="print" [size]="16" /> طباعة</button>
            <button class="btn ghost" (click)="lastClosed.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
    .stat{background:#f8fafa;border:1px solid #e8eef1;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}
    .stat span{font-size:11.5px;color:#64748b;font-weight:700}
    .stat b{font-size:16px}
    .stat.highlight{background:#e6f5f3;border-color:#bfe6e2}
    .stat.highlight b{color:#0f766e}
    .danger{color:#b91c1c}
    .warn{color:#b45309}
    .card-foot{padding:12px 14px;border-top:1px solid #eef2f4}
    .sum-rows{display:flex;flex-direction:column;gap:6px;background:#f8fafa;border-radius:12px;padding:12px}
    .sum-rows .expected{font-weight:800;border-top:1px dashed #d7e3e6;padding-top:8px;margin-top:4px;color:#0f766e}
    .big-input{font-size:18px;font-weight:800;text-align:center;padding:12px}
    .diff-box{margin-top:10px;border-radius:11px;padding:10px 12px;font-weight:800;font-size:13.5px;text-align:center}
    .diff-box.ok{background:#dcfce7;color:#166534;border:1px solid #bbf7d0}
    .diff-box.bad{background:#fef3c7;color:#92400e;border:1px solid #fde68a}
    .z-head{text-align:center;margin-bottom:10px;line-height:1.5}
    @media print{
      :host ::ng-deep .sidebar,:host ::ng-deep .topbar,:host ::ng-deep .bottom-nav,.no-print{display:none!important}
      .overlay{position:static;background:#fff}
      .modal{box-shadow:none;border:none;max-height:none}
    }
  `],
})
export class ShiftsPage {
  db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  money = money;
  moneyShort = moneyShort;
  when = fmtDateTime;
  payLabel = paymentLabel;
  Math = Math;

  openingFloat = signal(200);
  typedName = signal('');
  closing = signal<Shift | null>(null);
  counted = signal(0);
  note = signal('');
  lastClosed = signal<Shift | null>(null);
  xReport = signal<{ shift: Shift; sum: any; at: string } | null>(null);

  mine = computed(() => this.db.myOpenShift(this.auth.user()?.id ?? ''));
  mineSummary = computed(() => { const s = this.mine(); return s ? this.db.shiftSummary(s) : null; });
  others = computed(() => {
    const uid = this.auth.user()?.id ?? '';
    return this.db.openShifts().filter(s => s.userId !== uid);
  });
  openCount = computed(() => this.db.openShifts().length);
  history = computed(() => [...this.db.shifts()]
    .filter(s => s.status === 'closed')
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')));

  closingSummary = computed(() => { const s = this.closing(); return s ? this.db.shiftSummary(s) : null; });
  diff = computed(() => {
    const sum = this.closingSummary();
    return sum ? round2(this.counted() - sum.expectedCash) : 0;
  });
  closedSummary = computed(() => { const s = this.lastClosed(); return s ? this.db.shiftSummary(s) : null; });

  totalOf(s: Shift): number {
    return this.db.shiftSales(s.id).reduce((a, x) => a + x.total, 0);
  }

  openShift() {
    const u = this.auth.user();
    if (!u) return;
    // اللي بيفتح الوردية لازم يكتب اسمه بإيده، ومطابق لاسم حسابه
    const typed = this.typedName().trim().replace(/\s+/g, ' ');
    const mine = (u.name || '').trim().replace(/\s+/g, ' ');
    if (!typed) {
      this.toast.show('اكتب اسمك الأول', 'err');
      return;
    }
    if (typed !== mine) {
      this.toast.show('الاسم مش مطابق لاسم حسابك — اكتب اسمك زي ما هو مسجل', 'err');
      return;
    }
    try {
      this.db.openShift(u.id, u.name, +this.openingFloat() || 0);
      this.typedName.set('');
      this.toast.show('اتفتحت الوردية — ابدأ البيع', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  openX(s: Shift) {
    this.xReport.set({ shift: s, sum: this.db.shiftSummary(s), at: new Date().toISOString() });
  }

  printX() {
    window.print();
  }

  openClose(s: Shift) {
    const sum = this.db.shiftSummary(s);
    this.counted.set(sum.expectedCash);
    this.note.set('');
    this.closing.set(s);
  }

  confirmClose() {
    const s = this.closing();
    const u = this.auth.user();
    if (!s || !u) return;
    try {
      const closed = this.db.closeShift(s.id, +this.counted() || 0, this.note(), u.name, u.id);
      this.closing.set(null);
      this.lastClosed.set(closed);
      this.toast.show('اتقفلت الوردية واتسجل الفرق في سجل الحركات', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  printZ() { window.print(); }
}
