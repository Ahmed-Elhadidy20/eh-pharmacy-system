import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DraftClaim, InsurancePlan } from '../core/models';
import { Db } from '../core/store';
import { Auth } from '../core/auth';
import { Toast } from '../core/toast';
import { money, round2 } from '../core/util';

@Component({
  selector: 'app-insurance', imports: [FormsModule],
  template: `
    <section class="stack">
      <h1>التعاقدات والتأمين</h1>
      <p class="notice">سجل داخلي للديمو فقط. المطالبات مسودات، مفيش إرسال لشركة تأمين أو تغيير لإجمالي الفاتورة. متدخلش بيانات مرضى حقيقية.</p>
      @if (failed()) { <p role="alert">تعذر تحميل البيانات.</p> }
      <button type="button" class="btn ghost" (click)="load()" [disabled]="busy()">تحديث</button>
      @if (auth.can('settings')) {
        <form class="card card-pad stack" (ngSubmit)="savePlan()">
          <h3>جهة تعاقد جديدة</h3>
          <label class="field">اسم الجهة<input name="plan-name" [(ngModel)]="name" maxlength="100" required></label>
          <label class="field">نسبة خصم التعاقد (%)<input name="percent" type="number" [(ngModel)]="percent" min="0" max="100" step="0.01" required></label>
          <button class="btn" [disabled]="busy()">حفظ الجهة</button>
        </form>
      }
      <div class="card card-pad stack">
        <h3>جهات التعاقد</h3>
        @for (p of plans(); track p.id) { <div class="row between"><span>{{ p.name }}</span><b>{{ p.discountPercent }}٪</b></div> }
        @empty { <p class="muted">مفيش جهات مسجلة.</p> }
      </div>
      <form class="card card-pad stack" (ngSubmit)="saveClaim()">
        <h3>مسودة مطالبة</h3>
        <label class="field">الجهة<select name="plan" [(ngModel)]="planId" required><option value="">اختر الجهة</option>@for (p of plans(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }</select></label>
        <label class="field">الفاتورة<select name="invoice" [(ngModel)]="invoiceId" required><option value="">اختر الفاتورة</option>@for (s of invoices(); track s.id) { <option [value]="s.id">{{ s.invoiceNo }} · {{ money(s.total) }}</option> }</select></label>
        <label class="field">القيمة التقديرية للمطالبة بعد خصم التعاقد<input name="estimate" [value]="money(estimate())" readonly></label>
        <button class="btn" [disabled]="busy() || !planId || !invoiceId">حفظ المسودة</button>
      </form>
      <div class="card card-pad stack">
        <h3>سجل مسودات المطالبات</h3>
        @for (c of claims(); track c.id) { <div class="row between wrap"><span>{{ c.invoiceNo }} · {{ c.planName }} · {{ c.discountPercent }}٪</span><b>{{ money(c.estimate) }}</b></div> }
        @empty { <p class="muted">مفيش مطالبات مسجلة.</p> }
      </div>
    </section>
  `,
})
export class InsurancePage {
  private db = inject(Db);
  private toast = inject(Toast);
  auth = inject(Auth);
  readonly plans = signal<InsurancePlan[]>([]);
  readonly claims = signal<DraftClaim[]>([]);
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly invoices = this.db.validSales;
  readonly money = money;
  name = '';
  percent: number | null = null;
  planId = '';
  invoiceId = '';

  ngOnInit() { void this.load(); }
  async load() {
    this.busy.set(true);
    this.failed.set(false);
    try { const data = await this.db.insuranceRecords(); this.plans.set(data.plans); this.claims.set(data.claims); }
    catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
  estimate() {
    const plan = this.plans().find(p => p.id === this.planId);
    const invoice = this.invoices().find(s => s.id === this.invoiceId);
    return plan && invoice ? round2(round2(Math.max(0, invoice.total - invoice.returnedTotal)) * (100 - plan.discountPercent) / 100) : 0;
  }
  async savePlan() {
    if (this.busy() || this.percent === null) return;
    this.busy.set(true);
    try { await this.db.addInsurancePlan(this.name, this.percent); this.name = ''; this.percent = null; await this.load(); this.toast.show('اتحفظت جهة التعاقد', 'ok'); }
    catch (e) { this.toast.show((e as Error).message, 'err'); }
    finally { this.busy.set(false); }
  }
  async saveClaim() {
    if (this.busy()) return;
    this.busy.set(true);
    try { await this.db.addInsuranceClaim(this.planId, this.invoiceId); this.invoiceId = ''; await this.load(); this.toast.show('اتحفظت المسودة', 'ok'); }
    catch (e) { this.toast.show((e as Error).message, 'err'); }
    finally { this.busy.set(false); }
  }
}
