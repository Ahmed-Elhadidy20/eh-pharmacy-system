import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Db } from '../core/store';
import { Auth } from '../core/auth';
import { addDays, daysUntil, fmtDate, fmtDateTime, money, moneyShort, paymentLabel, ymd } from '../core/util';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Icon],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>أهلاً {{ user()?.name }}</h1>
          <p class="muted small">نظرة سريعة على حركة الصيدلية النهاردة</p>
        </div>
        @if (auth.can('sell')) {
          <a class="btn" routerLink="/pos"><app-icon name="cart" [size]="17" /> فتح الكاشير</a>
        }
      </div>

      <div class="grid kpis">
        <div class="card kpi">
          <div class="row between">
            <span class="label">مبيعات اليوم</span>
            <span class="ico"><app-icon name="cart" [size]="19" /></span>
          </div>
          <div class="value num">{{ ready() ? moneyShort(todayTotal()) : '—' }}</div>
          <div class="foot">{{ todayCount() }} فاتورة — متوسط {{ moneyShort(todayAvg()) }}</div>
        </div>

        @if (auth.can('profit')) {
          <div class="card kpi">
            <div class="row between">
              <span class="label">أرباح اليوم (تقديرية)</span>
              <span class="ico" style="background:#dcfce7;color:#15803d"><app-icon name="chart" [size]="19" /></span>
            </div>
            <div class="value num" style="color:#15803d">{{ ready() && todayProfit() !== null ? moneyShort(todayProfit()) : '—' }}</div>
            <div class="foot">{{ margin() === null ? 'فيه فواتير تكلفة أصنافها مش معروفة' : 'هامش ' + margin() + '% من المبيعات' }}</div>
          </div>
        }

        <div class="card kpi">
          <div class="row between">
            <span class="label">أصناف تحت الحد الأدنى</span>
            <span class="ico" style="background:#fef3c7;color:#b45309"><app-icon name="alert" [size]="19" /></span>
          </div>
          <div class="value num" style="color:#b45309">{{ lowStock().length }}</div>
          <div class="foot"><a routerLink="/alerts" style="color:#0f766e;font-weight:700">عرض النواقص ←</a></div>
        </div>

        <div class="card kpi">
          <div class="row between">
            <span class="label">تنبيهات تحتاج متابعة</span>
            <span class="ico" style="background:#fee2e2;color:#b91c1c"><app-icon name="bell" [size]="19" /></span>
          </div>
          <div class="value num" style="color:#b91c1c">{{ ready() ? alerts().total : '—' }}</div>
          <div class="foot">
            {{ alerts().low }} تحت الحد · {{ alerts().soon }} قربت تنتهي · {{ alerts().expired }} منتهية
          </div>
        </div>
      </div>

      <div class="grid two-col">
        <div class="card">
          <div class="card-head">
            <h3>مبيعات آخر 7 أيام</h3>
            <span class="badge brand">{{ moneyShort(weekTotal()) }} إجمالي</span>
          </div>
          <div class="card-body">
            <div class="chart">
              @for (d of week(); track d.day) {
                <div class="chart-col">
                  <div class="chart-bar-wrap">
                    <div class="chart-bar" [style.height.%]="d.pct" [title]="d.label + ' — ' + moneyShort(d.total)"></div>
                  </div>
                  <div class="tiny muted">{{ d.label }}</div>
                  <div class="tiny num" style="font-weight:700">{{ d.total ? moneyShort(d.total) : '—' }}</div>
                </div>
              }
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>الأكثر مبيعًا (7 أيام)</h3>
            <a class="small" routerLink="/reports" style="color:#0f766e;font-weight:700">كل التقارير ←</a>
          </div>
          <div class="card-body">
            @if (top().length) {
              <div class="stack" style="gap:12px">
                @for (t of top(); track t.itemId) {
                  <div>
                    <div class="row between small" style="margin-bottom:4px">
                      <span style="font-weight:600">{{ t.name }}</span>
                      <span class="muted num">{{ t.qty }} علبة</span>
                    </div>
                    <div class="bar"><i [style.width.%]="t.pct"></i></div>
                  </div>
                }
              </div>
            } @else {
              <div class="empty"><span class="big">📦</span> مفيش مبيعات في الفترة دي</div>
            }
          </div>
        </div>
      </div>

      <div class="grid two-col">
        <div class="card">
          <div class="card-head">
            <h3>آخر الفواتير</h3>
            <a class="small" routerLink="/invoices" style="color:#0f766e;font-weight:700">كل الفواتير ←</a>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>الفاتورة</th><th>الوقت</th><th>الدفع</th><th>الإجمالي</th></tr></thead>
              <tbody>
                @for (s of recentSales(); track s.id) {
                  <tr>
                    <td class="num">{{ s.invoiceNo }}</td>
                    <td class="muted small">{{ when(s.createdAt) }}</td>
                    <td><span class="badge">{{ pay(s.payment) }}</span></td>
                    <td class="num" style="font-weight:700">{{ money(s.total) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="4"><div class="empty">مفيش فواتير لسه</div></td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>محتاج طلب توريد</h3>
            <a class="small" routerLink="/alerts" style="color:#0f766e;font-weight:700">التنبيهات ←</a>
          </div>
          <div class="card-body">
            @if (lowStock().length) {
              <div class="stack" style="gap:10px">
                @for (i of lowStock().slice(0, 5); track i.id) {
                  <div class="row between">
                    <div>
                      <div class="small" style="font-weight:600">{{ i.tradeName }}</div>
                      <div class="tiny muted">{{ i.scientificName }}</div>
                    </div>
                    <span class="badge" [class.danger]="stock(i.id) === 0" [class.warn]="stock(i.id) > 0">
                      {{ stock(i.id) }} / {{ i.minStock }}
                    </span>
                  </div>
                }
              </div>
            } @else {
              <div class="empty"><span class="big">✅</span> كل الأصناف فوق الحد الأدنى</div>
            }
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .kpis{grid-template-columns:repeat(4,minmax(0,1fr))}
    .two-col{grid-template-columns:1.15fr .85fr}
    .chart{display:flex;align-items:flex-end;gap:10px;height:190px;padding-top:8px}
    .chart-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}
    .chart-bar-wrap{flex:1;display:flex;align-items:flex-end;width:100%;justify-content:center}
    .chart-bar{width:70%;max-width:44px;border-radius:8px 8px 4px 4px;background:linear-gradient(180deg,#2dd4bf,#0f766e);min-height:4px;transition:height .3s}
    @media(max-width:1100px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.two-col{grid-template-columns:1fr}}
    @media(max-width:560px){.kpis{grid-template-columns:1fr 1fr}.kpi .value{font-size:19px}}
  `],
})
export class DashboardPage {
  private db = inject(Db);
  auth = inject(Auth);
  money = money;
  moneyShort = moneyShort;
  when = fmtDateTime;
  pay = paymentLabel;

  user = this.auth.user;
  settings = this.db.settings;
  ready = this.db.ready;

  private dayFrom(offset: number): string { return ymd(addDays(new Date(), offset)) + 'T00:00:00'; }
  private dayTo(offset: number): string { return ymd(addDays(new Date(), offset)) + 'T23:59:59'; }

  todaySales = computed(() => this.db.salesBetween(this.dayFrom(0), this.dayTo(0)));
  todayTotal = computed(() => this.todaySales().reduce((a, s) => a + s.total, 0));
  todayCount = computed(() => this.todaySales().length);
  todayAvg = computed(() => this.todayCount() ? this.todayTotal() / this.todayCount() : 0);
  todayProfit = computed(() => this.db.profitFor(this.todaySales()));
  margin = computed(() => { const p = this.todayProfit(); return p === null ? null : this.todayTotal() ? Math.round((p / this.todayTotal()) * 100) : 0; });

  weekSales = computed(() => this.db.salesBetween(this.dayFrom(-6), this.dayTo(0)));
  weekTotal = computed(() => this.weekSales().reduce((a, s) => a + s.total, 0));

  week = computed(() => {
    const days = [];
    const labels = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    for (let i = -6; i <= 0; i++) {
      const d = addDays(new Date(), i);
      const total = this.db.salesBetween(ymd(d) + 'T00:00:00', ymd(d) + 'T23:59:59').reduce((a, s) => a + s.total, 0);
      days.push({ day: ymd(d), label: labels[d.getDay()], total, pct: 0 });
    }
    const max = Math.max(...days.map(d => d.total), 1);
    return days.map(d => ({ ...d, pct: Math.round((d.total / max) * 100) }));
  });

  top = computed(() => {
    const list = this.db.topItems(this.weekSales(), 5);
    const max = Math.max(...list.map(t => t.qty), 1);
    return list.map(t => ({ ...t, pct: Math.round((t.qty / max) * 100) }));
  });

  lowStock = computed(() => this.db.lowStockItems().sort((a, b) => this.stock(a.id) - this.stock(b.id)));
  expiring = computed(() => this.db.expiringBatches());
  expiredCount = computed(() => this.db.expiredBatches().length);
  alerts = computed(() => this.db.alertSummary());
  recentSales = computed(() => [...this.db.validSales()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6));

  stock(id: string) { return this.db.stockOf(id); }
  daysLeft(iso: string) { return daysUntil(iso); }
  date(iso: string) { return fmtDate(iso); }
}
