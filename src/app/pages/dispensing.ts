import { Component, inject, signal } from '@angular/core';
import { Db } from '../core/store';
import { DispensingRecord } from '../core/models';
import { fmtDateTime } from '../core/util';

@Component({
  selector: 'app-dispensing',
  template: `
    <section class="stack">
      <h1>سجل صرف الروشتات</h1>
      <p class="small muted">آخر 100 عملية. نسخة تجريبية: استخدم بيانات وهمية فقط. السجل مش بديل للسجل القانوني.</p>
      <button class="btn ghost" type="button" (click)="load()" [disabled]="loading()">تحديث</button>
      @if (loading()) { <p role="status">جارٍ تحميل السجل…</p> }
      @else if (failed()) { <p role="alert">تعذر تحميل السجل. راجع صلاحيات الدخول والاتصال وحاول تاني.</p> }
      @else {
        @for (record of records(); track record.id) {
          <article class="card card-pad stack">
            <h3>{{ record.invoiceNo }}</h3>
            <div class="row wrap small"><b>{{ date(record.at) }}</b><span>صرف بمعرفة: {{ record.pharmacistName }}</span></div>
            <div class="row wrap small"><span>المريض: {{ record.patientName }}</span><span>الطبيب: {{ record.prescriberName }}</span><span>الروشتة: {{ record.prescriptionRef }}</span></div>
            <ul>@for (line of record.lines; track $index) { <li>{{ line.name }}: {{ line.qty }} {{ line.unit }}</li> }</ul>
          </article>
        } @empty { <p>مفيش عمليات صرف مسجلة.</p> }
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

  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.failed.set(false);
    try { this.records.set(await this.db.dispensingRecords()); }
    catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }
}
