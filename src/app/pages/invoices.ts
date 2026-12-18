import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Sale , DraftClaim } from '../core/models';
import { downloadCsv, fmtDate, fmtDateTime, money, moneyShort, paymentLabel, round2, uid } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { ReceiptView } from '../shared/receipt';
import { A4Dialog, invoiceA4Html } from '../shared/a4';
import { Toast } from '../core/toast';

interface HeldLine {
  returnId: string;
  index: number;
  itemId: string;
  name: string;
  qty: number;
  value: number;
  reason: string;
  batchId: string;
}

interface RetGroup {
  itemId: string;
  name: string;
  sold: number;
  returned: number;
  available: number;
  price: number;
  currentPrice?: number;
}

@Component({
  selector: 'app-invoices',
  imports: [FormsModule, Icon, ReceiptView, A4Dialog, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>الفواتير والمرتجعات</h1>
          <p class="muted small">{{ sales().length }} فاتورة — {{ returns().length }} مرتجع</p>
        </div>
        <div class="row">
          <div class="pill-tabs">
            <button [class.active]="tab() === 'sales'" (click)="switchTab('sales')">الفواتير</button>
            <button [class.active]="tab() === 'returns'" (click)="switchTab('returns')">المرتجعات</button>
          </div>
          @if (auth.can('profit')) {
            <button class="btn ghost sm" (click)="exportCsv()"><app-icon name="download" [size]="15" /> تصدير</button>
          }
        </div>
      </div>

      @if (tab() === 'sales') {
        <div class="card">
          <div class="card-head" style="display:grid;gap:10px">
            <div class="row wrap" style="gap:10px;align-items:flex-end">
              <div class="search-wrap" style="flex:1">
                <app-icon name="search" [size]="17" />
                <input [ngModel]="query()" (ngModelChange)="setQuery($event)" placeholder="رقم الفاتورة أو اسم العميل أو الكاشير">
              </div>
              <div class="date-field">
                <label>من</label>
                <input type="date" [ngModel]="from()" (ngModelChange)="setFrom($event)">
              </div>
              <div class="date-field">
                <label>إلى</label>
                <input type="date" [ngModel]="to()" (ngModelChange)="setTo($event)">
              </div>
              <div class="date-field">
                <label>الحالة</label>
                <div style="min-width:170px">
                  <app-picker [options]="statusOptions" [value]="status()" (valueChange)="setStatus($event)" placeholder="الحالة…" />
                </div>
              </div>
              <div class="date-field">
                <label>الدفع</label>
                <div style="min-width:170px">
                  <app-picker [options]="payOptions" [value]="pay()" (valueChange)="setPay($event)" placeholder="طريقة الدفع…" />
                </div>
              </div>
              <button class="btn ghost sm" (click)="clearFilters()">مسح الفلاتر</button>
            </div>
            @if (windowNote()) {
              <div class="window-bar">
                <span>{{ windowNote() }}</span>
                <button class="btn ghost xs" [disabled]="loadingOlder()" (click)="loadOlder()">
                  @if (loadingOlder()) { <span class="spin"></span> } @else { اعرض الأقدم }
                </button>
              </div>
            }
            <div class="sum-bar">
              <span>نتيجة الفلتر: <b>{{ sales().length }}</b> فاتورة</span>
              <span>الإجمالي المالي: <b class="num">{{ money(salesTotal()) }}</b></span>
              <span>المرتجع منها: <b class="num">{{ money(salesReturned()) }}</b></span>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>الفاتورة</th><th>التاريخ</th><th>العميل</th><th>الكاشير</th><th>الأصناف</th><th>الدفع</th><th>الإجمالي</th><th>الحالة</th><th></th></tr>
              </thead>
              <tbody>
                @for (s of pagedSales(); track s.id) {
                  <tr>
                    <td class="num" style="font-weight:700">{{ s.invoiceNo }}</td>
                    <td class="tiny muted">{{ when(s.createdAt) }}</td>
                    <td class="tiny">{{ s.customerName || '—' }}</td>
                    <td class="tiny">{{ s.userName }}</td>
                    <td class="tiny">{{ s.lines.length }} صنف / {{ totalQty(s) }} وحدة</td>
                    <td><span class="badge">{{ payLabel(s.payment) }}</span></td>
                    <td class="num" style="font-weight:700">{{ money(s.total) }}</td>
                    <td>
                      @if (s.voided) { <span class="badge danger">ملغاة</span> }
                      @else if (s.status === 'returned') { <span class="badge danger">مرتجعة بالكامل</span> }
                      @else if (s.status === 'partial') { <span class="badge warn">مرتجع جزئي</span> }
                      @else { <span class="badge ok">مكتملة</span> }
                    </td>
                    <td class="nowrap">
                      <button class="icon-btn" (click)="detail.set(s)" title="عرض"><app-icon name="receipt" [size]="15" /></button>
                      @if (auth.can('returns') && hasReturnable(s) && !s.voided) {
                        <button class="icon-btn" (click)="startReturn(s)" title="مرتجع"><app-icon name="logout" [size]="15" /></button>
                      }
                      @if (auth.can('void') && !s.voided) {
                        <button class="icon-btn" style="color:#b91c1c" (click)="openVoid(s)" title="إلغاء الفاتورة"><app-icon name="close" [size]="15" /></button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="9"><div class="empty"><span class="big">🧾</span> {{ emptySalesMsg() }}</div></td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (salesPages() > 1) {
            <div class="pager">
              <button class="btn ghost sm" [disabled]="page() === 0" (click)="page.set(page() - 1)">السابق</button>
              <span class="small muted">صفحة {{ page() + 1 }} من {{ salesPages() }} — {{ pageSize }} فاتورة في الصفحة</span>
              <button class="btn ghost sm" [disabled]="page() >= salesPages() - 1" (click)="page.set(page() + 1)">التالي</button>
            </div>
          }
        </div>
      } @else {
        @if (heldLines().length) {
          <div class="card">
            <div class="card-head">
              <h3>منطقة المراجعة — {{ heldLines().length }} سطر محتاج قرار</h3>
              <span class="badge warn">مش في المخزون</span>
            </div>
            <div class="card-body stack" style="gap:8px">
              @for (h of heldLines(); track h.returnId + '-' + h.index) {
                <div class="ret-line">
                  <div style="flex:1">
                    <b>{{ h.name }}</b>
                    <div class="tiny muted">{{ h.qty }} × {{ money(h.value) }} — {{ h.reason }}</div>
                  </div>
                  <select style="max-width:220px" [ngModel]="h.batchId" (ngModelChange)="setHeldBatch(h.returnId, h.index, $event)">
                    <option value="">اختار تشغيلة…</option>
                    @for (bt of batchesOf(h.itemId); track bt.id) {
                      <option [value]="bt.id">{{ bt.batchNo }} — {{ bt.expiry }}</option>
                    }
                  </select>
                  <button class="btn sm" [disabled]="!h.batchId || holdingBusy()" (click)="acceptHolding(h)">دخّلها المخزون</button>
                  <button class="btn ghost sm" [disabled]="holdingBusy()" (click)="rejectHolding(h)">ما تدخلش</button>
                </div>
              }
            </div>
          </div>
        }
        <div class="card">
          <div class="card-head" style="display:grid;gap:10px">
            <div class="row wrap" style="gap:10px;align-items:flex-end">
              <div class="search-wrap" style="flex:1">
                <app-icon name="search" [size]="17" />
                <input [ngModel]="rQuery()" (ngModelChange)="setRQuery($event)" placeholder="رقم الفاتورة الأصلية أو السبب">
              </div>
              <div class="date-field">
                <label>من</label>
                <input type="date" [ngModel]="rFrom()" (ngModelChange)="setRFrom($event)">
              </div>
              <div class="date-field">
                <label>إلى</label>
                <input type="date" [ngModel]="rTo()" (ngModelChange)="setRTo($event)">
              </div>
              <button class="btn ghost sm" (click)="clearReturnFilters()">مسح الفلاتر</button>
              @if (auth.can('returns')) {
                <button class="btn sm" (click)="openWalkIn()"><app-icon name="plus" [size]="15" /> مرتجع بدون فاتورة</button>
              }
            </div>
            <div class="sum-bar">
              <span>نتيجة الفلتر: <b>{{ returns().length }}</b> مرتجع</span>
              <span>إجمالي قيمة المرتجعات: <b class="num">{{ money(returnsTotal()) }}</b></span>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>التاريخ</th><th>الفاتورة الأصلية</th><th>الأصناف</th><th>القيمة</th><th>السبب</th><th>بواسطة</th>@if (auth.role() === 'admin') { <th></th> }</tr></thead>
              <tbody>
                @for (r of pagedReturns(); track r.id) {
                  <tr>
                    <td class="tiny muted">{{ when(r.createdAt) }}</td>
                    <td class="num">{{ r.invoiceNo }}</td>
                    <td class="tiny">{{ lineNames(r.lines) }}</td>
                    <td class="num" style="font-weight:700">{{ money(r.total) }}</td>
                    <td class="tiny">{{ r.reason }}@if (r.test) { <span class="badge warn" style="margin-inline-start:6px">أثر فحص</span> }@if (!r.shiftId) { <span class="badge" style="margin-inline-start:6px">غير مربوط بوردية</span> }</td>
                    <td class="tiny">{{ r.userName }}</td>
                    @if (auth.role() === 'admin') {
                      <td class="tiny">
                        <button class="btn ghost sm" [disabled]="testBusy() === r.id" (click)="toggleTest('return', r.id, !r.test)">
                          {{ r.test ? 'إلغاء أثر الفحص' : 'علّم أثر فحص' }}
                        </button>
                      </td>
                    }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="auth.role() === 'admin' ? 7 : 6"><div class="empty"><span class="big">↩️</span> {{ emptyReturnsMsg() }}</div></td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (returnPages() > 1) {
            <div class="pager">
              <button class="btn ghost sm" [disabled]="rPage() === 0" (click)="rPage.set(rPage() - 1)">السابق</button>
              <span class="small muted">صفحة {{ rPage() + 1 }} من {{ returnPages() }} — {{ pageSize }} مرتجع في الصفحة</span>
              <button class="btn ghost sm" [disabled]="rPage() >= returnPages() - 1" (click)="rPage.set(rPage() + 1)">التالي</button>
            </div>
          }
        </div>
      }
    </div>

    @if (detail(); as s) {
      <div class="overlay" (click)="detail.set(null)">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>{{ s.invoiceNo }}</h3>
              <div class="tiny muted">{{ when(s.createdAt) }} — {{ s.userName }}</div>
            </div>
            <button class="icon-btn" (click)="detail.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="row wrap" style="gap:16px;margin-bottom:10px">
              <div class="tiny"><span class="muted">العميل: </span><b>{{ s.customerName || 'عميل نقدي' }}</b></div>
              <div class="tiny"><span class="muted">طريقة الدفع: </span><b>{{ payLabel(s.payment) }}</b></div>
              <div class="tiny"><span class="muted">الحالة: </span>
                @if (s.voided) { <b class="danger-text">ملغاة</b> }
                @else if (s.status === 'returned') { <b class="danger-text">مرتجعة بالكامل</b> }
                @else if (s.status === 'partial') { <b class="warn-text">مرتجع جزئي</b> }
                @else { <b>مكتملة</b> }
              </div>
              @if (s.voided) {
                <div class="tiny" style="color:#b91c1c">
                  <span class="muted">سبب الإلغاء: </span><b>{{ s.voidReason }}</b> — {{ s.voidedBy }} — {{ when(s.voidedAt) }}
                </div>
              }
            </div>
            <table>
              <thead><tr><th>الصنف</th><th>التشغيلة</th><th>الصلاحية</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
              <tbody>
                @for (l of s.lines; track l.itemId + (l.batchId || '')) {
                  <tr>
                    <td>{{ l.name }}</td>
                    <td class="tiny muted">{{ batchNo(l.batchId) }}</td>
                    <td class="tiny muted">{{ batchExpiry(l.batchId) }}</td>
                    <td class="num">{{ l.qty }}@if (l.unitLabel) { <span class="tiny muted"> {{ l.unitLabel }}</span> }</td>
                    <td class="num">{{ money(l.price) }}</td>
                    <td class="num">{{ money(l.netTotal ?? l.qty * l.price) }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <div class="totals">
              <div class="row between"><span class="muted small">الإجمالي قبل الخصم</span><span class="num">{{ money(s.subtotal) }}</span></div>
              @if (s.discount) { <div class="row between" style="color:#b45309"><span class="small">الخصم</span><span class="num">-{{ money(s.discount) }}</span></div> }
              <div class="row between" style="font-weight:800;font-size:17px"><span>الإجمالي</span><span class="num">{{ money(s.total) }}</span></div>
              <div class="row between small"><span class="muted">طريقة الدفع</span><span>{{ payLabel(s.payment) }}</span></div>
              @if (s.returnedTotal) {
                <div class="row between small" style="color:#b91c1c"><span>المرتجع من الفاتورة</span><span class="num">{{ money(s.returnedTotal) }}</span></div>
              }
            </div>
            @if (claimOf(s.id); as cl) {
              <div class="notice small">
                مطالبة تأمين (مسودة): <b>{{ cl.planName }}</b> — أساس {{ money(cl.basis) }} · تحمل العميل {{ cl.coPayPercent }}٪ · قيمة الجهة {{ money(cl.estimate) }}@if (cl.capped) { · مقفولة على الحد الأقصى {{ money(cl.maxLimit) }} }
              </div>
            }
            <div class="divider"></div>
            <app-receipt [sale]="s" [settings]="settings()" />
          </div>
          <div class="modal-foot no-print">
            <button class="btn" (click)="print()"><app-icon name="print" [size]="16" /> طباعة الإيصال</button>
            <button class="btn ghost" (click)="openA4(s)"><app-icon name="print" [size]="16" /> فاتورة A4</button>
            @if (auth.can('returns') && hasReturnable(s) && !s.voided) {
              <button class="btn ghost" (click)="startReturn(s)">عمل مرتجع</button>
            }
            @if (auth.can('void') && !s.voided) {
              <button class="btn ghost" style="color:#b91c1c" (click)="openVoid(s)">إلغاء الفاتورة</button>
            }
            @if (auth.can('void') && s.voided) {
              <button class="btn ghost" (click)="unvoid(s)">تراجع عن الإلغاء</button>
            }
            <button class="btn ghost" (click)="detail.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }

    @if (voidTarget(); as s) {
      <div class="overlay" (click)="voidTarget.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>إلغاء الفاتورة {{ s.invoiceNo }}</h3>
            <button class="icon-btn" (click)="voidTarget.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <p class="small muted" style="margin-bottom:10px">
              الإلغاء بيرجّع الكميات للمخزون على نفس التشغيلات، وبيسجّل الحركة باسمك ووقتها.
              الفاتورة بتفضل ظاهرة في السجل بحالة «ملغاة» — والأدمن يقدر يتراجع عن الإلغاء.
            </p>
            <div class="row between small"><span class="muted">إجمالي الفاتورة</span><b class="num">{{ money(s.total) }}</b></div>
            <div class="field" style="margin-top:10px">
              <label>سبب الإلغاء (مطلوب)</label>
              <input [ngModel]="voidReason()" (ngModelChange)="voidReason.set($event)" placeholder="مثال: العميل غيّر رأيه / خطأ في الصنف">
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" style="background:#b91c1c" [disabled]="!voidReason().trim() || voiding()" (click)="confirmVoid()">@if (voiding()) { <span class="spin"></span> } @else { تأكيد الإلغاء }</button>
            <button class="btn ghost" (click)="voidTarget.set(null)">رجوع</button>
          </div>
        </div>
      </div>
    }

    @if (returnSale(); as s) {
      <div class="overlay" (click)="returnSale.set(null)">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>مرتجع من الفاتورة {{ s.invoiceNo }}</h3>
            <button class="icon-btn" (click)="returnSale.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <p class="small muted" style="margin-bottom:12px">الكمية المتاحة للمرتجع = المباع ناقص اللي اترجع قبل كده. المرتجع بيتحسب بسعر الفاتورة الأصلية.</p>
            @for (g of retGroups(); track g.itemId) {
              <div class="ret-line">
                <div class="grow">
                  <div class="small" style="font-weight:700">{{ g.name }}</div>
                  <div class="tiny muted">
                    اتباع {{ g.sold }} — اترجع {{ g.returned }} — المتاح <b>{{ g.available }}</b> — السعر قبل الخصم {{ money(g.price) }}
                  </div>
                  @if (g.currentPrice !== undefined && g.currentPrice !== g.price) {
                    <div class="tiny" style="color:#b45309">سعر الصنف الحالي {{ money(g.currentPrice) }} — المرتجع هيتحسب بعد خصومات الفاتورة الأصلية</div>
                  }
                </div>
                <input class="ret-qty num" type="number" min="0" [max]="g.available" [ngModel]="retQty()[g.itemId] || 0" (ngModelChange)="setRetQty(g.itemId, $event)">
              </div>
            }
            <div class="field" style="margin-top:12px">
              <label>سبب الإرجاع</label>
              <input [(ngModel)]="reason" placeholder="مثال: العميل رجع العلبة / صنف غلط">
            </div>
            <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:10px;font-weight:600">
              <input type="checkbox" style="width:auto" [(ngModel)]="returnTest">
              <span>أثر فحص — مرتجع تجريبي (مش بيتحسب في التقارير)</span>
            </label>
            @if (retError()) { <div class="alert-err" style="margin-top:10px">{{ retError() }}</div> }
            <div class="row between" style="margin-top:14px;font-weight:800">
              <span>قيمة المرتجع</span>
              <span class="num">{{ money(returnTotal()) }}</span>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" [disabled]="!hasReturnQuantity() || !!retError()" (click)="confirmReturn()">تأكيد المرتجع</button>
            <button class="btn ghost" (click)="returnSale.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (walkIn(); as w) {
      <div class="overlay" (click)="closeWalkIn()">
        <div class="modal" (click)="$event.stopPropagation()" style="max-width:620px">
          <div class="row between">
            <h3>مرتجع بدون فاتورة</h3>
            <button class="icon-btn" (click)="closeWalkIn()"><app-icon name="close" [size]="16" /></button>
          </div>

          @for (line of w.lines; track line.itemId; let i = $index) {
            <div class="ret-line">
              <div style="flex:1">
                <b>{{ lineName(line.itemId) }}</b>
                <div class="tiny muted">المتاح {{ db.stockOf(line.itemId) }} — {{ money(line.refund) }}</div>
              </div>
              <input class="num ret-qty" type="number" min="1" [ngModel]="line.qty" (ngModelChange)="setLineQty(i, $event)">
              <select style="max-width:210px" [ngModel]="line.batchId" (ngModelChange)="setLineBatch(i, $event)">
                <option value="">مش متأكد → منطقة المراجعة</option>
                @for (bt of batchesOf(line.itemId); track bt.id) {
                  <option [value]="bt.id">{{ bt.batchNo }} — {{ bt.expiry }} — {{ bt.qty }}</option>
                }
              </select>
              <button class="icon-btn" (click)="removeLine(i)"><app-icon name="close" [size]="14" /></button>
            </div>
          }

          @if (wPicking()) {
            <label>اسم الصنف أو الباركود</label>
            <div class="search-wrap">
              <app-icon name="search" [size]="16" />
              <input [ngModel]="wQuery()" (ngModelChange)="setWQuery($event)" placeholder="اكتب اسم الصنف أو امسح الباركود">
            </div>
            <div class="stack" style="gap:6px;margin-top:10px;max-height:240px;overflow:auto">
              @for (hit of wResults(); track hit.id) {
                <button class="btn ghost" style="justify-content:space-between" (click)="addLine(hit.id)">
                  <span>{{ hit.tradeName }}</span>
                  <span class="tiny muted">متاح {{ db.stockOf(hit.id) }} — {{ money(hit.sellPrice) }}</span>
                </button>
              } @empty {
                <p class="tiny muted">مفيش نتائج — جرّب اسم تاني أو امسح الباركود.</p>
              }
            </div>
          } @else {
            <button class="btn ghost sm" (click)="startPicking()"><app-icon name="plus" [size]="14" /> أضف صنف تاني</button>
          }

          @if (w.lines.length) {
            <label>سبب المرتجع</label>
            <input [ngModel]="w.reason" (ngModelChange)="setWReason($event)" placeholder="مثال: العميل رجع الشاش">
            <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px;font-weight:600">
              <input type="checkbox" style="width:auto" [ngModel]="!!w.test" (ngModelChange)="setWTest($event)">
              <span>أثر فحص — مرتجع تجريبي (مش بيتحسب في التقارير)</span>
            </label>
            <div class="tiny muted" style="margin-top:6px">
              كاش خارج: <b class="num">{{ money(walkInCash()) }}</b>
              @if (walkInHolding() > 0) { — محتاج مراجعة: <b class="num">{{ money(walkInHolding()) }}</b> (مش بيتدفع) }
            </div>
            <div class="row" style="gap:8px;margin-top:12px">
              <button class="btn" [disabled]="wSaving() || !w.reason.trim()" (click)="confirmWalkIn()">{{ wSaving() ? 'بيتسجل…' : 'تأكيد المرتجع' }}</button>
              <button class="btn ghost" (click)="closeWalkIn()">إلغاء</button>
            </div>
          }
        </div>
      </div>
    }
    @if (a4(); as h) {
      <app-a4-dialog [html]="h" title="فاتورة A4" (close)="a4.set(null)" />
    }
  `,
  styles: [`
    .search-wrap{display:flex;align-items:center;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:11px;padding:0 10px;color:#64748b;min-width:240px}
    .search-wrap input{border:none;background:transparent;padding:9px 0}
    .search-wrap input:focus{box-shadow:none}
    .date-field{display:flex;flex-direction:column;gap:3px}
    .date-field label{font-size:11px;color:#64748b;font-weight:700}
    .date-field input,.date-field select{width:auto;min-width:120px}
    .sum-bar{display:flex;gap:18px;flex-wrap:wrap;font-size:13px;color:#334155;background:#f1f7f6;border:1px solid #d9ece9;border-radius:11px;padding:8px 12px}
    .window-bar{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;font-size:12px;color:#64748b;background:#fbfbf5;border:1px dashed #e2e8f0;border-radius:10px;padding:6px 10px}
    .sum-bar b{color:#0f766e}
    td .icon-btn{width:30px;height:30px;margin-inline-start:4px}
    .totals{display:flex;flex-direction:column;gap:6px;margin-top:12px;padding:12px;background:#f8fafa;border-radius:12px}
    .ret-line{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px dashed #e8eef1}
    .ret-qty{width:70px;text-align:center}
    .pager{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-top:1px solid #eef2f4}
    .alert-err{background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:700}
    .danger-text{color:#b91c1c}
    .warn-text{color:#b45309}
  `],
})
export class InvoicesPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);
  private route = inject(ActivatedRoute);

  money = money;
  moneyShort = moneyShort;
  when = fmtDateTime;
  payLabel = paymentLabel;
  settings = this.db.settings;
  pageSize = 20;

  statusOptions = [
    { value: '', label: 'كل الحالات' },
    { value: 'completed', label: 'مكتملة' },
    { value: 'partial', label: 'مرتجع جزئي' },
    { value: 'returned', label: 'مرتجعة بالكامل' },
    { value: 'voided', label: 'ملغاة' },
  ];
  payOptions = [
    { value: '', label: 'كل طرق الدفع' },
    { value: 'cash', label: 'نقدي' },
    { value: 'card', label: 'بطاقة' },
    { value: 'wallet', label: 'محفظة' },
    { value: 'credit', label: 'آجل' },
  ];

  a4 = signal<string | null>(null);
  tab = signal<'sales' | 'returns'>('sales');
  voiding = signal(false);
  query = signal('');
  from = signal('');
  to = signal('');
  pay = signal('');
  status = signal('');
  page = signal(0);

  rQuery = signal('');
  rFrom = signal('');
  rTo = signal('');
  rPage = signal(0);

  readonly claims = signal<DraftClaim[]>([]);
  claimOf(invoiceId: string) { return this.claims().find(c => c.invoiceId === invoiceId); }

  constructor() {
    if (this.route.snapshot.data['tab'] === 'returns' && this.auth.can('returns')) this.tab.set('returns');
    if (this.auth.can('purchases')) {
      void this.db.insuranceRecords().then(r => this.claims.set(r.claims)).catch(() => undefined);
    }
  }

  detail = signal<Sale | null>(null);
  voidTarget = signal<Sale | null>(null);
  voidReason = signal('');
  returnSale = signal<Sale | null>(null);
  retQty = signal<Record<string, number>>({});
  reason = '';
  /** مرتجع تجريبي: مش بيتحسب في إجماليات التقارير */
  returnTest = false;

  private matchesQuery(s: Sale, q: string): boolean {
    const digits = q.replace(/[^0-9]/g, '');
    const invoiceDigits = s.invoiceNo.replace(/[^0-9]/g, '');
    return s.invoiceNo.toLowerCase().includes(q)
      || (digits.length >= 1 && invoiceDigits.includes(digits))
      || (s.customerName || '').toLowerCase().includes(q)
      || s.userName.toLowerCase().includes(q);
  }

  private inRange(iso: string, from: string, to: string): boolean {
    const t = Date.parse(iso);
    if (from && t < Date.parse(from + 'T00:00:00')) return false;
    if (to && t > Date.parse(to + 'T23:59:59')) return false;
    return true;
  }

  sales = computed(() => {
    const q = this.query().trim().toLowerCase();
    const from = this.from();
    const to = this.to();
    const pay = this.pay();
    const status = this.status();
    return [...this.db.sales()]
      .filter(s => {
        if (q && !this.matchesQuery(s, q)) return false;
        if (!this.inRange(s.createdAt, from, to)) return false;
        if (pay && s.payment !== pay) return false;
        if (status && s.status !== status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  salesTotal = computed(() => this.sales().reduce((a, s) => a + s.total, 0));
  salesReturned = computed(() => this.sales().reduce((a, s) => a + s.returnedTotal, 0));
  salesPages = computed(() => Math.max(1, Math.ceil(this.sales().length / this.pageSize)));
  pagedSales = computed(() => {
    const p = Math.min(this.page(), this.salesPages() - 1);
    return this.sales().slice(p * this.pageSize, p * this.pageSize + this.pageSize);
  });
  hasFilters = computed(() => !!(this.query().trim() || this.from() || this.to() || this.pay() || this.status()));
  emptySalesMsg = computed(() => this.hasFilters() ? 'مفيش فواتير مطابقة للبحث' : 'مفيش فواتير في الفترة دي');

  returns = computed(() => {
    const q = this.rQuery().trim().toLowerCase();
    const from = this.rFrom();
    const to = this.rTo();
    return [...this.db.returns()]
      .filter(r => {
        if (q && !(r.invoiceNo.toLowerCase().includes(q) || (r.reason || '').toLowerCase().includes(q) || r.userName.toLowerCase().includes(q))) return false;
        if (!this.inRange(r.createdAt, from, to)) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
  returnsTotal = computed(() => this.returns().reduce((a, r) => a + r.total, 0));
  returnPages = computed(() => Math.max(1, Math.ceil(this.returns().length / this.pageSize)));
  pagedReturns = computed(() => {
    const p = Math.min(this.rPage(), this.returnPages() - 1);
    return this.returns().slice(p * this.pageSize, p * this.pageSize + this.pageSize);
  });
  hasReturnFilters = computed(() => !!(this.rQuery().trim() || this.rFrom() || this.rTo()));
  emptyReturnsMsg = computed(() => this.hasReturnFilters() ? 'مفيش مرتجعات مطابقة للبحث' : 'مفيش مرتجعات في الفترة دي');

  totalQty(s: Sale) { return s.lines.reduce((a, l) => a + l.qty, 0); }
  lineNames(lines: Array<{ name: string; qty: number }>) { return lines.map(l => `${l.name} ×${l.qty}`).join('، '); }

  batchNo(batchId: string | null): string {
    if (!batchId) return '—';
    return this.db.batches().find(b => b.id === batchId)?.batchNo ?? '—';
  }

  batchExpiry(batchId: string | null): string {
    if (!batchId) return '—';
    const b = this.db.batches().find(x => x.id === batchId);
    return b ? fmtDate(b.expiry) : '—';
  }

  hasReturnable(s: Sale): boolean {
    return s.lines.some(l => this.db.returnableQty(s.id, l.itemId) > 0);
  }

  switchTab(t: 'sales' | 'returns') { this.tab.set(t); }

  setQuery(v: string) { this.query.set(v); this.page.set(0); }
  setFrom(v: string) { this.from.set(v); this.page.set(0); }
  setTo(v: string) { this.to.set(v); this.page.set(0); }
  setPay(v: string) { this.pay.set(v); this.page.set(0); }
  setStatus(v: string) { this.status.set(v); this.page.set(0); }
  loadingOlder = signal(false);

  /** ملاحظة إن الفواتير محمّلة لنافذة زمنية مش الكل */
  windowNote() {
    const from = this.db.loadedFromOf('invoices');
    return `الفواتير محمّلة من ${fmtDate(from)} لحد النهاردة — لو محتاج أقدم اضغط «اعرض الأقدم».`;
  }

  async loadOlder() {
    if (this.loadingOlder()) return;
    this.loadingOlder.set(true);
    try {
      const n = await this.db.loadOlder('invoices');
      this.toast.show(n ? `اتحمّل ${n} فاتورة أقدم` : 'مفيش فواتير أقدم', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.loadingOlder.set(false);
    }
  }

  clearFilters() { this.query.set(''); this.from.set(''); this.to.set(''); this.pay.set(''); this.status.set(''); this.page.set(0); }

  setRQuery(v: string) { this.rQuery.set(v); this.rPage.set(0); }
  setRFrom(v: string) { this.rFrom.set(v); this.rPage.set(0); }
  setRTo(v: string) { this.rTo.set(v); this.rPage.set(0); }
  clearReturnFilters() { this.rQuery.set(''); this.rFrom.set(''); this.rTo.set(''); this.rPage.set(0); }

  retGroups = computed<RetGroup[]>(() => {
    const s = this.returnSale();
    if (!s) return [];
    const map = new Map<string, RetGroup>();
    for (const l of s.lines) {
      const cur = map.get(l.itemId);
      if (cur) { cur.sold += l.qty; cur.available = Math.max(0, cur.sold - cur.returned); continue; }
      const returned = this.db.returnedQty(s.id, l.itemId);
      const item = this.db.item(l.itemId);
      map.set(l.itemId, {
        itemId: l.itemId,
        name: l.name,
        sold: l.qty,
        returned,
        available: Math.max(0, l.qty - returned),
        price: l.price,
        currentPrice: item ? item.sellPrice : undefined,
      });
    }
    return [...map.values()];
  });

  openVoid(s: Sale) {
    this.voidTarget.set(s);
    this.voidReason.set('');
  }

  async confirmVoid() {
    const s = this.voidTarget();
    const u = this.auth.user();
    if (!s || !u) return;
    if (!this.voidReason().trim()) { this.toast.show('اكتب سبب الإلغاء', 'err'); return; }
    if (this.voiding()) return;
    this.voiding.set(true);
    try {
      // الرسالة بتظهر بعد ما السيرفر يأكد الحفظ، مش قبله
      await this.db.voidSale(s.id, this.voidReason(), u.name, u.id);
      this.voidTarget.set(null);
      this.detail.set(null);
      this.toast.show(`اتلغت الفاتورة ${s.invoiceNo} ورجعت الكميات للمخزون`, 'ok');
    } catch (e) {
      this.toast.show(`مش اتلغت: ${(e as Error).message}`, 'err');
    } finally {
      this.voiding.set(false);
    }
  }

  async unvoid(s: Sale) {
    const u = this.auth.user();
    if (!u) return;
    if (this.voiding()) return;
    this.voiding.set(true);
    try {
      await this.db.unvoidSale(s.id, u.name, u.id);
      this.detail.set(null);
      this.toast.show(`رجعت الفاتورة ${s.invoiceNo} للحساب`, 'ok');
    } catch (e) {
      this.toast.show(`مش رجعت: ${(e as Error).message}`, 'err');
    } finally {
      this.voiding.set(false);
    }
  }

  startReturn(s: Sale) {
    this.detail.set(null);
    this.retQty.set({});
    this.reason = '';
    this.returnTest = false;
    this.returnSale.set(s);
  }

  setRetQty(itemId: string, v: number) {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    this.retQty.set({ ...this.retQty(), [itemId]: n });
  }

  retError = computed(() => {
    for (const g of this.retGroups()) {
      const q = this.retQty()[g.itemId] || 0;
      if (q > g.available) {
        return `«${g.name}»: الكمية المتاحة للمرتجع ${g.available} فقط — اتباع ${g.sold} واترجع ${g.returned}`;
      }
    }
    return '';
  });

  hasReturnQuantity() { return this.retGroups().some(g => (this.retQty()[g.itemId] || 0) > 0); }

  returnTotal(): number {
    const s = this.returnSale();
    if (!s) return 0;
    return this.retGroups().reduce((a, g) => a + this.db.refundForLine(s, g.itemId, g.returned, Math.min(this.retQty()[g.itemId] || 0, g.available)), 0);
  }

  async confirmReturn() {
    const s = this.returnSale();
    const u = this.auth.user();
    if (!s || !u) return;
    if (this.retError()) { this.toast.show(this.retError(), 'err'); return; }
    const lines = this.retGroups()
      .map(g => ({ itemId: g.itemId, qty: Math.min(this.retQty()[g.itemId] || 0, g.available) }))
      .filter(l => l.qty > 0);
    if (!lines.length) { this.toast.show('اكتب الكمية المرتجعة الأول', 'err'); return; }
    try {
      await this.db.createReturn(s.id, lines, this.reason, u.name, {
        userId: u.id,
        shiftId: this.db.myOpenShift(u.id)?.id,
        refundMethod: s.payment === 'credit' ? 'none' : 'cash',
        test: this.returnTest,
      });
      const wasTest = this.returnTest;
      this.returnSale.set(null);
      this.returnTest = false;
      this.toast.show(wasTest ? 'اتسجل المرتجع كأثر فحص — مش داخل في التقارير' : 'تم تسجيل المرتجع وإرجاع الكمية للمخزون', 'ok');
      this.switchTab('returns');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  heldChoices = signal<Record<string, string>>({});
  holdingBusy = signal(false);
  heldLines = computed(() => {
    const out: HeldLine[] = [];
    for (const r of this.db.returns()) {
      r.lines.forEach((l, i) => {
        if (!l.holding) return;
        out.push({ returnId: r.id, index: i, itemId: l.itemId, name: l.name, qty: l.qty, value: l.total ?? 0, reason: r.reason, batchId: this.heldChoices()[`${r.id}:${i}`] ?? '' });
      });
    }
    return out;
  });
  setHeldBatch(returnId: string, index: number, batchId: string) {
    this.heldChoices.update(map => ({ ...map, [`${returnId}:${index}`]: batchId }));
  }
  async acceptHolding(h: HeldLine) {
    const u = this.auth.user();
    if (!u || !h.batchId || this.holdingBusy()) return;
    this.holdingBusy.set(true);
    try {
      await this.db.resolveHolding(h.returnId, h.index, { action: 'stock', batchId: h.batchId }, u.name, u.id);
      this.toast.show('السطر دخل المخزون على التشغيلة المختارة', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.holdingBusy.set(false);
    }
  }
  async rejectHolding(h: HeldLine) {
    const u = this.auth.user();
    if (!u || this.holdingBusy()) return;
    this.holdingBusy.set(true);
    try {
      await this.db.resolveHolding(h.returnId, h.index, { action: 'reject' }, u.name, u.id);
      this.toast.show('اتسجل إن السطر ما دخلش المخزون', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.holdingBusy.set(false);
    }
  }

  walkIn = signal<{ requestId: string; lines: Array<{ itemId: string; qty: number; refund: number; batchId: string }>; reason: string; test?: boolean } | null>(null);
  wQuery = signal('');
  wPicking = signal(true);
  wSaving = signal(false);
  wResults = computed(() => {
    const q = this.wQuery().trim().toLowerCase();
    if (!q) return [];
    return this.db.items().filter(i => i.active && (((i.tradeName || '').toLowerCase().includes(q)) || (i.barcode || '').includes(q))).slice(0, 8);
  });
  walkInCash = computed(() => round2((this.walkIn()?.lines ?? []).filter(l => !!l.batchId).reduce((a, l) => a + l.refund, 0)));
  walkInHolding = computed(() => round2((this.walkIn()?.lines ?? []).filter(l => !l.batchId).reduce((a, l) => a + l.refund, 0)));
  lineName(itemId: string) { return this.db.item(itemId)?.tradeName ?? 'الصنف'; }
  batchesOf(itemId: string) { return this.db.batchesOf(itemId).filter(b => b.qty > 0); }
  openWalkIn() {
    this.wQuery.set(''); this.wPicking.set(true);
    this.walkIn.set({ requestId: uid('retreq-'), lines: [], reason: '' });
  }
  closeWalkIn() { if (this.wSaving()) return; this.walkIn.set(null); }
  setWQuery(v: string) { this.wQuery.set(v); }
  startPicking() { this.wQuery.set(''); this.wPicking.set(true); }
  addLine(itemId: string) {
    const w = this.walkIn(); if (!w) return;
    if (w.lines.some(l => l.itemId === itemId)) { this.toast.show('الصنف ده مضاف بالفعل', 'err'); return; }
    const it = this.db.item(itemId);
    const price = it ? it.sellPrice : 0;
    const batchId = this.batchesOf(itemId)[0]?.id ?? '';
    this.walkIn.set({ ...w, lines: [...w.lines, { itemId, qty: 1, refund: round2(price), batchId }] });
    this.wQuery.set(''); this.wPicking.set(false);
  }
  setLineQty(index: number, value: number) {
    const w = this.walkIn(); if (!w) return;
    const qty = Math.max(0, Math.floor(Number(value) || 0));
    const it = this.db.item(w.lines[index].itemId);
    const unit = it ? it.sellPrice : 0;
    const lines = w.lines.map((l, i) => i === index ? { ...l, qty, refund: round2(unit * qty) } : l);
    this.walkIn.set({ ...w, lines });
  }
  setLineBatch(index: number, batchId: string) {
    const w = this.walkIn(); if (!w) return;
    const lines = w.lines.map((l, i) => i === index ? { ...l, batchId } : l);
    this.walkIn.set({ ...w, lines });
  }
  removeLine(index: number) {
    const w = this.walkIn(); if (!w) return;
    const lines = w.lines.filter((_, i) => i !== index);
    this.walkIn.set({ ...w, lines });
    if (!lines.length) this.wPicking.set(true);
  }
  setWReason(v: string) { const w = this.walkIn(); if (!w) return; this.walkIn.set({ ...w, reason: v }); }
  testBusy = signal<string>('');
  /** تعليم/إلغاء أثر فحص — للمدير بس، وكل تعليم بيتسجل في السجل */
  async toggleTest(kind: 'return' | 'stocktake', id: string, test: boolean) {
    const u = this.auth.user();
    if (!u || this.testBusy()) return;
    this.testBusy.set(id);
    try {
      await this.db.markTestEffect({ kind, id, test, userName: u.name, userId: u.id });
      this.toast.show(test ? 'اتعلّم كأثر فحص — اتسجل في السجل' : 'اتشال تعليم أثر الفحص — اتسجل في السجل', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.testBusy.set('');
    }
  }

  setWTest(v: boolean) { const w = this.walkIn(); if (!w) return; this.walkIn.set({ ...w, test: !!v }); }
  async confirmWalkIn() {
    const w = this.walkIn(); const u = this.auth.user();
    if (!w || !u || !w.lines.length || this.wSaving()) return;
    this.wSaving.set(true);
    try {
      const doc = await this.db.returnWithoutInvoice({
        requestId: w.requestId,
        lines: w.lines.map(l => ({ itemId: l.itemId, qty: l.qty, batchId: l.batchId || undefined, refund: l.refund })),
        reason: w.reason,
        userName: u.name,
        userId: u.id,
        shiftId: this.db.myOpenShift(u.id)?.id,
        refundMethod: 'cash',
        test: !!w.test,
      });
      this.toast.show(doc.holdingTotal
        ? 'اتسجل في منطقة المراجعة — المخزون ما اتغيرش والفلوس ما اتدفعتش'
        : `اتسجل المرتجع — كاش خارج ${money(doc.total)}`, 'ok');
      this.walkIn.set(null);
      this.switchTab('returns');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.wSaving.set(false);
    }
  }

  print() { window.print(); }

  /** فاتورة رسمية على ورقة A4 — معاينة الأول وبعدين طباعة */
  openA4(s: Sale) { this.a4.set(invoiceA4Html(s, this.settings())); }

  exportCsv() {
    const rows: (string | number)[][] = [
      ['الفاتورة', 'التاريخ', 'العميل', 'الكاشير', 'طريقة الدفع', 'الإجمالي', 'المرتجع', 'الحالة'],
      ...this.sales().map(s => [s.invoiceNo, fmtDate(s.createdAt), s.customerName || '', s.userName, paymentLabel(s.payment), s.total, s.returnedTotal, s.status]),
    ];
    downloadCsv('الفواتير.csv', rows);
  }
}
