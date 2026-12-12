import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Db } from '../core/store';
import { daysUntil, fmtDate, moneyShort } from '../core/util';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-alerts',
  imports: [FormsModule, Icon],
  template: `
    <div class="stack">
      <div>
        <h1>التنبيهات</h1>
        <p class="muted small">متابعة الصلاحية والنواقص قبل ما تتحول لخسارة</p>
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
          <select style="width:auto" [ngModel]="days()" (ngModelChange)="days.set(+$event)">
            <option [ngValue]="30">خلال 30 يوم</option>
            <option [ngValue]="60">خلال 60 يوم</option>
            <option [ngValue]="90">خلال 90 يوم</option>
            <option [ngValue]="180">خلال 180 يوم</option>
          </select>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الصنف</th><th>التشغيلة</th><th>الانتهاء</th><th>المتبقي</th><th>الكمية</th><th>القيمة</th><th>الحالة</th></tr></thead>
            <tbody>
              @for (b of expiryList(); track b.id) {
                <tr>
                  <td style="font-weight:600">{{ name(b.itemId) }}</td>
                  <td class="num tiny">{{ b.batchNo }}</td>
                  <td class="tiny">{{ date(b.expiry) }}</td>
                  <td class="tiny num">{{ daysUntil(b.expiry) }} يوم</td>
                  <td class="num">{{ b.qty }}</td>
                  <td class="num">{{ moneyShort(b.qty * b.buyPrice) }}</td>
                  <td>
                    @if (daysUntil(b.expiry) < 0) { <span class="badge danger">منتهية</span> }
                    @else if (daysUntil(b.expiry) <= 30) { <span class="badge warn">قريبة جداً</span> }
                    @else { <span class="badge">تحت المتابعة</span> }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7"><div class="empty"><span class="big">✅</span> مفيش دفعات قربت تنتهي في الفترة دي</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>النواقص (تحت الحد الأدنى)</h3>
          @if (low().length) { <span class="badge warn">{{ low().length }} صنف</span> }
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الصنف</th><th>المادة الفعالة</th><th>المخزون</th><th>الحد الأدنى</th><th>المطلوب طلبه</th></tr></thead>
            <tbody>
              @for (i of low(); track i.id) {
                <tr>
                  <td style="font-weight:600">{{ i.tradeName }}</td>
                  <td class="tiny muted">{{ i.scientificName }}</td>
                  <td><span class="badge" [class.danger]="stock(i.id) === 0" [class.warn]="stock(i.id) > 0">{{ stock(i.id) }}</span></td>
                  <td class="num">{{ i.minStock }}</td>
                  <td class="num" style="font-weight:700">{{ i.minStock * 2 - stock(i.id) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5"><div class="empty"><span class="big">✅</span> كل الأصناف فوق الحد الأدنى</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .stats{grid-template-columns:repeat(3,minmax(0,1fr))}
    @media(max-width:800px){.stats{grid-template-columns:1fr}}
  `],
})
export class AlertsPage {
  private db = inject(Db);
  moneyShort = moneyShort;
  date = fmtDate;
  daysUntil = daysUntil;
  days = signal(90);

  expired = computed(() => this.db.expiredBatches());
  expiredValue = computed(() => this.expired().reduce((a, b) => a + b.qty * b.buyPrice, 0));

  soon = computed(() => this.db.batches()
    .filter(b => b.qty > 0 && daysUntil(b.expiry) >= 0 && daysUntil(b.expiry) <= this.days())
    .sort((a, b) => a.expiry.localeCompare(b.expiry)));
  soonValue = computed(() => this.soon().reduce((a, b) => a + b.qty * b.buyPrice, 0));

  expiryList = computed(() => [...this.expired(), ...this.soon()].sort((a, b) => a.expiry.localeCompare(b.expiry)));

  low = computed(() => this.db.lowStockItems().sort((a, b) => this.db.stockOf(a.id) - this.db.stockOf(b.id)));

  name(id: string) { return this.db.item(id)?.tradeName ?? id; }
  stock(id: string) { return this.db.stockOf(id); }
}
