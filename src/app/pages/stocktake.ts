import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Item, Stocktake } from '../core/models';
import { fmtDate, money } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';

@Component({
  selector: 'app-stocktake',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div class="row between wrap">
        <div>
          <h1>الجرد والتسويات</h1>
          <p class="muted small">
            {{ items().length }} صنف — اعتمد الجرد الفعلي مرة واحدة، أو سجّل تالف/منتهي بسببه.
          </p>
        </div>
        <div class="pill-tabs">
          <button [class.active]="tab() === 'count'" (click)="tab.set('count')">جرد فعلي</button>
          <button [class.active]="tab() === 'writeoff'" (click)="tab.set('writeoff')">تسويات</button>
          <button [class.active]="tab() === 'log'" (click)="tab.set('log')">السجل ({{ history().length }})</button>
        </div>
      </div>

      @if (tab() === 'count') {
        <div class="card">
          <div class="row wrap" style="gap:8px">
            <div class="field grow" style="min-width:220px">
              <label class="tiny">بحث</label>
              <input [(ngModel)]="query" placeholder="اسم الصنف أو الباركود">
            </div>
            <div class="field" style="width:170px">
              <label class="tiny">التصنيف</label>
              <app-picker [options]="catOptions()" [value]="category" (valueChange)="category = $event" placeholder="التصنيف…" />
            </div>
          </div>

          <div class="table-wrap" style="margin-top:10px">
            <table class="count-table">
              <thead>
                <tr><th>الصنف</th><th>رصيد النظام</th><th>المعدود فعليًا</th><th>الفرق</th><th>تشغيلة الزيادة</th></tr>
              </thead>
              <tbody>
                @for (i of filtered(); track i.id) {
                  <tr>
                    <td>
                      <div class="small" style="font-weight:700">{{ i.tradeName }}</div>
                      <div class="tiny muted num">{{ i.barcode }}</div>
                    </td>
                    <td class="num" data-l="رصيد النظام">{{ stock(i.id) }} <span class="tiny muted">{{ unitOf(i) }}</span></td>
                    <td data-l="المعدود">
                      <input class="num" style="width:110px" type="number" min="0" step="1"
                        [ngModel]="counted()[i.id]" (ngModelChange)="setCounted(i.id, $event)" [placeholder]="stock(i.id).toString()">
                    </td>
                    <td data-l="الفرق">
                      @if (diffOf(i) !== null) {
                        <span class="badge" [class.ok]="diffOf(i) === 0" [class.warn]="diffOf(i)! > 0" [class.danger]="diffOf(i)! < 0">
                          {{ diffOf(i)! > 0 ? '+' : '' }}{{ diffOf(i) }}
                        </span>
                      } @else { <span class="muted tiny">—</span> }
                    </td>
                    <td data-l="تشغيلة الزيادة">
                      @if (diffOf(i)! > 0) {
                        <select class="num" style="width:100%;max-width:190px" [ngModel]="posPick()[i.id]?.batchId ?? ''" (ngModelChange)="setPosBatch(i.id, $event)">
                          <option value="">— اختر تشغيلة —</option>
                          @for (b of posBatches(i.id); track b.id) {
                            <option [value]="b.id">{{ b.batchNo }} — {{ b.expiry }}</option>
                          }
                          <option value="__new">تشغيلة جديدة (اكتب صلاحيتها)</option>
                        </select>
                        @if (posPick()[i.id]?.batchId === '__new') {
                          <div class="row" style="gap:6px;margin-top:6px">
                            <input style="width:110px" [ngModel]="posPick()[i.id]?.batchNo ?? ''" (ngModelChange)="setPosBatchNo(i.id, $event)" placeholder="رقم التشغيلة">
                            <input type="date" style="width:140px" [ngModel]="posPick()[i.id]?.expiry ?? ''" (ngModelChange)="setPosExpiry(i.id, $event)">
                          </div>
                        }
                        @if (!posPick()[i.id]?.batchId) { <div class="tiny" style="color:#b45309;margin-top:4px">من غير اختيار، الكمية تروح المراجعة ومش هتدخل المخزون</div> }
                      } @else { <span class="muted tiny">—</span> }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="muted">مفيش أصناف مطابقة</td></tr>
                }
              </tbody>
            </table>
          </div>

          <div class="row between wrap" style="margin-top:12px;gap:10px">
            <div class="field grow" style="min-width:240px">
              <label class="tiny">ملاحظة على الجرد (اختياري)</label>
              <input [(ngModel)]="note" placeholder="مثال: جرد نهاية الشهر">
            </div>
            <div class="row" style="gap:8px">
              <span class="small muted">أصناف بفرق: <b>{{ changedCount() }}</b></span>
              <button class="btn ghost" (click)="clearCounted()" [disabled]="!changedCount()">مسح</button>
              <button class="btn" (click)="submitCount()" [disabled]="!changedCount() || saving() || !auth.can('items.edit')">
                <app-icon name="check" [size]="16" /> اعتماد الجرد
              </button>
            </div>
          </div>
          @if (!auth.can('items.edit')) {
            <div class="notice" style="margin-top:10px">حسابك مش مسموح له يعتمد جرد.</div>
          }
        </div>
      }

      @if (tab() === 'writeoff') {
        <div class="card">
          <h3 style="margin-bottom:10px">تسوية تالف أو منتهي</h3>
          <div class="row wrap" style="gap:10px">
            <div class="field grow" style="min-width:240px">
              <label class="tiny">الصنف</label>
              <app-picker [options]="itemOptions()" [value]="woItem" (valueChange)="woItem = $event" placeholder="اكتب اسم الصنف…" />
            </div>
            <div class="field" style="width:130px">
              <label class="tiny">الكمية</label>
              <input class="num" type="number" min="1" step="1" [(ngModel)]="woQty">
            </div>
            <div class="field grow" style="min-width:200px">
              <label class="tiny">السبب (نص حر — إلزامي)</label>
              <input [(ngModel)]="woReason" placeholder="مثال: تالف، فرق جرد، تصحيح إلغاء فاتورة">
            </div>
            <div class="field grow" style="min-width:200px">
              <label class="tiny">تفاصيل (اختياري)</label>
              <input [(ngModel)]="woNote" placeholder="مثال: علبة مفتوحة">
            </div>
            <label style="display:flex;gap:8px;align-items:center;font-size:13px;font-weight:600">
              <input type="checkbox" style="width:auto" [(ngModel)]="woTest">
              <span>أثر فحص</span>
            </label>
            <button class="btn" (click)="submitWriteOff()" [disabled]="!woItem || !(woQty > 0) || !woReason.trim() || saving() || !auth.can('items.edit')">
              <app-icon name="trash" [size]="15" /> تسجيل التسوية
            </button>
          </div>
          <div class="row wrap" style="gap:6px;margin-top:8px">
            <span class="tiny muted">اقتراحات سريعة:</span>
            @for (r of reasonOptions; track r.value) {
              <button class="chip" type="button" (click)="woReason = r.value">{{ r.label }}</button>
            }
          </div>
          <div class="tiny muted" style="margin-top:6px">السبب بيتسجل في سجل الحركات زي ما كتبته — اكتبه واضح عشان المدير يعرف الحركة دي ليه.</div>
        </div>
      }

      @if (tab() === 'log') {
        <div class="card">
          @for (d of history(); track d.id) {
            <div style="padding:10px 0;border-bottom:1px solid var(--border)">
              <div class="row between wrap">
                <div>
                  <b class="small">{{ d.type === 'writeoff' ? 'تسوية' : 'جرد' }} — {{ d.lines.length }} صنف</b>
                  @if (d.test) { <span class="badge warn" style="margin-inline-start:6px">أثر فحص</span> }
                  <span class="tiny muted"> · {{ date(d.createdAt) }} · {{ d.userName }}</span>
                  @if (d.note) { <div class="tiny muted">{{ d.note }}</div> }
                </div>
                <div class="tiny muted num">
                  بفرق {{ changedLines(d) }} صنف · قيمة {{ money(valueOf(d)) }}
                  @if (d.pendingCount) { <span class="badge warn" style="margin-inline-start:6px">{{ d.pendingCount }} مستني قرار</span> }
                  @if (auth.role() === 'admin') {
                    <button class="btn ghost sm" style="margin-inline-start:8px" [disabled]="!!testBusy()" (click)="toggleTest(d.id, !d.test)">
                      {{ d.test ? 'إلغاء أثر الفحص' : 'علّم أثر فحص' }}
                    </button>
                  }
                </div>
              </div>
              @for (l of pendingLines(d); track l.itemId) {
                <div class="row wrap" style="gap:8px;margin-top:8px;padding:8px;border:1px dashed #f59e0b;border-radius:10px">
                  <div class="small grow" style="min-width:180px">
                    <b>{{ l.name }}</b> — زيادة {{ l.diff }} {{ l.unit }} مستنية قرار
                  </div>
                  <select class="num" style="width:190px" [ngModel]="pendPick()[d.id + ':' + l.itemId] ?? ''" (ngModelChange)="setPendPick(d.id, l.itemId, $event)">
                    <option value="">— اختر تشغيلة —</option>
                    @for (b of posBatches(l.itemId); track b.id) { <option [value]="b.id">{{ b.batchNo }} — {{ b.expiry }}</option> }
                  </select>
                  <button class="btn sm" [disabled]="!pendPick()[d.id + ':' + l.itemId] || !!testBusy()" (click)="resolvePending(d.id, l.itemId, 'stock')">اعتماد على التشغيلة</button>
                  <button class="btn ghost sm" [disabled]="!!testBusy()" (click)="resolvePending(d.id, l.itemId, 'reject')">رفض الإدخال</button>
                </div>
              }
            </div>
          } @empty {
            <div class="empty"><span class="big">📋</span> مفيش جرد أو تسويات مسجلة</div>
          }
        </div>
      }
    </div>
  `,
})
export class StocktakePage {
  private db = inject(Db);
  auth = inject(Auth);
  private toast = inject(Toast);

  tab = signal<'count' | 'writeoff' | 'log'>('count');
  query = '';
  category = '';
  note = '';
  counted = signal<Record<string, number>>({});
  saving = signal(false);

  woItem = '';
  woQty = 1;
  woReason = '';
  woNote = '';
  /** تسوية تجريبية: مش داخلة في إجماليات الهالك */
  woTest = false;

  items = computed(() => this.db.items().filter(i => i.active).slice().sort((a, b) => a.tradeName.localeCompare(b.tradeName)));
  catOptions = () => [
    { value: '', label: 'كل التصنيفات' },
    ...this.categories().map(c => ({ value: c, label: c })),
  ];
  itemOptions = () => this.items().map(i => ({ value: i.id, label: i.tradeName, hint: `متاح ${this.stock(i.id)} ${this.unitOf(i)}` }));
  reasonOptions = ['تالف', 'منتهي الصلاحية', 'مرتجع للمورد', 'فرق جرد'].map(r => ({ value: r, label: r }));

  categories = computed(() => [...new Set(this.items().map(i => i.category))].sort());
  history = computed(() => this.db.stocktakes());

  filtered = computed(() => {
    const q = this.query.trim();
    return this.items().filter(i =>
      (!this.category || i.category === this.category) &&
      (!q || i.tradeName.includes(q) || i.scientificName.includes(q) || i.barcode.includes(q)));
  });

  stock(id: string) { return this.db.stockOf(id); }
  unitOf(i: Item) { return (i.unitsPerBox ?? 1) > 1 ? (i.smallUnit || 'وحدة') : i.unit; }
  date(d: string) { return fmtDate(d); }
  money(v: number) { return money(v); }

  setCounted(id: string, v: number) {
    const n = Number(v);
    const next = { ...this.counted() };
    if (v === null || v === undefined || (v as unknown as string) === '' || Number.isNaN(n)) delete next[id];
    else next[id] = Math.max(0, n);
    this.counted.set(next);
  }

  diffOf(i: Item): number | null {
    const c = this.counted()[i.id];
    if (c === undefined) return null;
    return Math.round((c - this.stock(i.id)) * 100) / 100;
  }

  changedCount() {
    return this.items().filter(i => { const d = this.diffOf(i); return d !== null && d !== 0; }).length;
  }

  posPick = signal<Record<string, { batchId?: string; batchNo?: string; expiry?: string }>>({});
  posBatches(itemId: string) {
    return this.db.batchesOf(itemId).filter(b => /^\d{4}-\d{2}-\d{2}$/.test((b.expiry || '').trim()));
  }
  setPosBatch(itemId: string, batchId: string) {
    this.posPick.update(m => ({ ...m, [itemId]: { ...(m[itemId] ?? {}), batchId } }));
  }
  setPosBatchNo(itemId: string, batchNo: string) {
    this.posPick.update(m => ({ ...m, [itemId]: { ...(m[itemId] ?? {}), batchNo } }));
  }
  setPosExpiry(itemId: string, expiry: string) {
    this.posPick.update(m => ({ ...m, [itemId]: { ...(m[itemId] ?? {}), expiry } }));
  }

  clearCounted() { this.counted.set({}); this.posPick.set({}); }

  async submitCount() {
    const lines = Object.entries(this.counted())
      .map(([itemId, countedQty]) => ({ itemId, countedQty }))
      .filter(l => { const s = this.stock(l.itemId); return Math.round((l.countedQty - s) * 100) / 100 !== 0; });
    if (!lines.length) return;
    this.saving.set(true);
    try {
      const positive: Record<string, { batchId?: string; newBatch?: { batchNo?: string; expiry?: string } }> = {};
      for (const l of lines) {
        const p = this.posPick()[l.itemId];
        if (!p?.batchId) continue;
        if (p.batchId === '__new') positive[l.itemId] = { newBatch: { batchNo: p.batchNo, expiry: p.expiry } };
        else positive[l.itemId] = { batchId: p.batchId };
      }
      const doc = this.db.applyStocktake(lines, {
        note: this.note, userName: this.auth.user()?.name ?? '—', userId: this.auth.user()?.id, positive,
      });
      const pending = doc.pendingCount ?? 0;
      this.toast.show(pending
        ? `اتعتمد الجرد — ${doc.lines.filter(l => l.diff !== 0).length} صنف، و${pending} صنف مستني قرار تشغيلة (ما دخلوش المخزون)`
        : `اتعتمد الجرد — ${doc.lines.filter(l => l.diff !== 0).length} صنف اتظبط`, pending ? 'err' : 'ok');
      this.counted.set({});
      this.posPick.set({});
      this.note = '';
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.saving.set(false);
    }
  }

  pendPick = signal<Record<string, string>>({});
  pendingLines(d: { lines: Array<{ itemId: string; name: string; unit: string; diff: number; pending?: boolean }> }) {
    return d.lines.filter(l => l.pending);
  }
  setPendPick(stocktakeId: string, itemId: string, batchId: string) {
    this.pendPick.update(m => ({ ...m, [stocktakeId + ':' + itemId]: batchId }));
  }
  async resolvePending(stocktakeId: string, itemId: string, action: 'stock' | 'reject') {
    const u = this.auth.user();
    if (!u || this.testBusy()) return;
    const batchId = this.pendPick()[stocktakeId + ':' + itemId] ?? '';
    this.testBusy.set(stocktakeId + itemId);
    try {
      await this.db.resolveStocktakeLine(stocktakeId, itemId,
        action === 'stock' ? { action: 'stock', batchId } : { action: 'reject' },
        u.name, u.id);
      this.toast.show(action === 'stock' ? 'دخلت المخزون على التشغيلة المختارة — اتسجل في السجل' : 'اترفض الإدخال — اتسجل في السجل', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.testBusy.set('');
    }
  }

  testBusy = signal<string>('');
  async toggleTest(id: string, test: boolean) {
    const u = this.auth.user();
    if (!u || this.testBusy()) return;
    this.testBusy.set(id);
    try {
      await this.db.markTestEffect({ kind: 'stocktake', id, test, userName: u.name, userId: u.id });
      this.toast.show(test ? 'اتعلّمت كأثر فحص — اتسجلت في السجل' : 'اتشال تعليم أثر الفحص — اتسجل في السجل', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.testBusy.set('');
    }
  }

  async submitWriteOff() {
    if (!this.woItem || !(this.woQty > 0)) return;
    this.saving.set(true);
    try {
      const reason = this.woReason + (this.woNote.trim() ? ' — ' + this.woNote.trim() : '');
      this.db.writeOff(this.woItem, this.woQty, reason, this.auth.user()?.name ?? '—', this.auth.user()?.id, this.woTest);
      this.toast.show(this.woTest ? 'اتسجلت التسوية كأثر فحص — مش داخلة في التقارير' : 'اتسجلت التسوية واتخصمت من المخزون', 'ok');
      this.woItem = ''; this.woQty = 1; this.woNote = ''; this.woTest = false;
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.saving.set(false);
    }
  }

  changedLines(d: Stocktake) { return d.lines.filter(l => l.diff !== 0).length; }
  valueOf(d: Stocktake) { return d.lines.reduce((a, l) => a + Math.abs(l.cost), 0); }
}
