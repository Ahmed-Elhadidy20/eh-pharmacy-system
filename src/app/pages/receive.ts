import { Component, computed, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { parseGs1, matchByGs1 } from '../core/datamatrix';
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
  imports: [FormsModule, RouterLink, Icon, Picker],
  template: `
    <div class="recv">
      <div class="head">
        <h2>استلام أصناف</h2>
        @if (auth.can('sell')) { <a class="btn ghost sm" routerLink="/pos">رجوع للكاشير</a> }
      </div>

      <section class="card">
        <div class="card-body stack">
          <div class="field">
            <label>باركود الصنف</label>
            <div class="scan-row">
              <input #barcodeInput
                [(ngModel)]="barcode"
                (keydown.enter)="lookup()"
                placeholder="امسح الباركود أو اكتبه"
                autocomplete="off"
                inputmode="numeric">
              <button class="btn" (click)="lookup()">بحث</button>
            </div>
            @if (scanNote()) { <div class="tiny muted" style="margin-top:6px">{{ scanNote() }}</div> }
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
            <div class="hint tiny muted">امسح باركود الصنف اللي وصل، وبعدها اكتب الكمية. الكمية بتتضاف على المخزون فورًا.</div>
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
    </div>
  `,
  styles: [`
    .recv{display:flex;flex-direction:column;gap:12px;max-width:820px;margin:0 auto;padding:14px}
    .head{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .head h2{font-size:19px;font-weight:800;margin:0}
    .scan-row{display:flex;gap:8px}
    .scan-row input{flex:1;min-width:0;font-size:16px}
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
  barcode = '';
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

  lookup() {
    const code = (this.barcode || '').trim();
    if (!code) return;
    this.scanNote.set('');
    const items = this.db.items().filter(i => i.active);
    const gs1 = parseGs1(code);
    const hit = gs1 ? matchByGs1(gs1, items) : items.find(i => i.barcode === code);
    if (!hit) {
      this.item.set(null);
      this.scanNote.set('مفيش صنف بالباركود ده — اتأكد من الكود أو أضف الصنف الأول');
      return;
    }
    this.pick(hit, gs1);
  }

  private pick(it: Item, gs1?: { batch?: string; expiryAi17?: string } | null) {
    this.item.set(it);
    this.barcode = it.barcode || '';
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
    this.barcode = '';
    this.scanNote.set('');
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
