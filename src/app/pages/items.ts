import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Item } from '../core/models';
import { daysUntil, downloadCsv, fmtDate, money, moneyShort, uid } from '../core/util';
import { ImportResult, parseItemsFile, TEMPLATE_HEADERS, templateCsv } from '../core/item-import';
import { PricePreview, priceTemplateCsv, previewPriceFile } from '../core/price-update';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';

const BLANK: Item = {
  id: '', tradeName: '', scientificName: '', barcode: '', category: '', unit: 'علبة',
  unitsPerBox: 1, smallUnit: '', favorite: false, prescriptionRequired: false, controlled: false,
  sellPrice: 0, buyPrice: 0, minStock: 5, active: true, notes: '',
};

@Component({
  selector: 'app-items',
  imports: [FormsModule, RouterLink, Icon, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>الأصناف والمخزون</h1>
          <p class="muted small">
            {{ list().length }} صنف{{ list().length !== items().length ? ' (من أصل ' + items().length + ')' : '' }}
            — إجمالي {{ listUnits() }} وحدة في المخزون
          </p>
        </div>
        <div class="row wrap">
          @if (auth.can('profit')) {
            <button class="btn ghost sm" (click)="exportCsv()"><app-icon name="download" [size]="15" /> تصدير Excel</button>
          }
          @if (auth.can('items.edit')) {
            <button class="btn ghost sm" (click)="openImport()"><app-icon name="upload" [size]="15" /> استيراد من إكسل</button>
            <button class="btn ghost sm" (click)="openPrices()"><app-icon name="download" [size]="15" /> تحديث الأسعار من ملف</button>
            <button class="btn" (click)="openNew()"><app-icon name="plus" [size]="16" /> صنف جديد</button>
          }
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="search-wrap">
            <app-icon name="search" [size]="17" />
            <input [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="ابحث بالاسم التجاري أو المادة الفعالة أو الباركود">
          </div>
          <div class="row wrap" style="gap:8px">
            <div style="min-width:170px">
              <app-picker [options]="catOptions()" [value]="cat()" (valueChange)="cat.set($event)" placeholder="التصنيف…" />
            </div>
            <div style="min-width:170px">
              <app-picker [options]="filterOptions" [value]="filter()" (valueChange)="setFilter($event)" placeholder="نوع العرض…" />
            </div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="items-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th>الباركود</th>
                <th>التصنيف</th>
                <th>سعر البيع</th>
                @if (auth.can('profit')) { <th>سعر الشراء</th> }
                <th>المخزون</th>
                <th>أقرب انتهاء</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (i of list(); track i.id) {
                <tr [style.opacity]="i.active ? 1 : .55">
                  <td>
                    <div style="font-weight:700">{{ i.tradeName }}</div>
                    <div class="tiny muted">{{ i.scientificName }}</div>
                  </td>
                  <td class="num tiny">{{ i.barcode }}</td>
                  <td><span class="badge">{{ i.category }}</span></td>
                  <td class="num" style="font-weight:700">{{ moneyShort(i.sellPrice) }}</td>
                  @if (auth.can('profit')) { <td class="num muted">{{ moneyShort(i.buyPrice) }}</td> }
                  <td>
                    <span class="badge" [class.danger]="stock(i.id) <= 0" [class.warn]="stock(i.id) > 0 && stock(i.id) <= i.minStock" [class.ok]="stock(i.id) > i.minStock">
                      {{ stock(i.id) }} {{ (i.unitsPerBox ?? 1) > 1 ? (i.smallUnit || 'وحدة') : i.unit }}
                    </span>
                    @if ((i.unitsPerBox ?? 1) > 1) {
                      <div class="tiny muted num">= {{ boxesOf(i) }} {{ i.unit }}</div>
                    }
                  </td>
                  <td class="tiny">
                    @if (nearestExpiry(i.id)) {
                      <span [class]="daysUntil(nearestExpiry(i.id)!) < 0 ? 'badge danger' : (daysUntil(nearestExpiry(i.id)!) <= 90 ? 'badge warn' : '')">
                        {{ date(nearestExpiry(i.id)!) }}
                      </span>
                    } @else { <span class="muted">—</span> }
                  </td>
                  <td class="nowrap">
                    <button class="icon-btn" (click)="openBatches(i)" title="الدفعات"><app-icon name="box" [size]="15" /></button>
                    @if (auth.can('items.edit')) {
                      <button class="icon-btn" (click)="openEdit(i)" title="تعديل"><app-icon name="edit" [size]="15" /></button>
                    }
                    @if (auth.can('items.delete')) {
                      @if (i.active) {
                        <button class="icon-btn" style="color:#b91c1c" (click)="remove(i)" title="إيقاف الصنف"><app-icon name="trash" [size]="15" /></button>
                      } @else {
                        <button class="icon-btn" style="color:#15803d" (click)="restore(i)" title="إرجاع الصنف"><app-icon name="check" [size]="15" /></button>
                      }
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="8"><div class="empty"><span class="big">📦</span> مفيش أصناف مطابقة</div></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    @if (priceOpen()) {
      <div class="overlay" (click)="closePrices()">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>تحديث الأسعار من ملف</h3>
            <button class="icon-btn" (click)="closePrices()"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="note small">
              الملف لازم يكون فيه عمود <b>سعر البيع</b>، ومعاه <b>الباركود</b> أو <b>الاسم التجاري</b> عشان نعرف الصنف.
              بنطابق بالباركود الأول. كل تغيير بيتسجل في سجل الحركات بالسعر القديم والجديد واسم اللي عدّل.
            </div>
            <div class="row wrap" style="gap:8px;margin:12px 0">
              <button class="btn ghost sm" (click)="downloadPriceTemplate()"><app-icon name="download" [size]="15" /> نزّل قالب الأسعار</button>
              <label class="btn sm" style="cursor:pointer">
                <app-icon name="upload" [size]="15" /> اختار ملف الأسعار
                <input type="file" accept=".xlsx,.xls,.csv" style="display:none" (change)="onPriceFile($event)">
              </label>
              @if (priceFile()) { <span class="tiny muted">{{ priceFile() }}</span> }
            </div>
            @if (priceBusy()) { <div class="tiny muted">بقرأ الملف…</div> }

            @if (pricePreview(); as pv) {
              <div class="row wrap" style="gap:10px;margin-top:6px">
                <span class="badge ok">{{ pv.matches.length }} صنف هيتغيّر سعره</span>
                @if (pv.unchanged) { <span class="badge">{{ pv.unchanged }} زي ما هو</span> }
                @if (pv.problems.length) { <span class="badge warn">{{ pv.problems.length }} صف مشكلة</span> }
                <span class="tiny muted">من {{ pv.totalRows }} صف</span>
              </div>
              @if (pv.matches.length) {
                <div class="table-wrap" style="max-height:260px;overflow:auto;margin-top:10px">
                  <table>
                    <thead><tr><th>الصنف</th><th>السعر القديم</th><th>السعر الجديد</th><th>الفرق</th></tr></thead>
                    <tbody>
                      @for (m of pv.matches.slice(0, 100); track m.itemId) {
                        <tr>
                          <td>{{ m.name }}</td>
                          <td class="num">{{ money(m.oldPrice) }}</td>
                          <td class="num" style="font-weight:700">{{ money(m.newPrice) }}</td>
                          <td class="num" [style.color]="m.newPrice >= m.oldPrice ? '#15803d' : '#b91c1c'">
                            {{ m.newPrice >= m.oldPrice ? '+' : '' }}{{ money(m.newPrice - m.oldPrice) }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (pv.matches.length > 100) { <div class="tiny muted">أول 100 صنف ظاهرين — الباقي هيتطبق زي ما هو في الملف.</div> }
              }
              @if (pv.problems.length) {
                <div class="table-wrap" style="max-height:160px;overflow:auto;margin-top:10px">
                  <table>
                    <thead><tr><th style="width:70px">سطر</th><th>المشكلة</th></tr></thead>
                    <tbody>
                      @for (p of pv.problems.slice(0, 50); track p.row + p.message) {
                        <tr><td>{{ p.row }}</td><td class="small">{{ p.message }}</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            }
          </div>
          <div class="modal-foot">
            <button class="btn" [disabled]="!pricePreview()?.matches?.length" (click)="applyPrices()">
              طبّق {{ pricePreview()?.matches?.length || 0 }} تغيير سعر
            </button>
            <button class="btn ghost" (click)="closePrices()">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (importOpen()) {
      <div class="overlay" (click)="closeImport()">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>استيراد أصناف من إكسل</h3>
            <button class="icon-btn" (click)="closeImport()"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="note small">
              نزّل القالب، املا الأصناف، وبعدين ارفع الملف. الأعمدة المطلوبة: <b>الاسم التجاري</b> و<b>سعر البيع</b>.
              لو حطيت كمية لازم تحط تاريخ انتهاء. الملف بيقبل .xlsx و.csv، والحد الأقصى 5000 صنف في المرة.
            </div>
            <div class="row wrap" style="gap:8px;margin:12px 0">
              <button class="btn ghost sm" (click)="downloadTemplate()"><app-icon name="download" [size]="15" /> نزّل القالب (CSV)</button>
              <label class="btn sm" style="cursor:pointer">
                <app-icon name="upload" [size]="15" /> اختار الملف
                <input type="file" accept=".xlsx,.xls,.csv" style="display:none" (change)="onImportFile($event)">
              </label>
              @if (importFile()) { <span class="tiny muted">{{ importFile() }}</span> }
            </div>
            @if (importBusy()) { <div class="tiny muted">بقرأ الملف…</div> }

            @if (importResult(); as res) {
              <div class="row wrap" style="gap:10px;margin-top:6px">
                <span class="badge ok">{{ res.rows.length }} صف جاهز</span>
                @if (res.problems.length) { <span class="badge warn">{{ res.problems.length }} صف فيه مشكلة</span> }
                <span class="tiny muted">من إجمالي {{ res.totalRows }} صف في الملف</span>
              </div>
              @if (res.problems.length) {
                <div class="table-wrap" style="max-height:220px;overflow:auto;margin-top:10px">
                  <table>
                    <thead><tr><th style="width:70px">سطر</th><th>المشكلة</th></tr></thead>
                    <tbody>
                      @for (p of res.problems.slice(0, 50); track p.row + p.message) {
                        <tr><td>{{ p.row }}</td><td class="small">{{ p.message }}</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (res.problems.length > 50) { <div class="tiny muted">فيه مشاكل تانية كتير — أول 50 بس ظاهرين.</div> }
              }
              @if (res.rows.length) {
                <div class="table-wrap" style="max-height:220px;overflow:auto;margin-top:10px">
                  <table>
                    <thead><tr><th>الصنف</th><th>سعر البيع</th><th>الكمية</th><th>الانتهاء</th></tr></thead>
                    <tbody>
                      @for (r of res.rows.slice(0, 30); track r.item.tradeName + r.batchNo) {
                        <tr>
                          <td>{{ r.item.tradeName }}</td>
                          <td>{{ money(r.item.sellPrice) }}</td>
                          <td>{{ r.qty || '—' }}</td>
                          <td>{{ r.expiry || '—' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (res.rows.length > 30) { <div class="tiny muted">معروض أول 30 صنف من {{ res.rows.length }}.</div> }
              }
            }
          </div>
          <div class="modal-foot">
            <button class="btn" [disabled]="!importResult()?.rows?.length" (click)="runImport()">
              استورد {{ importResult()?.rows?.length || 0 }} صنف
            </button>
            <button class="btn ghost" (click)="closeImport()">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (editing()) {
      <div class="overlay" (click)="editing.set(null)">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>{{ form.id ? 'تعديل صنف' : 'صنف جديد' }}</h3>
            <button class="icon-btn" (click)="editing.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="form-grid">
              <div class="field full">
                <label>الاسم التجاري *</label>
                <input [(ngModel)]="form.tradeName" placeholder="مثال: بنادول إكسترا 24 قرص">
              </div>
              <div class="field full">
                <label>المادة الفعالة</label>
                <input [(ngModel)]="form.scientificName" placeholder="مثال: باراسيتامول + كافيين">
              </div>
              <div class="field">
                <label>الباركود</label>
                <div class="row" style="gap:6px">
                  <input [(ngModel)]="form.barcode" placeholder="6221xxxxxxxxx">
                  <button class="btn ghost sm" type="button" (click)="genBarcode()">توليد</button>
                </div>
              </div>
              <div class="field">
                <label>التصنيف</label>
                <input [(ngModel)]="form.category" list="cats" placeholder="مسكنات، مضادات حيوية…">
                <datalist id="cats">
                  @for (c of categories(); track c) { <option [value]="c"></option> }
                </datalist>
              </div>
              <div class="field">
                <label>الوحدة</label>
                <app-picker [options]="unitOptions()" [value]="form.unit || ''" (valueChange)="form.unit = $event" placeholder="الوحدة…" />
              </div>
              <div class="field">
                <label>الوحدة الصغرى للبيع</label>
                <app-picker [options]="smallUnitOptions()" [value]="form.smallUnit || ''" (valueChange)="form.smallUnit = $event" placeholder="الوحدة الصغرى…" />
              </div>
              <div class="field">
                <label>عدد الوحدات الصغرى في ال{{ form.unit }}</label>
                <input type="number" min="1" step="1" [(ngModel)]="form.unitsPerBox">
                @if ((form.unitsPerBox ?? 1) > 1 && form.sellPrice > 0) {
                  <div class="tiny muted">
                    سعر ال{{ form.smallUnit || 'وحدة' }} = {{ form.sellPrice }} ÷ {{ form.unitsPerBox }} =
                    <b>{{ (form.sellPrice / (form.unitsPerBox || 1)).toFixed(2) }} ج.م</b>
                  </div>
                }
              </div>
              <div class="field">
                <label>الحد الأدنى للمخزون</label>
                <input type="number" min="0" [(ngModel)]="form.minStock">
              </div>
              <div class="field">
                <label>سعر البيع (ج.م) *</label>
                <input type="number" min="0" step="0.5" [(ngModel)]="form.sellPrice">
              </div>
              @if (auth.can('profit')) {
                <div class="field">
                  <label>سعر الشراء (ج.م)</label>
                  <input type="number" min="0" step="0.5" [(ngModel)]="form.buyPrice">
                </div>
              }
              <label class="row small" style="gap:8px;align-self:end">
                <input type="checkbox" style="width:auto" [(ngModel)]="form.favorite"> إضافة للمفضلة في الكاشير
              </label>
              <label class="row small" style="gap:8px;align-self:end">
                <input type="checkbox" style="width:auto" [(ngModel)]="form.prescriptionRequired"> يتطلب تسجيل روشتة قبل الصرف
              </label>
              <label class="row small" style="gap:8px;align-self:end">
                <input type="checkbox" style="width:auto" [(ngModel)]="form.controlled"> دواء مراقب (جدول) — سجل صرف إلزامي
              </label>
              <div class="field full">
                <label>ملاحظات</label>
                <input [(ngModel)]="form.notes" placeholder="اختياري">
              </div>
              @if (!form.id) {
                <div class="field full open-stock">
                  <b class="small">رصيد افتتاحي (اختياري)</b>
                  <div class="tiny muted">لو الصنف موجود بالفعل في الرف، اكتب التشغيلة والصلاحية والكمية — هيدخل المخزون من غير فاتورة توريد.</div>
                  <div class="open-grid">
                    <div class="field"><label>رقم التشغيلة</label><input [(ngModel)]="openBatchNo" placeholder="مثال: B12345"></div>
                    <div class="field"><label>تاريخ الانتهاء</label><input type="date" [(ngModel)]="openExpiry"></div>
                    <div class="field"><label>الكمية</label><input class="num" type="number" min="0" [(ngModel)]="openQty" placeholder="0"></div>
                    @if (auth.can('profit')) {
                      <div class="field"><label>سعر الشراء (ج.م)</label><input class="num" type="number" min="0" [(ngModel)]="openBuy" placeholder="0"></div>
                    }
                  </div>
                </div>
              }
            </div>
            @if (auth.can('profit') && form.sellPrice && form.buyPrice) {
              <div class="tiny muted" style="margin-top:10px">
                هامش الربح: {{ moneyShort(form.sellPrice - form.buyPrice) }}
                ({{ ((form.sellPrice - form.buyPrice) / form.sellPrice * 100).toFixed(0) }}%)
              </div>
            }
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="save()">حفظ</button>
            <button class="btn ghost" (click)="editing.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (viewing(); as v) {
      <div class="overlay" (click)="viewing.set(null)">
        <div class="modal wide" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>{{ v.tradeName }}</h3>
              <div class="tiny muted">{{ v.scientificName }} — {{ v.category }}</div>
            </div>
            <button class="icon-btn" (click)="viewing.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="row wrap" style="gap:18px;margin-bottom:14px">
              <div><div class="tiny muted">المخزون الحالي</div><b>{{ stock(v.id) }} {{ v.unit }}</b></div>
              <div><div class="tiny muted">الحد الأدنى</div><b>{{ v.minStock }}</b></div>
              <div><div class="tiny muted">سعر البيع</div><b>{{ money(v.sellPrice) }}</b></div>
              @if (auth.can('profit')) {
                <div><div class="tiny muted">سعر الشراء</div><b>{{ money(v.buyPrice) }}</b></div>
              }
              <div><div class="tiny muted">الباركود</div><b class="num">{{ v.barcode }}</b></div>
            </div>
            <table>
              <thead><tr><th>رقم التشغيلة</th><th>تاريخ الانتهاء</th><th>الكمية</th>@if (auth.can('profit')) { <th>سعر الشراء</th> }<th>المورد</th></tr></thead>
              <tbody>
                @for (b of batches(v.id); track b.id) {
                  <tr>
                    <td class="num">{{ b.batchNo }}</td>
                    <td>
                      <span [class]="daysUntil(b.expiry) < 0 ? 'badge danger' : (daysUntil(b.expiry) <= 90 ? 'badge warn' : '')">{{ date(b.expiry) }}</span>
                      @if (daysUntil(b.expiry) < 0) { <span class="tiny muted">منتهية</span> }
                    </td>
                    <td class="num">{{ b.qty }}</td>
                    @if (auth.can('profit')) { <td class="num">{{ moneyShort(b.buyPrice) }}</td> }
                    <td class="tiny">{{ supplierName(b.supplierId) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="5"><div class="empty">مفيش دفعات مسجلة للصنف ده</div></td></tr>
                }
              </tbody>
            </table>
          </div>
          <div class="modal-foot">
            @if (auth.can('purchases')) {
              <a class="btn" routerLink="/purchases" (click)="viewing.set(null)"><app-icon name="truck" [size]="16" /> تسجيل توريد</a>
            }
            <button class="btn ghost" (click)="viewing.set(null)">إغلاق</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .search-wrap{display:flex;align-items:center;gap:8px;background:#f8fafa;border:1px solid #e2e8f0;border-radius:11px;padding:0 10px;color:#64748b;min-width:260px;flex:1;max-width:420px}
    .search-wrap input{border:none;background:transparent;padding:9px 0}
    .search-wrap input:focus{box-shadow:none}
    td .icon-btn{width:30px;height:30px;margin-inline-start:4px}
    .open-stock{border:1px dashed #cbd5e1;border-radius:12px;padding:10px 12px;background:#f8fafa}
    .open-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:8px}
    @media(max-width:640px){.open-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  `],
})
export class ItemsPage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  money = money;
  moneyShort = moneyShort;
  date = fmtDate;
  daysUntil = daysUntil;

  query = signal('');
  cat = signal('');
  filter = signal<'all' | 'low' | 'out' | 'expiring' | 'inactive'>('all');
  editing = signal<Item | null>(null);
  viewing = signal<Item | null>(null);
  form: Item = { ...BLANK };
  openBatchNo = '';
  openExpiry = '';
  openQty: number | null = null;
  openBuy: number | null = null;

  catOptions = () => [
    { value: '', label: 'كل التصنيفات' },
    ...this.categories().map(c => ({ value: c, label: c })),
  ];
  filterOptions = [
    { value: 'all', label: 'كل الأصناف' },
    { value: 'low', label: 'تحت الحد الأدنى' },
    { value: 'out', label: 'خلص من المخزون' },
    { value: 'expiring', label: 'قرب ينتهي' },
    { value: 'inactive', label: 'أصناف موقوفة' },
  ];
  unitOptions = () => this.units.map(u => ({ value: u, label: u }));
  smallUnitOptions = () => [
    { value: '', label: '— بيتباع بالوحدة الأساسية بس —' },
    ...this.smallUnits.map(u => ({ value: u, label: u })),
  ];
  setFilter(v: string) { this.filter.set(v as 'all' | 'low' | 'out' | 'expiring' | 'inactive'); }

  units = ['علبة', 'شريط', 'زجاجة', 'أنبوب', 'باكو', 'كيس', 'قطعة', 'بخاخ', 'أمبول'];
  smallUnits = ['قرص', 'كبسولة', 'شريط', 'أمبول', 'مل', 'قطعة'];
  boxesOf(i: Item) { const per = Math.max(1, i.unitsPerBox ?? 1); return Math.round((this.stock(i.id) / per) * 100) / 100; }

  items = computed(() => this.db.items().filter(i => i.active));
  categories = computed(() => [...new Set(this.db.items().map(i => i.category).filter(Boolean))].sort());
  totalUnits = computed(() => this.items().reduce((a, i) => a + this.db.stockOf(i.id), 0));
  listUnits = computed(() => this.list().reduce((a, i) => a + this.db.stockOf(i.id), 0));

  list = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.filter();
    const c = this.cat();
    return this.db.items().filter(i => {
      if (f === 'inactive') return !i.active;
      if (!i.active) return false;
      if (c && i.category !== c) return false;
      if (q && !(i.tradeName.toLowerCase().includes(q) || i.scientificName.toLowerCase().includes(q) || i.barcode.includes(q) || i.category.toLowerCase().includes(q))) return false;
      if (f === 'low') return this.db.stockOf(i.id) <= i.minStock && this.db.stockOf(i.id) > 0;
      if (f === 'out') return this.db.stockOf(i.id) <= 0;
      if (f === 'expiring') return this.db.batchesOf(i.id).some(b => b.qty > 0 && daysUntil(b.expiry) <= 90);
      return true;
    }).sort((a, b) => a.tradeName.localeCompare(b.tradeName, 'ar'));
  });

  stock(id: string) { return this.db.stockOf(id); }
  batches(id: string) { return this.db.batchesOf(id); }
  supplierName(id?: string) { return this.db.suppliers().find(s => s.id === id)?.name ?? '—'; }

  nearestExpiry(id: string): string | null {
    const bs = this.db.batchesOf(id).filter(b => b.qty > 0);
    return bs.length ? bs[0].expiry : null;
  }

  importOpen = signal(false);
  importBusy = signal(false);
  importFile = signal('');
  importResult = signal<ImportResult | null>(null);
  templateHeaders = TEMPLATE_HEADERS;

  priceOpen = signal(false);
  priceBusy = signal(false);
  priceFile = signal('');
  pricePreview = signal<PricePreview | null>(null);

  openPrices() {
    this.pricePreview.set(null);
    this.priceFile.set('');
    this.priceBusy.set(false);
    this.priceOpen.set(true);
  }

  closePrices() { this.priceOpen.set(false); }

  downloadPriceTemplate() {
    const blob = new Blob([priceTemplateCsv()], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'اسعار-الأصناف.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async onPriceFile(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.priceBusy.set(true);
    this.pricePreview.set(null);
    try {
      const pv = await previewPriceFile(file, this.db.items());
      this.priceFile.set(file.name);
      this.pricePreview.set(pv);
    } catch (e) {
      this.toast.show((e as Error).message || 'مش قادر أقرأ الملف', 'err');
    } finally {
      this.priceBusy.set(false);
    }
  }

  applyPrices() {
    const pv = this.pricePreview();
    const u = this.auth.user();
    if (!pv || !pv.matches.length || !u) return;
    try {
      const res = this.db.updatePrices(
        pv.matches.map(m => ({ itemId: m.itemId, newPrice: m.newPrice, newBuyPrice: m.newBuyPrice })),
        u.name, u.id,
      );
      this.toast.show(`اتحدّث سعر ${res.changed} صنف — كل تغيير مسجل في سجل الحركات`, 'ok');
      this.closePrices();
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    }
  }

  openImport() {
    this.importResult.set(null);
    this.importFile.set('');
    this.importBusy.set(false);
    this.importOpen.set(true);
  }

  closeImport() { this.importOpen.set(false); }

  downloadTemplate() {
    const rows = templateCsv().replace(/^\uFEFF/, '').split('\r\n').map(line => line.split(','));
    downloadCsv('قالب-استيراد-الأصناف.csv', rows);
  }

  async onImportFile(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    if (!file) return;
    this.importBusy.set(true);
    this.importResult.set(null);
    try {
      const existing = new Set(this.db.items().map(i => i.barcode).filter(Boolean));
      const res = await parseItemsFile(file, { existingBarcodes: existing });
      this.importFile.set(file.name);
      this.importResult.set(res);
      if (!res.rows.length) this.toast.show('مفيش صفوف صالحة في الملف — شوف المشاكل تحت', 'err');
    } catch (e) {
      this.toast.show((e as Error)?.message || 'مش قادر أقرأ الملف', 'err');
    } finally {
      this.importBusy.set(false);
      input.value = '';
    }
  }

  runImport() {
    const res = this.importResult();
    if (!res || !res.rows.length) return;
    const u = this.auth.user();
    const out = this.db.importItems({ rows: res.rows, userName: u?.name ?? '', userId: u?.id ?? '' });
    this.closeImport();
    this.importResult.set(null);
    this.toast.show(`تم استيراد ${out.items} صنف و${out.batches} تشغيلة افتتاحية`);
  }

  openNew() {
    this.form = { ...BLANK, id: '', category: this.cat() || '' };
    this.editing.set(this.form);
  }

  openEdit(i: Item) {
    this.form = { ...i };
    this.editing.set(this.form);
  }

  openBatches(i: Item) { this.viewing.set(i); }

  genBarcode() {
    this.form.barcode = '622' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
  }

  save() {
    if (!this.form.tradeName.trim()) { this.toast.show('اكتب الاسم التجاري', 'err'); return; }
    if (!this.form.sellPrice || this.form.sellPrice <= 0) { this.toast.show('سعر البيع مطلوب', 'err'); return; }
    if (this.form.barcode && this.db.items().some(i => i.barcode === this.form.barcode && i.id !== this.form.id)) {
      this.toast.show('الباركود مستخدم في صنف تاني', 'err');
      return;
    }
    const opening = !this.form.id && (this.openQty ?? 0) > 0;
    if (opening && !this.openExpiry) { this.toast.show('اكتب تاريخ انتهاء الرصيد الافتتاحي', 'err'); return; }
    const item: Item = { ...this.form, id: this.form.id || uid('it-'), active: true };
    this.db.saveItem(item);
    if (opening) {
      const u = this.auth.user();
      try {
        this.db.addOpeningBatch({
          itemId: item.id,
          batchNo: this.openBatchNo,
          expiry: this.openExpiry,
          qty: +this.openQty!,
          buyPrice: +(this.openBuy ?? 0),
          userName: u?.name ?? '',
          userId: u?.id,
        });
        this.toast.show(`تم حفظ الصنف وإدخال ${this.openQty} كرصيد افتتاحي`, 'ok');
      } catch (e) {
        this.toast.show('اتحفظ الصنف بس الرصيد الافتتاحي ما دخلش: ' + (e as Error).message, 'err');
      }
    } else {
      this.toast.show('تم حفظ الصنف', 'ok');
    }
    this.openBatchNo = '';
    this.openExpiry = '';
    this.openQty = null;
    this.openBuy = null;
    this.editing.set(null);
  }

  remove(i: Item) {
    if (!confirm(`إيقاف «${i.tradeName}»؟ مش هيظهر في الكاشير لكن تاريخه هيفضل محفوظ.`)) return;
    this.db.deleteItem(i.id);
    this.toast.show('تم إيقاف الصنف', 'ok');
  }

  restore(i: Item) {
    this.db.restoreItem(i.id);
    this.toast.show('تم إرجاع الصنف', 'ok');
  }

  exportCsv() {
    const canSeeCost = this.auth.can('profit');
    const rows: (string | number)[][] = [
      ['الصنف', 'المادة الفعالة', 'الباركود', 'التصنيف', 'الوحدة', 'سعر البيع', ...(canSeeCost ? ['سعر الشراء'] : []), 'المخزون', 'الحد الأدنى'],
      ...this.list().map(i => [i.tradeName, i.scientificName, i.barcode, i.category, i.unit, i.sellPrice, ...(canSeeCost ? [i.buyPrice ?? 'غير معروف'] : []), this.stock(i.id), i.minStock]),
    ];
    downloadCsv('الاصناف.csv', rows);
  }
}
