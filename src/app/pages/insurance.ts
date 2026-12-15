import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DraftClaim, InsurancePlan } from '../core/models';
import { Db } from '../core/store';
import { Auth } from '../core/auth';
import { Toast } from '../core/toast';
import { money, round2 } from '../core/util';
import { Picker } from '../shared/picker';

@Component({
  selector: 'app-insurance', imports: [FormsModule, Picker],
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
          <label class="field">نسبة تحمل الجهة (%)<input name="percent" type="number" [(ngModel)]="percent" min="0" max="100" step="0.01" required></label>
          <label class="field">الحد الأقصى للمطالبة (ج.م)<input name="limit" type="number" [(ngModel)]="maxLimit" min="1" step="0.5" required></label>
          <p class="small muted">تحمل العميل = {{ coPay() }}٪ من قيمة الفاتورة بعد المرتجعات، والمطالبة بتتقفل على الحد الأقصى.</p>
          <button class="btn" [disabled]="busy()">حفظ الجهة</button>
        </form>
      }
      <div class="card card-pad stack">
        <h3>جهات التعاقد</h3>
        @for (p of plans(); track p.id) {
          <div class="row between wrap">
            <span>{{ p.name }}</span>
            <span class="small">تحمل الجهة <b>{{ p.discountPercent }}٪</b> · تحمل العميل <b>{{ 100 - p.discountPercent }}٪</b> · حد أقصى <b>{{ money(p.maxLimit) }}</b></span>
          </div>
        }
        @empty { <p class="muted">مفيش جهات مسجلة.</p> }
      </div>
      <form class="card card-pad stack" (ngSubmit)="saveClaim()">
        <h3>مسودة مطالبة</h3>
        <div class="field">الجهة<app-picker [options]="planOptions()" [value]="planId" (valueChange)="planId = $event" placeholder="اكتب اسم الجهة…" /></div>
        <div class="field">الفاتورة<app-picker [options]="invoiceOptions()" [value]="invoiceId" (valueChange)="invoiceId = $event" placeholder="اكتب رقم الفاتورة…" /></div>
        <div class="row between small"><span>أساس المطالبة (صافي الفاتورة)</span><b class="num">{{ money(basis()) }}</b></div>
        <div class="row between small"><span>تحمل الجهة / تحمل العميل</span><b>{{ planPercent() }}٪ / {{ planCoPay() }}٪</b></div>
        <div class="row between small"><span>قيمة الجهة قبل الحد الأقصى</span><b class="num">{{ money(insurerEstimate()) }}</b></div>
        <div class="row between small"><span>الحد الأقصى للمطالبة</span><b class="num">{{ money(planLimit()) }}</b></div>
        <label class="field">المبلغ النهائي على الجهة<input name="estimate" [value]="money(estimate())" readonly></label>
        @if (capped()) { <p class="small" style="color:#b45309">المطالبة اتقفلت على الحد الأقصى — الباقي على العميل.</p> }
        <button class="btn" [disabled]="busy() || !planId || !invoiceId">حفظ المسودة</button>
      </form>
      <div class="card card-pad stack">
        <h3>سجل مسودات المطالبات</h3>
        @for (c of claims(); track c.id) {
          <div class="row between wrap">
            <span>{{ c.invoiceNo }} · {{ c.planName }} · تحمل العميل {{ c.coPayPercent }}٪@if (c.capped) { <span class="badge warn">مقفولة على الحد</span> }</span>
            <b class="num">{{ money(c.estimate) }} <span class="tiny muted">من {{ money(c.insurerEstimate) }}</span></b>
          </div>
        }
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
  maxLimit: number | null = null;
  planOptions = () => this.plans().map(p => ({ value: p.id, label: p.name }));
  invoiceOptions = () => this.invoices().map(x => ({ value: x.id, label: `${x.invoiceNo} · ${this.money(x.total)}` }));

  planId = '';
  invoiceId = '';

  coPay() { return this.percent === null ? 100 : round2(100 - this.percent); }
  private plan() { return this.plans().find(p => p.id === this.planId); }
  planPercent() { return this.plan()?.discountPercent ?? 0; }
  planCoPay() { return this.plan() ? round2(100 - this.plan()!.discountPercent) : 100; }
  planLimit() { return this.plan()?.maxLimit ?? 0; }
  basis() {
    const invoice = this.invoices().find(s => s.id === this.invoiceId);
    return invoice ? round2(Math.max(0, invoice.total - invoice.returnedTotal)) : 0;
  }
  insurerEstimate() { return round2(this.basis() * this.planPercent() / 100); }
  capped() { return this.plan() ? this.insurerEstimate() > this.planLimit() : false; }

  ngOnInit() { void this.load(); }
  async load() {
    this.busy.set(true);
    this.failed.set(false);
    try { const data = await this.db.insuranceRecords(); this.plans.set(data.plans); this.claims.set(data.claims); }
    catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
  estimate() {
    if (!this.plan()) return 0;
    return round2(Math.min(this.insurerEstimate(), this.planLimit()));
  }
  async savePlan() {
    if (this.busy() || this.percent === null || this.maxLimit === null) return;
    this.busy.set(true);
    try { await this.db.addInsurancePlan(this.name, this.percent, this.maxLimit); this.name = ''; this.percent = null; this.maxLimit = null; await this.load(); this.toast.show('اتحفظت جهة التعاقد', 'ok'); }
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
