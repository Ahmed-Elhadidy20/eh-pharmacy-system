import { Component, computed, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { findReceivingItems } from '../core/receive-search';
import { ReceiveScanner } from '../shared/receive-scanner';
import { Item, Supplier } from '../core/models';
import { Toast } from '../core/toast';
import { money, todayISO } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';

/**
 * شاشة استلام الأصناف: امسح باركود (عادي أو GS1 DataMatrix) → اكتب الكمية اللي استلمتها
 * → المخزون بيزيد أوتوماتيك على التشغيلة الصح، والحركة بتتسجل باسم المستخدم والوقت والمورد.
 */
@Component({
  selector: 'app-receive',
  imports: [FormsModule, Icon, Picker, ReceiveScanner],
  template: `
    <div class="recv">
      <div class="head">
        <h2>استلام أصناف</h2>
      </div>

      <section class="card">
        <div class="card-body stack">
          <div class="field">
            <label for="receiving-query">اسم الصنف أو الباركود</label>
            <div class="scan-row">
              <input #barcodeInput id="receiving-query"
                [ngModel]="query()" (ngModelChange)="changeQuery($event)"
                (keydown.enter)="lookup()" placeholder="اكتب الاسم أو الباركود" autocomplete="off" inputmode="search">
              <button class="btn" type="button" (click)="lookup()">بحث</button>
              <button class="btn ghost scan-open" type="button" (click)="openScanner()" aria-label="مسح الباركود بالكاميرا" title="مسح الباركود بالكاميرا"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3.2"/></svg></button>
            </div>
            @if (scanNote()) { <div class="tiny muted" role="status" style="margin-top:6px">{{ scanNote() }}</div> }
          </div>

          @if (item(); as it) {
            <div class="picked">
              <div>
                <div class="small" style="font-weight:800">{{ it.tradeName }}</div>
                <div class="tiny muted">{{ it.scientificName }} · {{ it.unit }} · المتاح الآن {{ available() }} {{ it.unit }}</div>
              </div>
              <button class="icon-btn" (click)="clearItem()" title="إلغاء الاختيار"><app-icon name="close" [size]="15" /></button>
            </div>

            <div class="grid2">
              <div class="field">
                <label>استلمت كام؟ ({{ it.unit }})</label>
                <input class="num" type="number" min="1" step="1" [(ngModel)]="qty" (keydown.enter)="save()">
              </div>
              @if (auth.can('profit')) {
                <div class="field">
                  <label>سعر الشراء للوحدة</label>
                  <input class="num" type="number" min="0" step="0.01" [(ngModel)]="buyPrice">
                </div>
              }
              <div class="field">
                <label>رقم التشغيلة</label>
                <input [(ngModel)]="batchNo" placeholder="B1234">
              </div>
              <div class="field">
                <label>تاريخ الانتهاء (مطلوب)</label>
                <input type="date" required [min]="minExpiry" [(ngModel)]="expiry">
              </div>
              <div class="field" style="grid-column:1/-1">
                <label>المورد (اختياري)</label>
                <app-picker [options]="supplierOptions()" [value]="supplierId()" (valueChange)="supplierId.set($event)" placeholder="اختار المورد…" />
              </div>
            </div>

            <div class="row between" style="margin-top:4px">
              @if (auth.can('profit')) {
                <div class="tiny muted">القيمة: <b class="num">{{ money(qty * buyPrice) }}</b></div>
              }
              <button class="btn" [disabled]="saving()" (click)="save()">تسجيل الاستلام</button>
            </div>
          } @else {
            @if (results().items.length) {
              <div class="results" aria-label="نتائج البحث في الأصناف">
                <div class="tiny muted">{{ results().items.length }} نتيجة. اختار الصنف المطابق للعبوة.</div>
                @for (hit of results().items.slice(0,20); track hit.id) {
                  <button type="button" class="result" (click)="chooseResult(hit)">
                    <b class="small">{{ hit.tradeName }}</b>
                    <span class="tiny muted">{{ hit.scientificName }} · {{ hit.category }} · {{ hit.unit }}</span>
                    @if (hit.barcode) { <span class="tiny muted num" dir="ltr">{{ hit.barcode }}</span> }
                  </button>
                }
                @if (results().items.length > 20) { <div class="tiny muted">فيه نتائج أكتر. اكتب الاسم بالتفصيل أو الباركود الكامل.</div> }
              </div>
            } @else if (!query().trim()) {
              <div class="hint tiny muted">اكتب اسم الصنف واختاره من النتائج، أو اكتب أو امسح الباركود الموجود على العبوة.</div>
            }
          }
        </div>
      </section>

      <section class="card" style="margin-top:12px">
        <div class="card-head"><h3>{{ db.canReadAudit ? 'استلامات النهاردة' : 'استلامات الجلسة دي' }}</h3><span class="tiny muted">{{ today().length }} حركة</span></div>
        <div class="card-body">
          @if (today().length) {
            <div class="log">
              @for (r of today(); track r.id) {
                <div class="log-row">
                  <div class="grow">
                    <div class="small" style="font-weight:700">{{ r.entityRef }}</div>
                    <div class="tiny muted">{{ r.details }}</div>
                  </div>
                  <div class="tiny muted">{{ r.userName }} · {{ time(r.at) }}</div>
                </div>
              }
            </div>
          } @else {
            <div class="tiny muted">{{ db.canReadAudit ? 'مفيش استلامات مسجلة النهاردة.' : 'مفيش استلامات مسجلة في الجلسة دي.' }}</div>
          }
        </div>
      </section>
      @if (scannerOpen()) { <app-receive-scanner (readCode)="onCameraCode($event)" (dismissed)="closeScanner()" /> }
    </div>
  `,
  styles: [`
    .recv{display:flex;flex-direction:column;gap:12px;max-width:820px;margin:0 auto;padding:14px}
    .head{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .head h2{font-size:19px;font-weight:800;margin:0}
    .scan-row{display:flex;gap:8px}
    .scan-row input{flex:1;min-width:0;font-size:16px}
    .scan-open{flex:0 0 auto;padding-inline:10px}
    .results{display:grid;gap:6px;max-height:310px;overflow:auto}
    .result{display:flex;flex-direction:column;align-items:flex-start;gap:3px;width:100%;text-align:start;background:#fff;color:inherit;border:1px solid #dce6e7;border-radius:10px;padding:9px 11px}
    .result:hover,.result:focus-visible{border-color:#0f766e;background:#f0faf8}
    .picked{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#e6f5f3;border:1px solid #b7e4df;border-radius:12px;padding:10px 12px}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    @media(max-width:560px){.grid2{grid-template-columns:1fr}}
    .hint{background:#f8fafa;border:1px dashed #cbd5e1;border-radius:12px;padding:12px;line-height:1.7}
    .log{display:flex;flex-direction:column}
    .log-row{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px dashed #e8eef1}
    .log-row:last-child{border-bottom:none}
  `],
})
export class ReceivePage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  @ViewChild('barcodeInput') barcodeInput?: ElementRef<HTMLInputElement>;

  money = money;
  minExpiry = todayISO();
  query=signal('');
  scannerOpen=signal(false);
  private cameraQuery=signal(false);
  results=computed(()=>findReceivingItems(this.db.items(),this.query(),this.cameraQuery()));
  qty = 1;
  buyPrice = 0;
  batchNo = '';
  expiry = '';
  item = signal<Item | null>(null);
  scanNote = signal('');
  supplierId = signal('');
  saving = signal(false);

  supplierOptions = computed(() =>
    this.db.suppliers().map((s: Supplier) => ({ value: s.id, label: s.name })));

  available = computed(() => {
    const it = this.item();
    return it ? this.db.stockOf(it.id) / Math.max(1, it.unitsPerBox ?? 1) : 0;
  });

  today = computed(() => {
    const day = todayISO();
    return this.db.canReadAudit ? this.db.auditLog().filter(a => a.action === 'stock.receive' && a.at.slice(0, 10) === day) : this.db.sessionReceipts();
  });

  time(iso: string) {
    return new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  }

  changeQuery(value:string) {
    this.cameraQuery.set(false);
    this.query.set(value);
    this.item.set(null);
    this.batchNo='';
    this.expiry='';
    this.scanNote.set('');
  }

  lookup() {
    if (!this.query().trim()) return;
    const found=this.results();
    if(found.exactBarcode&&found.items.length===1) {this.pick(found.items[0],found.gs1);return;}
    this.item.set(null);
    this.scanNote.set(found.items.length?(found.exactBarcode?'الباركود مرتبط بأكتر من صنف. اختار المطابق للعبوة.':''):
      'مفيش صنف مطابق. راجع الاسم أو الباركود.');
  }

  chooseResult(hit:Item) {
    const current=this.results();
    if(current.items.some(i=>i.id===hit.id)) this.pick(hit,current.gs1);
  }

  openScanner() {if(this.auth.can('receive'))this.scannerOpen.set(true);}
  closeScanner(){this.scannerOpen.set(false);this.barcodeInput?.nativeElement?.focus();}
  onCameraCode(value:string) {
    this.scannerOpen.set(false);
    this.changeQuery(value);
    this.cameraQuery.set(true);
    this.lookup();
  }

  private pick(it: Item, gs1?: { batch?: string; expiryAi17?: string } | null) {
    this.item.set(it);
    this.query.set(it.tradeName);
    this.scanNote.set('');
    this.qty = 1;
    this.buyPrice = this.auth.can('profit') ? it.buyPrice : 0;
    this.batchNo = gs1?.batch || '';
    this.expiry = gs1?.expiryAi17 || '';
    this.supplierId.set('');
    if (this.expiry) this.scanNote.set('اتقرأ تاريخ الصلاحية من الباركود، راجعه مع العبوة قبل التسجيل');
    setTimeout(() => this.barcodeInput?.nativeElement?.blur(), 0);
  }

  clearItem() {
    this.item.set(null);
    this.changeQuery('');
    setTimeout(() => this.barcodeInput?.nativeElement?.focus(), 0);
  }

  async save() {
    const it = this.item();
    if (!it || this.saving() || !this.auth.can('receive')) return;
    if (!this.expiry) { this.toast.show('اكتب تاريخ الصلاحية من العبوة الأول', 'err'); return; }
    if (!(this.qty > 0)) { this.toast.show('اكتب كمية أكبر من صفر', 'err'); return; }
    this.saving.set(true);
    try {
      await this.db.receiveStock({
        itemId: it.id,
        qty: Number(this.qty),
        batchNo: this.batchNo,
        expiry: this.expiry,
        supplierId: this.supplierId() || undefined,
        ...(this.auth.can('profit') ? { buyPrice: Number(this.buyPrice) } : {}),
        userName: this.auth.user()?.name ?? '',
        userId: this.auth.user()?.id ?? '',
      });
      this.toast.show(`تم استلام ${this.qty} ${it.unit} من «${it.tradeName}»`, 'ok');
      this.clearItem();
      setTimeout(() => this.barcodeInput?.nativeElement?.focus(), 30);
    } catch (e) {
      this.toast.show((e as Error).message || 'مقدرتش أسجل الاستلام', 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
