import { Component, computed, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { DiscountMode, discountLimit, quoteDiscounts } from '../core/discounts';
import { CartLine, Customer, Item, PayLine, PaymentMethod, Sale } from '../core/models';
import { money, moneyShort, round2 } from '../core/util';
import { parseGs1, matchByGs1 } from '../core/datamatrix';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { ReceiptView } from '../shared/receipt';
import { A4Dialog, invoiceA4Html } from '../shared/a4';
import { Toast } from '../core/toast';
import { displayCount, stockTablets, tabletPriceCents } from '../core/tablet-rehearsal';

@Component({
  selector: 'app-pos',
  imports: [FormsModule, RouterLink, Icon, ReceiptView, A4Dialog, Picker],
  template: `
    <div class="pos">
      @if (!myShift()) {
        <div class="notice no-print" style="flex:1 1 100%;margin:0">
          مفيش وردية مفتوحة على حسابك — البيع هيتم بس الدرج مش هيتحسب في التقفيل.
          <a routerLink="/shifts" style="font-weight:800;text-decoration:underline">افتح وردية</a>
        </div>
      }
      <section class="products card">
        <div class="pos-search">
          <div class="search-wrap">
            <app-icon name="search" [size]="18" />
            <input #searchInput
              [(ngModel)]="query"
              (keydown.enter)="onEnter()"
              placeholder="امسح الباركود أو اكتب اسم الصنف"
              autocomplete="off"
              inputmode="search">
            <button class="cam-btn" type="button" (click)="openScan()" [disabled]="camBusy()" aria-label="قراءة الباركود بالكاميرا" title="قراءة الباركود بالكاميرا">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3.2"/></svg>
            </button>
            @if (query()) {
              <button class="icon-btn" (click)="query.set('')" aria-label="مسح"><app-icon name="close" [size]="15" /></button>
            }
          </div>
          <div class="cats">
            <button class="chip" [class.active]="!favoritesOnly() && cat() === ''" (click)="cat.set(''); favoritesOnly.set(false)">الكل</button>
            <button class="chip" [class.active]="favoritesOnly()" (click)="cat.set(''); favoritesOnly.set(true)">المفضلة</button>
            @for (c of categories(); track c) {
              <button class="chip" [class.active]="cat() === c" (click)="cat.set(c); favoritesOnly.set(false)">{{ c }}</button>
            }
          </div>
        </div>

        @if (bcItem(); as bci) {
          <div class="overlay" (click)="bcItem.set(null)">
            <div class="modal narrow bc-modal" (click)="$event.stopPropagation()">
              <div class="modal-head">
                <h3>{{ bci.tradeName }}</h3>
                <button class="icon-btn" (click)="bcItem.set(null)" aria-label="إغلاق"><app-icon name="close" [size]="16" /></button>
              </div>
              <div class="modal-body">
                @if (bci.barcode) {
                  <div class="bc-box">
                    <svg [attr.viewBox]="'0 0 ' + bcView().w + ' 70'" preserveAspectRatio="xMidYMid meet" role="img" [attr.aria-label]="'باركود ' + bci.barcode">
                      <rect [attr.x]="0" [attr.y]="0" [attr.width]="bcView().w" [attr.height]="70" fill="#fff" />
                      <path [attr.d]="bcView().d" fill="#0b1416" />
                    </svg>
                    <div class="bc-num num">{{ bci.barcode }}</div>
                  </div>
                  <p class="tiny muted" style="margin:8px 0 0">صوّر الشاشة أو امسحها بكاميرا جهاز تاني لتجربة القارئ.</p>
                } @else {
                  <p class="small">الصنف ده مش متسجل له باركود.</p>
                }
              </div>
              <div class="modal-foot">
                <button class="btn ghost" (click)="bcItem.set(null)">إغلاق</button>
              </div>
            </div>
          </div>
        }
        @if (camOpen()) {
          <div class="cam-overlay" (click)="closeScan()">
            <div class="cam-box" (click)="$event.stopPropagation()">
              <div class="cam-head">
                <span>وجّه الكاميرا ناحية الباركود</span>
                <button class="icon-btn" type="button" (click)="closeScan()" aria-label="إغلاق"><app-icon name="close" [size]="16" /></button>
              </div>
              <div class="cam-stage">
                <video #camVideo playsinline muted autoplay></video>
                <div class="cam-frame"></div>
                @if (camBusy() && !camError()) { <div class="cam-note">بيقرا…</div> }
              </div>
              @if (camError()) {
                <div class="cam-err">{{ camError() }}</div>
              } @else {
                <div class="cam-hint">باركود الأدوية العادي أو كود GS1 DataMatrix</div>
              }
            </div>
          </div>
        }
        <div class="prod-grid">
          @for (i of results(); track i.id) {
            <div class="prod-wrap">
            <button class="prod" [disabled]="sellable(i.id) <= 0 || !auth.can('sell')" (click)="add(i)">
              <div class="prod-top">
                <span class="prod-name">{{ i.tradeName }} @if (i.favorite) { <span aria-label="مفضلة">★</span> }</span>
                @if (sellable(i.id) <= 0) {
                  <span class="badge danger">منتهي الصلاحية</span>
                } @else {
                  <span class="badge" [class.warn]="sellable(i.id) <= i.minStock">{{ sellable(i.id) }} متاح</span>
                }
              </div>
              <div class="tiny muted ellipsis">{{ i.scientificName }}</div>
              @if (tabletLine(i.id); as tl) {
                <div class="tiny muted" style="line-height:1.5">{{ tl }}</div>
              }
              <div class="row between" style="margin-top:auto">
                <span class="prod-price num">{{ moneyShort(i.sellPrice) }}</span>
                <span class="tiny muted">{{ i.unit }}</span>
              </div>
            </button>
            @if (i.barcode) {
              <button class="prod-bc" type="button" (click)="showBarcode(i.id)" [attr.aria-label]="'باركود ' + i.tradeName" title="عرض الباركود">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 5v14M8 5v14M12 5v9M16 5v14M20 5v9"/></svg>
              </button>
            }
            </div>
          } @empty {
            <div class="empty" style="grid-column:1/-1">
              <span class="big">🔍</span>
              {{ favoritesOnly() && !query() ? 'مفيش أصناف في المفضلة. تقدر تضيفها من شاشة الأصناف.' : 'مفيش صنف بالاسم أو الباركود ده' }}
            </div>
          }
        </div>
      </section>

      <aside class="cart card" [class.open]="cartOpen()">
        <div class="card-head">
          <h3>السلة <span class="badge brand">{{ count() }}</span></h3>
          <div class="row" style="gap:6px">
            @if (cart().length) {
              <button class="btn ghost xs" (click)="clear()">تفريغ</button>
            }
            <button class="icon-btn close-m" (click)="cartOpen.set(false)" aria-label="إغلاق"><app-icon name="close" [size]="16" /></button>
          </div>
        </div>

        <div class="cart-lines">
          @for (l of cart(); track l.itemId) {
            <div class="cart-line">
              <div class="grow">
                <div class="small" style="font-weight:700">{{ nameOf(l.itemId) }}</div>
                <div class="tiny muted num">{{ priceFmt(l.price) }} × {{ l.qty }} {{ unitLabel(l) }} = {{ priceFmt(l.price * l.qty) }}</div>
                @if (itemOf(l.itemId)?.controlled) { <span class="badge danger">دواء مراقب — جدول</span> }
                @else if (itemOf(l.itemId)?.prescriptionRequired) { <span class="badge warn">يتطلب روشتة</span> }
                @if (roundNote(l); as rn) { <div class="tiny muted">{{ rn }}</div> }
              </div>
              @if (unitsOf(l.itemId) > 1) {
                <button class="btn ghost xs unit-toggle" (click)="toggleUnit(l.itemId)"
                  [title]="'تبديل البيع بين ' + unitOf(l.itemId) + ' و' + smallUnitOf(l.itemId)">
                  {{ l.unit === 'unit' ? smallUnitOf(l.itemId) : unitOf(l.itemId) }}
                </button>
              }
              <div class="qty">
                <button class="icon-btn" (click)="dec(l.itemId)" aria-label="تقليل"><app-icon name="minus" [size]="14" /></button>
                <input class="qty-input num" type="number" min="1" [ngModel]="l.qty" (ngModelChange)="setQty(l.itemId, $event)">
                <button class="icon-btn" (click)="inc(l.itemId)" aria-label="زيادة"><app-icon name="plus" [size]="14" /></button>
              </div>
              <button class="icon-btn" style="color:#0f766e" (click)="showBarcode(l.itemId)" aria-label="عرض الباركود" title="عرض الباركود (للمسح من جهاز تاني)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 5v14M8 5v14M12 5v9M16 5v14M20 5v9"/></svg>
              </button>
              <button class="icon-btn" style="color:#b91c1c" (click)="remove(l.itemId)" aria-label="حذف"><app-icon name="trash" [size]="15" /></button>
            </div>
            <label class="row between tiny" style="margin:0 0 8px">
              <span>خصم الصنف (%)</span>
              <input class="disc-input num" type="number" min="0" max="100" step="0.01"
                [attr.aria-label]="'خصم الصنف ' + nameOf(l.itemId) + ' بالنسبة المئوية'"
                [ngModel]="l.discount" (ngModelChange)="setLineDiscount(l.itemId, $event)">
            </label>
          } @empty {
            <div class="empty">
              <span class="big">🛒</span>
              ابدأ بمسح باركود أو اختيار صنف
            </div>
          }
        </div>

        <div class="cart-foot">
          <div class="row between small">
            <span class="muted">الإجمالي قبل الخصم</span>
            <span class="num">{{ money(subtotal()) }}</span>
          </div>
          <div class="row between wrap small" style="margin-top:6px">
            <label for="invoice-discount">خصم الفاتورة بعد خصم الأصناف</label>
            <div class="row">
              <div class="disc-mode">
                <button type="button" [class.on]="discountMode() === 'amount'" (click)="setDiscountMode('amount')">ج.م</button>
                <button type="button" [class.on]="discountMode() === 'percent'" (click)="setDiscountMode('percent')">٪</button>
              </div>
              <input id="invoice-discount" class="disc-input num" type="number" min="0" step="0.01"
                [ngModel]="discount()" (ngModelChange)="discount.set(+$event || 0)">
            </div>
          </div>
          @if (discountQuote().discount) {
            <div class="row between small"><span>إجمالي الخصم</span><b>{{ money(discountQuote().discount) }}</b></div>
          }
          @if (aboveLimit()) {
            <div class="notice" role="status">الخصم أكبر من {{ limit() }}٪.
              البيع بالخصم ده يحتاج بيانات دخول مدير الصيدلية.
            </div>
          }
          <div class="row between total-row">
            <span>الإجمالي</span>
            <span class="num">{{ money(total()) }}</span>
          </div>

          <div class="pay-tabs">
            @for (p of payments; track p.v) {
              <button [class.active]="payment() === p.v && !split()" (click)="setMethod(p.v)">{{ p.t }}</button>
            }
          </div>
          <button class="btn ghost xs block" style="margin-top:6px" (click)="toggleSplit()">
            {{ split() ? 'رجوع لطريقة واحدة' : 'دفع مقسم — أكتر من طريقة' }}
          </button>

          @if (split()) {
            <div class="split-box">
              @for (r of rows(); track $index; let i = $index) {
                <div class="row" style="gap:6px;margin-top:6px">
                  <div style="width:104px"><app-picker [options]="methodOptions" [value]="r.method" (valueChange)="setRowMethod(i, $event)" placeholder="الدفع…" /></div>
                  <input class="num grow" type="number" min="0" [ngModel]="r.amount" (ngModelChange)="setRowAmount(i, $event)">
                  <button class="icon-btn" (click)="removeRow(i)" aria-label="حذف"><app-icon name="trash" [size]="14" /></button>
                </div>
              }
              <div class="row" style="gap:6px;margin-top:6px">
                <button class="btn ghost xs grow" (click)="addRow()"><app-icon name="plus" [size]="14" /> طريقة تانية</button>
                <button class="btn ghost xs" (click)="fillRemaining()">كمّل المتبقي</button>
              </div>
              <div class="row between small" style="margin-top:8px">
                <span class="muted">المدفوع</span><b class="num">{{ money(tendered()) }}</b>
              </div>
            </div>
          }

          @if (payment() === 'cash' && !split()) {
            <div class="row" style="margin-top:8px;gap:8px">
              <div class="field grow">
                <label class="tiny">المدفوع</label>
                <input class="num" type="number" min="0" [ngModel]="paid()" (ngModelChange)="paid.set(+$event || 0)">
              </div>
              <div class="field" style="width:110px">
                <label class="tiny">الباقي</label>
                <div class="change num">{{ money(change()) }}</div>
              </div>
            </div>
            <div class="quick-cash">
              @for (v of quickCash(); track v) {
                <button class="btn ghost xs" (click)="paid.set(v)">{{ v }}</button>
              }
            </div>
          }

          <div class="customer-box">
            @if (selectedCustomer(); as c) {
              <div class="cust-chip">
                <div class="grow">
                  <div class="small" style="font-weight:700">{{ c.name }}</div>
                  <div class="tiny muted num">{{ c.phone || 'بدون رقم' }} — عليه {{ moneyShort(balanceOf(c.id)) }}</div>
                </div>
                <button class="icon-btn" (click)="clearCustomer()" aria-label="تغيير العميل"><app-icon name="close" [size]="14" /></button>
              </div>
            } @else {
              <div class="cust-search">
                <app-icon name="users" [size]="16" />
                <input [ngModel]="customerQuery()" (ngModelChange)="customerQuery.set($event)"
                  placeholder="ابحث عن عميل بالاسم أو التليفون (للآجل)">
              </div>
              @if (customerQuery().trim()) {
                <div class="cust-list">
                  @for (c of customerResults(); track c.id) {
                    <button class="cust-item" (click)="pickCustomer(c)">
                      <span>{{ c.name }}</span>
                      <span class="tiny muted num">{{ c.phone }} — {{ moneyShort(balanceOf(c.id)) }}</span>
                    </button>
                  }
                  <button class="cust-item new" (click)="createCustomer()">
                    <app-icon name="plus" [size]="14" /> إضافة عميل جديد «{{ customerQuery().trim() }}»
                  </button>
                </div>
              }
            }
          </div>

          @if (payment() === 'credit' && !split()) {
            <div class="field" style="margin-top:8px">
              <label class="tiny">مدفوع مقدماً (اختياري)</label>
              <input class="num" type="number" min="0" [ngModel]="advance()" (ngModelChange)="advance.set(+$event || 0)">
            </div>
          }
          @if (dueOnCustomer() > 0) {
            <div class="row between small" style="margin-top:8px">
              <span class="muted">هيتسجل آجل على العميل</span>
              <b class="num">{{ money(dueOnCustomer()) }}</b>
            </div>
          }

          @if (needsPrescription()) {
            <div class="notice" role="status">
              @if (hasControlled()) { السلة فيها دواء مراقب (جدول) — لازم تسجيل روشتة وسجل صرف. }
              @else { السلة فيها صنف يتطلب تسجيل روشتة. }
              @if (!auth.can('purchases')) { الصرف متاح للمدير أو الصيدلي فقط. }
              @else { الديمو: استخدم أسماء وهمية فقط. }
            </div>
            @if (auth.can('purchases')) {
              <label class="field">اسم المريض <input maxlength="100" [(ngModel)]="rx.patientName" autocomplete="off"></label>
              <label class="field">اسم الطبيب <input maxlength="100" [(ngModel)]="rx.prescriberName" autocomplete="off"></label>
              <label class="field">رقم الروشتة <input maxlength="100" [(ngModel)]="rx.prescriptionRef" autocomplete="off"></label>
            }
          }
          @if (!auth.can('sell')) {
            <div class="notice">حساب العرض التجريبي للقراءة فقط — مش مسموح بالبيع.</div>
          }
          <button class="btn block" style="margin-top:10px;padding:13px" [disabled]="!cart().length || !auth.can('sell') || saving() || (needsPrescription() && !auth.can('purchases'))" (click)="checkout()">
            @if (saving()) { <span class="spin"></span> } @else {
              <app-icon name="check" [size]="18" /> إتمام البيع — {{ money(total()) }}
            }
          </button>
        </div>
      </aside>

      <button class="cart-fab no-print" (click)="cartOpen.set(true)">
        <span>السلة ({{ count() }})</span>
        <b class="num">{{ money(total()) }}</b>
      </button>
    </div>

    @if (approvalOpen()) {
      <div class="overlay">
        <form class="modal narrow" (ngSubmit)="checkout(managerName.value, managerPassword.value); managerPassword.value = ''">
          <div class="modal-head"><h3>اعتماد خصم {{ money(discountQuote().discount) }}</h3></div>
          <div class="modal-body stack">
            <div class="field"><label for="manager-name">اسم مستخدم المدير</label><input #managerName id="manager-name" required autocomplete="off"></div>
            <div class="field"><label for="manager-password">كلمة مرور المدير</label><input #managerPassword id="manager-password" type="password" required autocomplete="off"></div>
            <div class="tiny muted">الاعتماد للفاتورة دي بس. جلسة الكاشير هتفضل مفتوحة.</div>
            <p class="tiny muted">حساب المدير في الديمو عام، فالحد هنا للعرض. قبل تسليم التركيب الحقيقي لازم تتغير كلمات مرور حسابات المدير والكاشير وتفضل سرّية.</p>
          </div>
          <div class="modal-foot">
            <button class="btn" type="submit" [disabled]="saving()">اعتماد وإتمام البيع</button>
            <button class="btn ghost" type="button" (click)="approvalOpen.set(false)" [disabled]="saving()">إلغاء</button>
          </div>
        </form>
      </div>
    }

    @if (lastSale()) {
      <div class="overlay" (click)="closeReceipt()">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>تمت عملية البيع ✅</h3>
            <button class="icon-btn" (click)="closeReceipt()"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <app-receipt [sale]="lastSale()!" [settings]="settings()" />
          </div>
          <div class="modal-foot no-print">
            <button class="btn" (click)="print()"><app-icon name="print" [size]="16" /> طباعة الإيصال</button>
            <button class="btn ghost" (click)="openA4(lastSale()!)"><app-icon name="print" [size]="16" /> فاتورة A4</button>
            <button class="btn ghost" (click)="closeReceipt()">فاتورة جديدة</button>
          </div>
        </div>
      </div>
    }

    @if (a4(); as h) {
      <app-a4-dialog [html]="h" title="فاتورة A4" (close)="a4.set(null)" />
    }
  `,
  styles: [`
    .disc-mode{display:inline-flex;border:1px solid var(--border);border-radius:9px;overflow:hidden}
    .disc-mode button{border:none;background:#fff;padding:7px 9px;font-size:12px;font-weight:700;color:#64748b;cursor:pointer}
    .disc-mode button.on{background:#0f766e;color:#fff}
    .pos{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;width:100%}
    .pos .products{flex:1 1 520px}
    .pos .cart{flex:0 0 360px}
    .pos>*{min-width:0}
    .products{padding:14px;min-height:70vh;min-width:0;overflow:hidden;max-width:100%}
    .pos-search{display:flex;flex-direction:column;gap:10px;margin-bottom:14px}
    .search-wrap{display:flex;align-items:center;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:12px;padding:0 12px;color:#64748b}
    .search-wrap input{border:none;background:transparent;padding:12px 0;font-size:15px}
    .search-wrap input:focus{box-shadow:none}
    .cats{display:flex;flex-wrap:wrap;gap:6px;overflow:visible;padding-bottom:2px}
    .chip{border:1px solid #e2e8f0;background:#fff;border-radius:999px;padding:5px 11px;font-size:12px;font-weight:600;color:#475569;cursor:pointer;white-space:nowrap}
    .chip.active{background:#0f766e;border-color:#0f766e;color:#fff}
    .prod-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;min-width:0}
    .prod{display:flex;flex-direction:column;gap:4px;text-align:right;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:11px 12px;cursor:pointer;min-height:104px;font-family:inherit;transition:border-color .15s,transform .05s;min-width:0;overflow:hidden}
    .prod:hover:not(:disabled){border-color:#14b8a6;box-shadow:0 6px 18px -12px rgba(15,118,110,.5)}
    .prod:active:not(:disabled){transform:scale(.99)}
    .prod:disabled{opacity:.55;cursor:not-allowed}
    .prod-top{display:flex;justify-content:space-between;gap:6px;align-items:flex-start;min-width:0}
    .prod-name{font-size:13px;font-weight:700;line-height:1.35;min-width:0;overflow-wrap:anywhere}
    .prod-price{font-size:15px;font-weight:800;color:#0f766e}
    .ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cart{position:sticky;top:78px;display:flex;flex-direction:column;max-height:calc(100vh - 96px);min-width:0}
    .cart-lines{overflow:auto;flex:1;padding:6px 12px;min-height:120px}
    .cart-line{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px dashed #e8eef1}
    .cart-line:last-child{border-bottom:none}
    .qty{display:flex;align-items:center;gap:4px}
    .qty .icon-btn{width:28px;height:28px}
    .qty-input{width:44px;text-align:center;padding:4px 2px;font-weight:700}
    .cart-foot{border-top:1px solid #e2e8f0;padding:12px}
    .disc-input{width:110px;text-align:center;padding:6px 8px}
    .total-row{font-size:19px;font-weight:800;margin-top:8px;padding-top:8px;border-top:1px dashed #e2e8f0}
    .pay-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px}
    .pay-tabs button{display:flex;align-items:center;justify-content:center;gap:5px;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:8px 4px;font-size:12.5px;font-weight:700;color:#475569;cursor:pointer;font-family:inherit}
    .pay-tabs button.active{background:#e6f5f3;border-color:#14b8a6;color:#0b5f59}
    .change{background:#f8fafa;border:1px solid #e2e8f0;border-radius:10px;padding:10px 8px;text-align:center;font-weight:800;font-size:13px}
    .quick-cash{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
    .customer-box{position:relative;margin-top:8px}
    .cust-search{display:flex;align-items:center;gap:6px;border:1px solid #e2e8f0;border-radius:10px;padding:0 10px;color:#64748b;background:#f8fafa}
    .cust-search input{border:none;background:transparent;padding:9px 0;font-size:13px}
    .cust-search input:focus{box-shadow:none}
    .prod-wrap{position:relative;min-width:0;display:flex}
    .prod-wrap .prod{flex:1}
    .prod-bc{position:absolute;top:6px;left:6px;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border:1px solid #e2e8f0;background:#fff;color:#0f766e;border-radius:7px;cursor:pointer;padding:0}
    .prod-bc:hover{background:#e6f5f3;border-color:#14b8a6}
    .bc-modal{max-width:420px}
    .bc-box{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px}
    .bc-box svg{display:block;width:100%;height:96px}
    .bc-num{text-align:center;font-size:13px;letter-spacing:2px;margin-top:6px;color:#0f172a}
    .cam-btn{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;flex:0 0 auto;border:none;border-radius:9px;background:#0f766e;color:#fff;cursor:pointer}
    .cam-btn:disabled{opacity:.5}
    .cam-overlay{position:fixed;inset:0;z-index:80;background:rgba(8,20,20,.72);display:flex;align-items:center;justify-content:center;padding:12px}
    .cam-box{width:100%;max-width:420px;background:#0b1416;border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.4)}
    .cam-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;color:#e2e8f0;font-size:13px;font-weight:700}
    .cam-head .icon-btn{color:#e2e8f0}
    .cam-stage{position:relative;background:#000;aspect-ratio:4/3;overflow:hidden}
    .cam-stage video{width:100%;height:100%;object-fit:cover;display:block}
    .cam-frame{position:absolute;left:8%;right:8%;top:26%;bottom:26%;border:2px solid rgba(20,184,166,.95);border-radius:12px;box-shadow:0 0 0 2000px rgba(0,0,0,.28)}
    .cam-note{position:absolute;bottom:8px;left:0;right:0;text-align:center;color:#99f6e4;font-size:11.5px}
    .cam-hint{padding:9px 12px;color:#94a3b8;font-size:11.5px;text-align:center}
    .cam-err{padding:10px 12px;color:#fecaca;background:#450a0a;font-size:12.5px;line-height:1.6}
    .cust-list{position:absolute;inset-inline:0;top:calc(100% + 4px);background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 28px -12px rgba(15,23,42,.35);z-index:20;max-height:220px;overflow:auto}
    .cust-item{display:flex;flex-direction:column;gap:2px;width:100%;text-align:right;background:#fff;border:none;border-bottom:1px solid #f1f5f9;padding:9px 12px;font-family:inherit;font-size:13px;cursor:pointer}
    .cust-item:hover{background:#f0fbf9}
    .cust-item.new{color:#0f766e;font-weight:700;border-bottom:none;flex-direction:row;align-items:center;gap:6px}
    .cust-chip{display:flex;align-items:center;gap:8px;background:#e6f5f3;border:1px solid #bfe6e2;border-radius:12px;padding:8px 10px}
    .notice{background:#fef3c7;color:#92400e;border:1px solid #fde68a;border-radius:10px;padding:8px 10px;font-size:12.5px;margin-top:8px}
    .cart-fab{display:none}
    .close-m{display:none}
    @media(max-width:1100px){
      .pos .products{flex:1 1 100%}
      .cart{position:fixed;inset:0;z-index:70;border-radius:0;max-height:100vh;margin:0;transform:translateY(102%);transition:transform .22s ease}
      .cart.open{transform:none}
      .close-m{display:inline-flex}
      .cart-fab{display:flex;position:fixed;bottom:74px;inset-inline:12px;z-index:45;align-items:center;justify-content:space-between;background:#0f766e;color:#fff;border:none;border-radius:14px;padding:12px 16px;font-weight:800;font-family:inherit;font-size:14px;box-shadow:0 12px 26px -10px rgba(15,118,110,.9)}
    }
    @media(max-width:560px){.prod-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.prod{min-height:98px;padding:9px 10px}.prod-name{font-size:12px;line-height:1.3}.prod-price{font-size:13.5px}}
  `],
})
export class PosPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('camVideo') camVideo?: ElementRef<HTMLVideoElement>;

  bcItem = signal<Item | null>(null);

  showBarcode(itemId: string) {
    const it = this.db.item(itemId);
    if (it) this.bcItem.set(it);
  }

  /** باركود EAN-13 كـ SVG (عشان يتقرأ من الشاشة بجهاز تاني) */
  bcView = computed(() => {
    const code = (this.bcItem()?.barcode ?? '').replace(/\D/g, '');
    if (code.length !== 13) return { w: 95, d: '' };
    const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
    const G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
    const R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
    const PAR = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
    const dg = code.split('').map(Number);
    let bits = '101';
    const par = PAR[dg[0]];
    for (let i = 0; i < 6; i++) bits += (par[i] === 'L' ? L : G)[dg[i + 1]];
    bits += '01010';
    for (let i = 7; i < 13; i++) bits += R[dg[i]];
    bits += '101';
    let d = '';
    let x = 0;
    while (x < bits.length) {
      if (bits[x] !== '1') { x++; continue; }
      let run = 1;
      while (x + run < bits.length && bits[x + run] === '1') run++;
      d += `M${x} 0h${run}v60h-${run}z`;
      x += run;
    }
    return { w: bits.length, d };
  });

  camOpen = signal(false);
  camBusy = signal(false);
  camError = signal('');
  private camStream: MediaStream | null = null;
  private camTimer: number | null = null;
  private camControls: { stop: () => void } | null = null;
  private camDone = false;

  money = money;
  moneyShort = moneyShort;

  query = signal('');
  cat = signal('');
  favoritesOnly = signal(false);
  cart = signal<CartLine[]>([]);
  discount = signal(0);
  discountMode = signal<DiscountMode>('amount');
  payment = signal<PaymentMethod>('cash');
  paid = signal(0);
  customerQuery = signal('');
  selectedCustomer = signal<Customer | null>(null);
  advance = signal(0);
  split = signal(false);
  rows = signal<PayLine[]>([{ method: 'cash', amount: 0 }]);
  saving = signal(false);
  approvalOpen = signal(false);
  rx = { patientName: '', prescriberName: '', prescriptionRef: '' };
  needsPrescription = computed(() => this.cart().some(line => {
    const item = this.itemOf(line.itemId);
    return !!(item?.prescriptionRequired || item?.controlled);
  }));
  hasControlled = computed(() => this.cart().some(line => !!this.itemOf(line.itemId)?.controlled));
  cartOpen = signal(false);
  lastSale = signal<Sale | null>(null);

  methodOptions = [
    { value: 'cash', label: 'نقدي' },
    { value: 'card', label: 'بطاقة' },
    { value: 'wallet', label: 'محفظة' },
  ];

  settings = this.db.settings;
  a4 = signal<string | null>(null);

  payments: Array<{ v: PaymentMethod; t: string }> = [
    { v: 'cash', t: 'نقدي' },
    { v: 'card', t: 'بطاقة' },
    { v: 'wallet', t: 'محفظة' },
    { v: 'credit', t: 'آجل' },
  ];

  categories = computed(() => [...new Set(this.db.items().filter(i => i.active).map(i => i.category))].sort());

  results = computed<Item[]>(() => {
    const q = this.query().trim().toLowerCase();
    return this.db.items()
      .filter(i => i.active)
      .filter(i => !this.cat() || i.category === this.cat())
      .filter(i => !this.favoritesOnly() || i.favorite)
      .filter(i => !q || i.tradeName.toLowerCase().includes(q) || i.scientificName.toLowerCase().includes(q) || i.barcode.includes(q) || i.category.toLowerCase().includes(q))
      .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
      .slice(0, 60);
  });

  discountQuote = computed(() => quoteDiscounts(this.cart(), this.discount(), this.discountMode()));
  subtotal = computed(() => this.discountQuote().gross);
  total = computed(() => this.discountQuote().total);
  limit = computed(() => discountLimit(this.settings().discountLimitPercent));
  aboveLimit = computed(() => this.discountQuote().overLimit(this.limit()));

  setDiscountMode(mode: DiscountMode) {
    if (mode !== this.discountMode()) this.discount.set(0);
    this.discountMode.set(mode);
  }

  setLineDiscount(id: string, value: number) {
    const percent = Math.min(100, Math.max(0, Number(value) || 0));
    this.cart.update(lines => lines.map(l => l.itemId === id ? { ...l, discount: percent } : l));
  }
  count = computed(() => this.cart().reduce((a, l) => a + l.qty, 0));
  myShift = computed(() => this.db.myOpenShift(this.auth.user()?.id ?? ''));

  /** المبلغ اللي اتدفع فعلاً بغض النظر عن الطريقة */
  tendered = computed(() => {
    if (this.split()) return round2(this.rows().reduce((a, r) => a + (+r.amount || 0), 0));
    if (this.payment() === 'credit') return round2(Math.min(this.advance(), this.total()));
    if (this.payment() === 'cash') return round2(this.paid() || this.total());
    return this.total();
  });
  dueOnCustomer = computed(() => round2(Math.max(0, this.total() - this.tendered())));
  change = computed(() => round2(Math.max(0, this.tendered() - this.total())));

  setMethod(m: PaymentMethod) {
    this.payment.set(m);
    if (m !== 'credit') this.advance.set(0);
  }

  toggleSplit() {
    const on = !this.split();
    this.split.set(on);
    if (on) {
      const first = this.rows();
      if (!first.length || !first.some(r => r.amount > 0)) {
        this.rows.set([{ method: this.payment() === 'credit' ? 'cash' : this.payment() as PayLine['method'], amount: this.total() }]);
      }
      this.payment.set('cash');
    }
  }

  addRow() { this.rows.set([...this.rows(), { method: 'cash', amount: 0 }]); }
  removeRow(i: number) { this.rows.set(this.rows().filter((_, idx) => idx !== i)); }
  setRowMethod(i: number, m: string) {
    this.rows.set(this.rows().map((r, idx) => idx === i ? { ...r, method: m as PayLine['method'] } : r));
  }
  setRowAmount(i: number, v: number) {
    this.rows.set(this.rows().map((r, idx) => idx === i ? { ...r, amount: +v || 0 } : r));
  }
  fillRemaining() {
    const rest = this.dueOnCustomer();
    if (rest <= 0) return;
    const rows = this.rows();
    if (!rows.length) { this.rows.set([{ method: 'cash', amount: rest }]); return; }
    this.rows.set(rows.map((r, i) => i === rows.length - 1 ? { ...r, amount: round2(r.amount + rest) } : r));
  }

  customerResults = computed(() => {
    const q = this.customerQuery().trim().toLowerCase();
    if (!q) return [];
    return this.db.customers()
      .filter(c => c.active && (c.name.toLowerCase().includes(q) || c.phone.includes(q)))
      .slice(0, 6);
  });


  balanceOf(id: string) { return this.db.balanceOf(id); }

  pickCustomer(c: Customer) {
    this.selectedCustomer.set(c);
    this.customerQuery.set('');
    this.payment.set('credit');
  }

  clearCustomer() {
    this.selectedCustomer.set(null);
    if (this.payment() === 'credit') this.payment.set('cash');
    this.advance.set(0);
  }

  createCustomer() {
    const name = this.customerQuery().trim();
    if (!name) return;
    const phoneMatch = name.match(/0?1\d{9}/);
    const c: Customer = {
      id: 'cus-' + Date.now().toString(36),
      name: phoneMatch ? name.replace(phoneMatch[0], '').trim() || 'عميل جديد' : name,
      phone: phoneMatch ? phoneMatch[0] : '',
      active: true,
      createdAt: new Date().toISOString(),
    };
    this.db.saveCustomer(c);
    this.pickCustomer(c);
    this.toast.show(`تم إنشاء العميل «${c.name}»`, 'ok');
  }

  quickCash = computed(() => {
    const t = this.total();
    if (!t) return [];
    const opts = [Math.ceil(t / 10) * 10, Math.ceil(t / 50) * 50, Math.ceil(t / 100) * 100];
    return [...new Set(opts)].filter(v => v > t).slice(0, 3);
  });

  stock(id: string) { return this.db.stockOf(id); }

  /** سعر القرص والمتاح بالحبات — بيتعرض بس للأصناف اللي ليها عدد حبات في الشريط. */
  private tabletPack(id: string) {
    const it = this.itemOf(id);
    const strips = Math.max(1, it?.unitsPerBox ?? 1);
    const tablets = it?.tabletsPerStrip ?? 0;
    return it && strips > 1 && tablets > 1 ? { stripsPerBox: strips, tabletsPerStrip: tablets } : null;
  }
  tabletLine(id: string): string {
    const pack = this.tabletPack(id);
    const it = this.itemOf(id);
    if (!pack || !it) return '';
    const cents = Math.round(it.sellPrice * 100);
    const strip = tabletPriceCents({ ...pack, tabletsPerStrip: 1 }, cents);
    const tablet = tabletPriceCents(pack, cents);
    const available = displayCount({ strips: this.stock(id), tabletRemainder: 0 }, pack);
    return `قرص ${this.money(tablet / 100)} · شريط ${this.money(strip / 100)} ÷ ${pack.tabletsPerStrip} · متاح ${available}`;
  }
  sellable(id: string) { return this.db.sellableStockOf(id); }
  expiredQty(id: string) { return this.db.expiredStockOf(id); }
  nameOf(id: string) { return this.db.item(id)?.tradeName ?? id; }

  // ---------- قراءة الباركود بالكاميرا ----------
  // مسارين للفك: BarcodeDetector لو المتصفح فيها (أندرويد)، وإلا ZXing متجمّع مع البيلد —
  // مفيش أي تحميل من النت وقت التشغيل، فالقراءة شغالة أوفلاين.
  async openScan() {
    if (this.camOpen()) return;
    this.camError.set('');
    this.camDone = false;
    this.camBusy.set(true);
    this.camOpen.set(true);
    await new Promise(r => setTimeout(r, 80));
    const nav = navigator as Navigator & { mediaDevices?: MediaDevices };
    if (!nav.mediaDevices?.getUserMedia) {
      this.camBusy.set(false);
      this.camError.set('المتصفح ده مش بيدعم الكاميرا — اكتب الباركود في خانة البحث');
      return;
    }
    try {
      this.camStream = await nav.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      this.camBusy.set(false);
      const name = (e as { name?: string })?.name ?? '';
      this.camError.set(
        name === 'NotAllowedError' ? 'إذن الكاميرا مرفوض. اسمح للموقع بالكاميرا من إعدادات المتصفح وجرّب تاني'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'مفيش كاميرا متاحة على الجهاز ده'
        : name === 'NotReadableError' ? 'الكاميرا مشغولة بتطبيق تاني — اقفله وجرّب'
        : 'مش قادر أفتح الكاميرا. جرّب تاني أو اكتب الباركود في البحث',
      );
      return;
    }
    const v = this.camVideo?.nativeElement;
    if (!v) { this.closeScan(); return; }
    v.srcObject = this.camStream;
    try { await v.play(); } catch { /* بعض المتصفحات بتحتاج لمسة أولى */ }
    this.camBusy.set(false);
    this.runDetector();
  }

  private async runDetector() {
    const w = window as unknown as { BarcodeDetector?: any };
    if (w.BarcodeDetector) {
      try {
        const supported: string[] = await w.BarcodeDetector.getSupportedFormats();
        const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'datamatrix', 'code_128', 'code_39', 'itf'].filter(f => supported.includes(f));
        const det = new w.BarcodeDetector(want.length ? { formats: want } : undefined);
        const tick = async () => {
          if (!this.camOpen() || this.camDone) return;
          const v = this.camVideo?.nativeElement;
          if (v && v.readyState >= 2) {
            try {
              const codes = await det.detect(v);
              if (codes && codes.length) { this.onScanned(String(codes[0].rawValue ?? '')); return; }
            } catch { /* إطار مش مقروء — نكمل */ }
          }
          this.camTimer = window.setTimeout(tick, 200);
        };
        tick();
        return;
      } catch { /* نكمل على ZXing */ }
    }
    try {
      const zx = await import('@zxing/browser');
      const reader = new zx.BrowserMultiFormatReader();
      const v = this.camVideo?.nativeElement;
      if (!v || !this.camStream) return;
      const controls = await reader.decodeFromStream(this.camStream, v, (res: any) => {
        if (res && !this.camDone) this.onScanned(res.getText());
      });
      this.camControls = controls as unknown as { stop: () => void };
    } catch {
      this.camBusy.set(false);
      this.camError.set('مش قادر أقرا الباركود على المتصفح ده — اكتبه في خانة البحث');
    }
  }

  private onScanned(text: string) {
    const code = (text || '').trim();
    if (this.camDone) return;
    this.camDone = true;
    this.closeScan();
    if (!code) return;
    this.query.set(code);
    this.onEnter();  // نفس مسار الإضافة المستخدم في الكتابة والمسح اليدوي
    setTimeout(() => this.searchInput?.nativeElement?.focus(), 60);
  }

  closeScan() {
    if (this.camTimer !== null) { clearTimeout(this.camTimer); this.camTimer = null; }
    try { this.camControls?.stop(); } catch { /* ignore */ }
    this.camControls = null;
    try { this.camStream?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    this.camStream = null;
    const v = this.camVideo?.nativeElement;
    if (v) { try { v.pause(); } catch { /* ignore */ } v.srcObject = null; }
    this.camOpen.set(false);
    this.camBusy.set(false);
  }

  onEnter() {
    const q = this.query().trim();
    if (!q) return;
    // كود تتبع دوائي (DataMatrix): بيجيب الصنف بالـGTIN وبيقرا التشغيلة والصلاحية والسيريال
    const gs1 = parseGs1(q);
    if (gs1) {
      const hit = matchByGs1(gs1, this.db.items().filter(i => i.active));
      if (!hit) {
        this.toast.show('الكود ده مش مطابق لأي صنف في النظام — راجع الباركود', 'err');
        return;
      }
      this.add(hit, gs1);
      this.query.set('');
      return;
    }
    const exact = this.db.items().find(i => i.barcode === q && i.active);
    const target = exact ?? this.results()[0];
    if (target) {
      this.add(target);
      this.query.set('');
    } else {
      this.toast.show('مفيش صنف بالباركود أو الاسم ده', 'err');
    }
  }

  add(i: Item, scanned?: { batch: string; expiry: string; serial: string }) {
    if (!this.auth.can('sell')) return;
    if (this.sellable(i.id) <= 0) {
      const exp = this.expiredQty(i.id);
      this.toast.show(exp > 0 ? `«${i.tradeName}» منتهي الصلاحية (${exp} علبة) — ممنوع البيع` : `«${i.tradeName}» خلص من المخزون`, 'err');
      return;
    }
    const cur = this.cart();
    const scan = scanned && (scanned.batch || scanned.expiry || scanned.serial)
      ? { scannedBatch: scanned.batch || undefined, scannedExpiry: scanned.expiry || undefined, serial: scanned.serial || undefined }
      : {};
    if (scanned) {
      // تنبيه لو صلاحية العلبة مختلفة عن اللي في النظام — منع بيع منتهي محفوظ زي ما هو
      const mine = this.db.batchesOf(i.id);
      const same = mine.find(b => (b.batchNo || '').trim() === (scanned.batch || '').trim());
      if (same && scanned.expiry && same.expiry && same.expiry !== scanned.expiry) {
        this.toast.show(`صلاحية العلبة (${scanned.expiry}) مختلفة عن المسجلة (${same.expiry}) — راجع التشغيلة`, 'err');
      } else if (!same && scanned.batch) {
        this.toast.show(`تشغيلة ${scanned.batch} مش مسجلة للصنف ده — اتسجلت على الفاتورة للمراجعة`, 'ok');
      }
    }
    const found = cur.find(l => l.itemId === i.id);
    if (found) {
      if (found.qty + 1 > this.maxQty(i.id, found.unit)) { this.toast.show(`المتاح الصالح من «${i.tradeName}» ${this.maxQty(i.id, found.unit)} ${this.unitLabel(found)} بس`, 'err'); return; }
      this.cart.set(cur.map(l => l.itemId === i.id ? { ...l, qty: l.qty + 1 } : l));
    } else {
      if (this.maxQty(i.id, 'pack') <= 0 && (i.unitsPerBox ?? 1) > 1) {
        this.cart.set([...cur, { itemId: i.id, qty: 1, price: this.unitPriceOf(i.id), discount: 0, unit: 'unit', ...scan }]);
      } else {
        this.cart.set([...cur, { itemId: i.id, qty: 1, price: i.sellPrice, discount: 0, unit: 'pack', ...scan }]);
      }
    }
  }

  inc(id: string) {
    const cur = this.cart();
    const l = cur.find(x => x.itemId === id);
    if (!l) return;
    if (l.qty + 1 > this.maxQty(id, l.unit)) { this.toast.show('الكمية الصالحة المتاحة أقل من كده', 'err'); return; }
    this.cart.set(cur.map(x => x.itemId === id ? { ...x, qty: x.qty + 1 } : x));
  }

  dec(id: string) {
    const cur = this.cart();
    this.cart.set(cur.flatMap(x => x.itemId === id ? (x.qty <= 1 ? [] : [{ ...x, qty: x.qty - 1 }]) : [x]));
  }

  setQty(id: string, v: number) {
    const l = this.cart().find(x => x.itemId === id);
    const q = Math.max(1, Math.min(Number(v) || 1, this.maxQty(id, l?.unit)));
    this.cart.set(this.cart().map(x => x.itemId === id ? { ...x, qty: q } : x));
  }

  remove(id: string) { this.cart.set(this.cart().filter(x => x.itemId !== id)); }

  /** سعر بالقرش لما يكون فيه كسور — عشان تقريب سعر الوحدة يبان */
  priceFmt(v: number) {
    const r = Math.round(v * 100) / 100;
    return (Number.isInteger(r) ? r.toString() : r.toFixed(2)) + ' ج.م';
  }

  /** بيانات الصنف من الحالة */
  itemOf(id: string) { return this.db.items().find(i => i.id === id); }
  unitsOf(id: string) { return Math.max(1, this.itemOf(id)?.unitsPerBox ?? 1); }
  unitOf(id: string) { return this.itemOf(id)?.unit || 'علبة'; }
  smallUnitOf(id: string) { return this.itemOf(id)?.smallUnit || 'وحدة'; }
  unitLabel(l: CartLine) { return l.unit === 'unit' ? this.smallUnitOf(l.itemId) : l.unit === 'tablet' ? 'قرص' : this.unitOf(l.itemId); }
  /** سعر القرص المشتق من الشريط */
  tabletPriceOf(id: string) {
    const pack = this.tabletPack(id);
    const it = this.itemOf(id);
    if (!pack || !it) return 0;
    return tabletPriceCents(pack, Math.round(it.sellPrice * 100)) / 100;
  }
  hasTablets(id: string) { return !!this.tabletPack(id); }
  /** سعر الوحدة الصغرى = سعر العلبة ÷ عدد الوحدات، مع توضيح التقريب */
  unitPriceOf(id: string) {
    const it = this.itemOf(id);
    if (!it) return 0;
    const per = Math.max(1, it.unitsPerBox ?? 1);
    return Math.round((it.sellPrice / per) * 100) / 100;
  }
  roundNote(l: CartLine) {
    const it = this.itemOf(l.itemId);
    if (!it) return '';
    if (l.unit === 'tablet') {
      const pack = this.tabletPack(l.itemId);
      if (!pack) return '';
      return `سعر القرص = الشريط ÷ ${pack.tabletsPerStrip} حبة`;
    }
    if (l.unit !== 'unit') return '';
    const per = Math.max(1, it.unitsPerBox ?? 1);
    const exact = it.sellPrice / per;
    const shown = this.unitPriceOf(l.itemId);
    if (Math.abs(exact - shown) < 0.005) return `سعر ال${this.smallUnitOf(l.itemId)} = ${it.sellPrice} ÷ ${per}`;
    return `سعر ال${this.smallUnitOf(l.itemId)} = ${it.sellPrice} ÷ ${per} = ${exact.toFixed(2)} → ${shown.toFixed(2)} (مقرّب)`;
  }
  /** أقصى كمية مسموحة للبيع بالوحدة المختارة */
  maxQty(id: string, unit?: 'pack' | 'unit' | 'tablet') {
    if (unit === 'tablet') return Math.max(0, Math.floor(this.db.tabletStockOf(id)));
    const avail = this.sellable(id);
    if (unit === 'unit') return Math.max(0, Math.floor(avail));
    const per = this.unitsOf(id);
    return Math.max(0, Math.floor(avail / per));
  }
  /** تبديل البيع بين العلبة والوحدة الصغرى */
  toggleUnit(id: string) {
    const cur = this.cart();
    const l = cur.find(x => x.itemId === id);
    if (!l) return;
    const it = this.itemOf(id);
    if (!it) return;
    const cycle: Array<'pack' | 'unit' | 'tablet'> = this.hasTablets(id) ? ['pack', 'unit', 'tablet'] : ['pack', 'unit'];
    const nextUnit = cycle[(cycle.indexOf((l.unit ?? 'pack') as 'pack' | 'unit' | 'tablet') + 1) % cycle.length];
    const price = nextUnit === 'unit' ? this.unitPriceOf(id) : nextUnit === 'tablet' ? this.tabletPriceOf(id) : it.sellPrice;
    const max = this.maxQty(id, nextUnit);
    if (max <= 0) {
      this.toast.show(`المتاح ميكفيش ${nextUnit === 'unit' ? this.smallUnitOf(id) : nextUnit === 'tablet' ? 'قرص' : this.unitOf(id)} كامل`, 'err');
      return;
    }
    const qty = Math.min(l.qty, max);
    this.cart.set(cur.map(x => x.itemId === id ? { ...x, unit: nextUnit, price, qty } : x));
  }

  clear() {
    this.cart.set([]);
    this.rx = { patientName: '', prescriberName: '', prescriptionRef: '' };
    this.setDiscountMode('amount');
    this.discount.set(0);
    this.paid.set(0);
    this.advance.set(0);
    this.selectedCustomer.set(null);
    this.customerQuery.set('');
    this.split.set(false);
    this.rows.set([{ method: 'cash', amount: 0 }]);
    this.payment.set('cash');
  }

  async checkout(managerUsername?: string, managerPassword?: string) {
    if (this.saving() || !this.cart().length || !this.auth.can('sell')) return;
    const u = this.auth.user();
    if (!u) return;
    if (this.payment() === 'cash' && !this.split() && this.paid() > 0 && this.paid() < this.total() && !this.selectedCustomer()) {
      this.toast.show('المدفوع أقل من الإجمالي — اختار عميل لو الباقي آجل', 'err');
      return;
    }
    if (this.dueOnCustomer() > 0 && !this.selectedCustomer()) {
      this.toast.show('المتبقي لازم يكون آجل على عميل مسجل — اختر عميل أو كمّل الدفع', 'err');
      return;
    }
    if (this.split() && !this.rows().some(r => r.amount > 0)) {
      this.toast.show('اكتب مبلغ في صف واحد على الأقل', 'err');
      return;
    }

    const payments: PayLine[] = this.split()
      ? this.rows().filter(r => r.amount > 0).map(r => ({ method: r.method, amount: round2(r.amount) }))
      : this.payment() === 'credit'
        ? (this.advance() > 0 ? [{ method: 'cash' as const, amount: round2(Math.min(this.advance(), this.total())) }] : [])
        : [{
            method: this.payment() as PayLine['method'],
            amount: this.payment() === 'cash' ? round2(this.paid() || this.total()) : this.total(),
          }];

    if (this.aboveLimit() && !this.approvalOpen()) {
      this.approvalOpen.set(true);
      return;
    }
    const approveDiscount: Parameters<Db['sell']>[0]['approveDiscount'] = managerUsername && managerPassword
      ? write => this.auth.withDiscountManager(managerUsername, managerPassword, write)
      : undefined;
    this.saving.set(true);
    try {
      const sale = await this.db.sell({
        lines: this.cart(),
        discount: this.discount(),
        discountMode: this.discountMode(),
        approveDiscount,
        prescription: this.needsPrescription() ? { ...this.rx } : undefined,
        payments,
        customerName: this.selectedCustomer()?.name || this.customerQuery(),
        customerId: this.selectedCustomer()?.id,
        shiftId: this.myShift()?.id,
        userId: u.id,
        userName: u.name,
      });
      this.approvalOpen.set(false);
      this.lastSale.set(sale);
      this.cartOpen.set(false);
      this.clear();
      this.toast.show(`تم حفظ الفاتورة ${sale.invoiceNo}`, 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.saving.set(false);
    }
  }

  print() { window.print(); }

  /** فاتورة رسمية A4 لنفس البيعة */
  openA4(s: Sale) { this.a4.set(invoiceA4Html(s, this.settings())); }

  closeReceipt() {
    this.lastSale.set(null);
    setTimeout(() => this.searchInput?.nativeElement.focus(), 50);
  }
}
