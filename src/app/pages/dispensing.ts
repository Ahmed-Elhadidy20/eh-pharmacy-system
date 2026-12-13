import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Db } from '../core/store';
import { DispensingRecord } from '../core/models';
import { fmtDateTime } from '../core/util';

@Component({
  selector: 'app-dispensing',
  imports: [FormsModule],
  template: `
    <section class="stack">
      <div class="row between wrap">
        <div>
          <h1>سجل صرف الروشتات</h1>
          <p class="small muted">آخر 100 عملية صرف. نسخة تجريبية: استخدم بيانات وهمية فقط، والسجل مش بديل للسجل القانوني.</p>
        </div>
        <button class="btn ghost" type="button" (click)="load()" [disabled]="loading()">تحديث</button>
      </div>

      <div class="card card-pad stack">
        <div class="row wrap" style="gap:12px">
          <label class="field grow" style="min-width:240px">بحث
            <input [(ngModel)]="query" placeholder="رقم الفاتورة أو اسم المريض أو الطبيب أو رقم الروشتة" autocomplete="off">
          </label>
          <label class="row small" style="gap:8px;align-self:end">
            <input type="checkbox" style="width:auto" [(ngModel)]="onlyControlled"> المراقبة بس
          </label>
        </div>
        <div class="row wrap small muted" style="gap:14px">
          <span>عمليات: <b class="num">{{ filtered().length }}</b> من {{ records().length }}</span>
          <span>أصناف مراقبة: <b class="num">{{ controlledCount() }}</b></span>
        </div>
      </div>

      @if (loading()) { <p role="status">جارٍ تحميل السجل…</p> }
      @else if (failed()) { <p role="alert">تعذر تحميل السجل. راجع صلاحيات الدخول والاتصال وحاول تاني.</p> }
      @else {
        @for (record of filtered(); track record.id) {
          <article class="card card-pad stack">
            <div class="row between wrap">
              <h3>{{ record.invoiceNo }}</h3>
              <b class="small">{{ date(record.at) }}</b>
            </div>
            <div class="row wrap small" style="gap:14px">
              <span>صرف بمعرفة: <b>{{ record.pharmacistName }}</b></span>
              <span>المريض: <b>{{ record.patientName }}</b></span>
              <span>الطبيب: <b>{{ record.prescriberName }}</b></span>
              <span>الروشتة: <b>{{ record.prescriptionRef }}</b></span>
            </div>
            <table>
              <thead><tr><th>الصنف</th><th class="center">الكمية</th><th class="center">النوع</th></tr></thead>
              <tbody>
                @for (line of record.lines; track $index) {
                  <tr>
                    <td>{{ line.name }}</td>
                    <td class="center num">{{ line.qty }} {{ line.unit }}</td>
                    <td class="center">
                      @if (line.controlled) { <span class="badge danger">مراقب</span> }
                      @else { <span class="badge">روشتة</span> }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </article>
        } @empty {
          <p>{{ records().length ? 'مفيش نتائج مطابقة للبحث.' : 'مفيش عمليات صرف مسجلة.' }}</p>
        }
      }
    </section>
  `,
})
export class DispensingPage {
  private db = inject(Db);
  readonly records = signal<DispensingRecord[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly date = fmtDateTime;
  query = '';
  onlyControlled = false;

  readonly filtered = computed(() => {
    const q = this.query.trim().toLowerCase();
    return this.records().filter(record => {
      if (this.onlyControlled && !record.lines.some(line => line.controlled)) return false;
      if (!q) return true;
      const hay = [
        record.invoiceNo, record.patientName, record.prescriberName,
        record.prescriptionRef, record.pharmacistName,
        ...record.lines.map(line => line.name),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  });

  readonly controlledCount = computed(() =>
    this.records().reduce((sum, record) => sum + record.lines.filter(line => line.controlled).length, 0));

  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.failed.set(false);
    try { this.records.set(await this.db.dispensingRecords()); }
    catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }
}
