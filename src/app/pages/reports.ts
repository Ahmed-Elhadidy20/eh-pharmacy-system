import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { addDays, downloadCsv, fmtDate, fmtDateTime, money, moneyShort, paymentLabel, round2, ymd } from '../core/util';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-reports',
  imports: [FormsModule, Icon],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>التقارير</h1>
          <p class="muted small">{{ fromLabel() }} — {{ toLabel() }}</p>
        </div>
        <div class="row wrap">
          <div class="pill-tabs">
            <button [class.active]="preset() === 'today'" (click)="setPreset('today')">اليوم</button>
            <button [class.active]="preset() === 'week'" (click)="setPreset('week')">7 أيام</button>
            <button [class.active]="preset() === 'month'" (click)="setPreset('month')">30 يوم</button>
            <button [class.active]="preset() === 'custom'" (click)="preset.set('custom')">مخصص</button>
          </div>
          <button class="btn ghost sm" (click)="exportCsv()"><app-icon name="download" [size]="15" /> تصدير</button>
        </div>
      </div>

      @if (preset() === 'custom') {
        <div class="card card-pad row wrap" style="gap:12px">
          <div class="field"><label>من</label><input type="date" [ngModel]="from()" (ngModelChange)="from.set($event)"></div>
          <div class="field"><label>إلى</label><input type="date" [ngModel]="to()" (ngModelChange)="to.set($event)"></div>
        </div>
      }

      @if (preparing()) {
        <div class="card card-pad row" style="gap:10px;align-items:center">
          <span class="spin"></span>
          <span class="small muted">بحمّل فواتير الفترة المختارة قبل ما أعرض الأرقام…</span>
        </div>
      } @else {
      <div class="grid kpis">
        <div class="card kpi">
          <div class="row between"><span class="label">إجمالي المبيعات</span><span class="ico"><app-icon name="cart" [size]="18" /></span></div>
          <div class="value num">{{ moneyShort(total()) }}</div>
          <div class="foot">{{ count() }} فاتورة</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">صافي الإيراد</span><span class="ico" style="background:#e0f2fe;color:#0369a1"><app-icon name="chart" [size]="18" /></span></div>
          <div class="value num">{{ moneyShort(netTotal()) }}</div>
          <div class="foot">الإجمالي ناقص المرتجعات {{ moneyShort(returnsTotal()) }}</div>
        </div>
        @if (auth.can('profit')) {
          <div class="card kpi">
            <div class="row between"><span class="label">صافي الربح التقديري</span><span class="ico" style="background:#dcfce7;color:#15803d"><app-icon name="chart" [size]="18" /></span></div>
            <div class="value num" style="color:#15803d">{{ netProfit() === null ? '—' : moneyShort(netProfit()) }}</div>
            <div class="foot">
              @if (netProfit() === null) { فيه فواتير تكلفة أصنافها مش معروفة }
              @else { هامش {{ netMargin() }}% على الصافي@if (costPartial()) { — تقديري: {{ unknownCostReturns() }} مرتجع تكلفته غير مسجلة } }
            </div>
          </div>
        }
        <div class="card kpi">
          <div class="row between"><span class="label">متوسط الفاتورة</span><span class="ico"><app-icon name="receipt" [size]="18" /></span></div>
          <div class="value num">{{ moneyShort(avg()) }}</div>
          <div class="foot">{{ units() }} وحدة مباعة</div>
        </div>
        <div class="card kpi">
          <div class="row between"><span class="label">المرتجعات</span><span class="ico" style="background:#fee2e2;color:#b91c1c"><app-icon name="logout" [size]="18" /></span></div>
          <div class="value num" style="color:#b91c1c">{{ moneyShort(returnsTotal()) }}</div>
          <div class="foot">{{ returnsCount() }} عملية مرتجع</div>
        </div>
        @if (testReturns().length || testStocktakes().length) {
          <div class="card kpi">
            <div class="row between"><span class="label">أثر فحص (مستبعد)</span><span class="badge warn">فحص</span></div>
            <div class="value num">{{ moneyShort(testReturnsTotal()) }}</div>
            <div class="foot">{{ testReturns().length }} مرتجع + {{ testStocktakes().length }} تسوية — مش داخلين في الأرقام فوق</div>
          </div>
        }
      </div>

      <div class="grid two-col">
        <div class="card">
          <div class="card-head"><h3>التسويات والهالك حسب السبب</h3><span class="badge warn">{{ moneyShort(wastageTotal()) }}</span></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>السبب</th><th>النوع</th><th>عمليات</th><th>كمية</th><th>القيمة</th></tr></thead>
              <tbody>
                @for (w of wastageGroups(); track w.key) {
                  <tr>
                    <td style="font-weight:600">{{ w.reason }}</td>
                    <td class="muted">{{ w.typeLabel }}</td>
                    <td class="num">{{ w.count }}</td>
                    <td class="num">{{ w.qty }}</td>
                    <td class="num">{{ money(w.value) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="5"><div class="empty">مفيش تسويات في الفترة دي</div></td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>كاش المرتجعات</h3><span class="badge">{{ cashReturnsCount() }} عملية</span></div>
          <div class="card-body stack" style="gap:10px">
            <div class="row between small"><span>مربوط بوردية</span><span class="num">{{ money(cashReturnsInShift()) }}</span></div>
            <div class="row between small"><span>غير مربوط بوردية</span><span class="num">{{ money(cashReturnsOffShift()) }}</span></div>
            <div class="divider"></div>
            <div class="row between small" style="font-weight:800"><span>إجمالي كاش المرتجعات</span><span class="num">{{ money(cashReturnsInShift() + cashReturnsOffShift()) }}</span></div>
            <div class="tiny muted">المرتجعات غير المربوطة بوردية مش بتظهر في تقفيل أي درج — بنعرضها هنا كسطر منفصل. مش معروف من أنهي وردية ولا إمتى اتصرفت.</div>
          </div>
        </div>
      </div>
      }

      <div class="card">
        <div class="card-head"><h3>الخصومات واعتمادات المدير</h3></div>
        <div class="table-wrap">
          <table class="disc-table">
            <thead><tr><th>الفاتورة</th><th>الخصم</th><th>الكاشير</th><th>المدير المعتمد</th><th>وقت الاعتماد</th></tr></thead>
            <tbody>
              @for (sale of discountedSales(); track sale.id) {
                <tr>
                  <td data-label="الفاتورة">{{ sale.invoiceNo }}</td>
                  <td class="num" data-label="الخصم">{{ money(sale.discount) }}</td>
                  <td data-label="الكاشير">{{ sale.userName }}</td>
                  <td data-label="المدير المعتمد">{{ sale.discountApproval?.userName || '—' }}</td>
                  <td data-label="وقت الاعتماد">{{ sale.discountApproval ? dateTime(sale.discountApproval.at) : '—' }}</td>
                </tr>
              } @empty { <tr><td colspan="5">مفيش خصومات في الفترة دي</td></tr> }
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid two-col">
        <div class="card">
          <div class="card-head"><h3>المبيعات يوم بيوم</h3><span class="badge brand">{{ days().length }} يوم</span></div>
          <div class="card-body">
            <div class="chart">
              @for (d of days(); track d.day) {
                <div class="chart-col">
                  <div class="chart-bar-wrap"><div class="chart-bar" [style.height.%]="d.pct" [title]="d.label + ' — ' + moneyShort(d.total)"></div></div>
                  <div class="tiny muted nowrap">{{ d.label }}</div>
                </div>
              }
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>طرق الدفع</h3></div>
          <div class="card-body stack" style="gap:14px">
            @for (p of payBreakdown(); track p.key) {
              <div>
                <div class="row between small" style="margin-bottom:4px">
                  <span style="font-weight:600">{{ p.label }}</span>
                  <span class="muted num">{{ moneyShort(p.total) }} — {{ p.pct }}%</span>
                </div>
                <div class="bar"><i [style.width.%]="p.pct"></i></div>
              </div>
            } @empty {
              <div class="empty">مفيش مبيعات</div>
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>الأصناف الأكثر مبيعًا</h3></div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>#</th><th>الصنف</th><th>الكمية المباعة</th><th>الإيراد</th>@if (auth.can('profit')) { <th>الربح التقديري</th> }</tr>
            </thead>
            <tbody>
              @for (t of top(); track t.itemId; let i = $index) {
                <tr>
                  <td class="muted num">{{ i + 1 }}</td>
                  <td style="font-weight:600">{{ t.name }}</td>
                  <td class="num">{{ t.qty }}</td>
                  <td class="num">{{ money(t.revenue) }}</td>
                  @if (auth.can('profit')) { <td class="num" style="color:#15803d;font-weight:700">{{ t.profit === null ? '—' : money(t.profit) }}</td> }
                </tr>
              } @empty {
                <tr><td colspan="5"><div class="empty">مفيش مبيعات في الفترة دي</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>النواقص الحالية</h3><span class="badge warn">{{ low().length }} صنف</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الصنف</th><th>المخزون</th><th>الحد الأدنى</th><th>سعر الشراء</th><th>تكلفة الطلب المقترح</th></tr></thead>
            <tbody>
              @for (i of low(); track i.id) {
                <tr>
                  <td>{{ i.tradeName }}</td>
                  <td><span class="badge" [class.danger]="stock(i.id) === 0" [class.warn]="stock(i.id) > 0">{{ stock(i.id) }}</span></td>
                  <td class="num">{{ i.minStock }}</td>
                  <td class="num">{{ moneyShort(i.buyPrice) }}</td>
                  <td class="num">{{ moneyShort((i.minStock * 2 - stock(i.id)) * i.buyPrice) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5"><div class="empty">كل الأصناف تمام</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .kpis{grid-template-columns:repeat(4,minmax(0,1fr))}
    .two-col{grid-template-columns:1.3fr .7fr}
    .chart{display:flex;align-items:flex-end;gap:6px;height:200px}
    .chart-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end;min-width:0}
    .chart-bar-wrap{flex:1;display:flex;align-items:flex-end;width:100%;justify-content:center}
    .chart-bar{width:80%;max-width:38px;border-radius:7px 7px 3px 3px;background:linear-gradient(180deg,#2dd4bf,#0f766e);min-height:3px}
    .chart-col .tiny{font-size:10px}
    @media(max-width:1100px){.kpis{grid-template-columns:repeat(2,1fr)}.two-col{grid-template-columns:1fr}}
    @media(max-width:640px){
      .disc-table thead{display:none}
      .disc-table tbody,.disc-table tr,.disc-table td{display:block;width:100%}
      .disc-table tr{border:1px solid #e6eef0;border-radius:12px;padding:10px 12px;margin-bottom:10px;background:#fff}
      .disc-table td{border:0;padding:3px 0;display:flex;justify-content:space-between;gap:12px;text-align:start}
      .disc-table td::before{content:attr(data-label);color:#64748b;font-weight:700;font-size:12px}
      .disc-table td:first-child{font-weight:800;font-size:13.5px}
      .disc-table td:first-child::before{content:none}
    }
  `],
})
export class ReportsPage {
  private db = inject(Db);
  auth = inject(Auth);

  money = money;
  dateTime = fmtDateTime;
  discountedSales = computed(() => this.sales().filter(s => s.discount > 0));
  moneyShort = moneyShort;

  preset = signal<'today' | 'week' | 'month' | 'custom'>('week');
  from = signal(ymd(addDays(new Date(), -6)));
  to = signal(ymd(new Date()));
  preparing = signal(true);

  constructor() {
    // أي فترة مختارة: بنتأكد إن فواتيرها كلها محمّلة قبل ما نعرض أرقام
    effect(() => {
      const r = this.range();
      const fromISO = r.from + 'T00:00:00';
      this.preparing.set(true);
      this.db.ensureRange('invoices', fromISO)
        .catch(() => { /* لو فشل التحميل بنعرض اللي عندنا */ })
        .finally(() => this.preparing.set(false));
    });
  }

  private range(): { from: string; to: string } {
    const today = new Date();
    switch (this.preset()) {
      case 'today': return { from: ymd(today), to: ymd(today) };
      case 'week': return { from: ymd(addDays(today, -6)), to: ymd(today) };
      case 'month': return { from: ymd(addDays(today, -29)), to: ymd(today) };
      default: return { from: this.from(), to: this.to() };
    }
  }

  fromLabel = computed(() => fmtDate(this.range().from));
  toLabel = computed(() => fmtDate(this.range().to));

  sales = computed(() => {
    const r = this.range();
    return this.db.salesBetween(r.from + 'T00:00:00', r.to + 'T23:59:59');
  });

  total = computed(() => this.sales().reduce((a, s) => a + s.total, 0));
  count = computed(() => this.sales().length);
  avg = computed(() => this.count() ? this.total() / this.count() : 0);
  profit = computed(() => this.db.profitFor(this.sales()));
  margin = computed(() => { const p = this.profit(); return p === null ? null : this.total() ? Math.round((p / this.total()) * 100) : 0; });
  units = computed(() => this.sales().reduce((a, s) => a + s.lines.reduce((x, l) => x + l.qty, 0), 0));

  private allReturnsInRange() {
    const r = this.range();
    const from = Date.parse(r.from + 'T00:00:00');
    const to = Date.parse(r.to + 'T23:59:59');
    return this.db.returns().filter(x => {
      const t = Date.parse(x.createdAt);
      return t >= from && t <= to;
    });
  }
  /** المرتجعات الحقيقية: أثر الفحص مستبعد من كل الإجماليات */
  private returnsInRange() { return this.allReturnsInRange().filter(r => !r.test); }
  returnsCount = computed(() => this.returnsInRange().length);
  returnsTotal = computed(() => round2(this.returnsInRange().reduce((a, r) => a + r.total, 0)));

  testReturns = computed(() => this.allReturnsInRange().filter(r => r.test));
  testReturnsTotal = computed(() => round2(this.testReturns().reduce((a, r) => a + r.total, 0)));

  /** تكلفة البضاعة اللي رجعت — الربح الصافي بيقل بقدر (المرتجع − تكلفته) */
  private returnsCost() {
    let cost = 0, unknown = 0;
    for (const r of this.returnsInRange()) {
      const c = this.db.returnCost(r);
      cost += c.cost;
      if (!c.known) unknown++;
    }
    return { cost: round2(cost), unknown };
  }
  costPartial = computed(() => this.returnsCost().unknown > 0);
  unknownCostReturns = computed(() => this.returnsCost().unknown);

  netTotal = computed(() => round2(this.total() - this.returnsTotal()));
  netProfit = computed(() => {
    const gross = this.profit();
    if (gross === null) return null;
    return round2(gross - this.returnsTotal() + this.returnsCost().cost);
  });
  netMargin = computed(() => {
    const p = this.netProfit();
    const n = this.netTotal();
    return p === null || !n ? null : Math.round((p / n) * 100);
  });

  private stocktakesInRange() {
    const r = this.range();
    const from = Date.parse(r.from + 'T00:00:00');
    const to = Date.parse(r.to + 'T23:59:59');
    return this.db.stocktakes().filter(x => {
      const t = Date.parse(x.createdAt);
      return t >= from && t <= to;
    });
  }
  testStocktakes = computed(() => this.stocktakesInRange().filter(x => x.test));

  wastageGroups = computed(() => {
    const map = new Map<string, { key: string; reason: string; typeLabel: string; count: number; qty: number; value: number }>();
    for (const st of this.stocktakesInRange()) {
      if (st.test) continue;
      const changed = st.lines.filter(l => l.diff !== 0);
      if (!changed.length) continue;
      const value = round2(changed.reduce((a, l) => a + Math.abs(l.cost), 0));
      const qty = round2(changed.reduce((a, l) => a + Math.abs(l.diff), 0));
      const reason = (st.note || '').trim() || 'بدون سبب';
      const typeLabel = st.type === 'count' ? 'جرد' : st.type === 'writeoff' ? 'تالف/منتهي' : 'تصحيح';
      const key = typeLabel + '|' + reason;
      const cur = map.get(key) ?? { key, reason, typeLabel, count: 0, qty: 0, value: 0 };
      cur.count++;
      cur.qty = round2(cur.qty + qty);
      cur.value = round2(cur.value + value);
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.value - a.value);
  });
  wastageTotal = computed(() => round2(this.wastageGroups().reduce((a, w) => a + w.value, 0)));

  private cashReturns() {
    return this.returnsInRange().filter(r => (r.refundMethod ?? 'cash') === 'cash');
  }
  cashReturnsCount = computed(() => this.cashReturns().length);
  cashReturnsInShift = computed(() => round2(this.cashReturns().filter(r => !!r.shiftId).reduce((a, r) => a + r.total, 0)));
  cashReturnsOffShift = computed(() => round2(this.cashReturns().filter(r => !r.shiftId).reduce((a, r) => a + r.total, 0)));

  days = computed(() => {
    const r = this.range();
    const start = new Date(r.from + 'T00:00:00');
    const end = new Date(r.to + 'T00:00:00');
    const out: Array<{ day: string; label: string; total: number; pct: number }> = [];
    for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
      const key = ymd(d);
      // مقارنة بالوقت الفعلي (epoch) على حدود اليوم المحلي — مش بمطابقة نص UTC
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
      const dayEnd = dayStart + 86400000 - 1;
      const total = this.sales()
        .filter(s => { const t = Date.parse(s.createdAt); return t >= dayStart && t <= dayEnd; })
        .reduce((a, s) => a + s.total, 0);
      out.push({ day: key, label: `${d.getDate()}/${d.getMonth() + 1}`, total, pct: 0 });
    }
    const max = Math.max(...out.map(o => o.total), 1);
    return out.map(o => ({ ...o, pct: Math.round((o.total / max) * 100) })).slice(-31);
  });

  payBreakdown = computed(() => {
    const total = this.total();
    const methods: Array<{ key: 'cash' | 'card' | 'wallet'; label: string }> = [
      { key: 'cash', label: paymentLabel('cash') },
      { key: 'card', label: paymentLabel('card') },
      { key: 'wallet', label: paymentLabel('wallet') },
    ];
    return methods.map(m => {
      const t = this.sales().filter(s => s.payment === m.key).reduce((a, s) => a + s.total, 0);
      return { ...m, total: t, pct: total ? Math.round((t / total) * 100) : 0 };
    });
  });

  top = computed(() => this.db.topItems(this.sales(), 10));
  low = computed(() => this.db.lowStockItems());
  stock(id: string) { return this.db.stockOf(id); }

  setPreset(p: 'today' | 'week' | 'month' | 'custom') {
    this.preset.set(p);
    if (p === 'custom') {
      const r = this.range();
      this.from.set(r.from);
      this.to.set(r.to);
    }
  }

  exportCsv() {
    const showCost = this.auth.can('profit');
    const profit = this.profit();
    const rows: (string | number)[][] = [
      ['تقرير مبيعات', this.range().from, 'إلى', this.range().to],
      [],
      ['الإجمالي', this.total()],
      ['عدد الفواتير', this.count()],
      ['متوسط الفاتورة', Math.round(this.avg() * 100) / 100],
      ...(showCost ? [['الأرباح التقديرية (إجمالي)', profit === null ? 'غير معروف' : Math.round(profit * 100) / 100]] : []),
      ['المرتجعات', this.returnsTotal()],
      ['صافي الإيراد', this.netTotal()],
      ...(showCost ? [['صافي الربح التقديري', this.netProfit() === null ? 'غير معروف' : Math.round(this.netProfit()! * 100) / 100]] : []),
      ['مرتجعات أثر فحص (مستبعدة)', this.testReturnsTotal()],
      [],
      ['الصنف', 'الكمية المباعة', 'الإيراد', ...(showCost ? ['الربح'] : [])],
      ...this.top().map(t => [t.name, t.qty, Math.round(t.revenue * 100) / 100, ...(showCost ? [t.profit === null ? 'غير معروف' : Math.round(t.profit * 100) / 100] : [])]),
    ];
    downloadCsv('تقرير-المبيعات.csv', rows);
  }
}
