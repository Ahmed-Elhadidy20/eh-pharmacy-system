import { Component, Input } from '@angular/core';
import { Sale, Settings } from '../core/models';
import { fmtDateTime, money, paymentLabel } from '../core/util';

@Component({
  selector: 'app-receipt',
  template: `
    <div class="receipt receipt-print">
      <h4>{{ settings.storeName }}</h4>
      <div class="r-center tiny">{{ settings.address }}</div>
      @if (settings.phone) { <div class="r-center tiny">ت: {{ settings.phone }}</div> }
      <div class="r-line"></div>
      <div class="row between tiny">
        <span>فاتورة: {{ sale.invoiceNo }}</span>
        <span>{{ when }}</span>
      </div>
      <div class="tiny">الكاشير: {{ sale.userName }}</div>
      @if (sale.customerName) { <div class="tiny">العميل: {{ sale.customerName }}</div> }
      <div class="r-line"></div>
      <table>
        <thead>
          <tr><th>الصنف</th><th class="center">كمية</th><th class="center">سعر</th><th class="center">إجمالي</th></tr>
        </thead>
        <tbody>
          @for (l of sale.lines; track l.itemId + l.batchId) {
            <tr>
              <td>{{ l.name }}</td>
              <td class="center">{{ l.qty }}@if (l.unitLabel) { <span class="tiny"> {{ l.unitLabel }}</span> }</td>
              <td class="center">{{ money(l.price) }}</td>
              <td class="center">{{ money(l.netTotal ?? (l.qty * l.price)) }}</td>
            </tr>
          }
        </tbody>
      </table>
      <div class="r-line"></div>
      <div class="row between"><span>الإجمالي قبل الخصم</span><span>{{ money(sale.subtotal) }}</span></div>
      @if (sale.discount) { <div class="row between"><span>الخصم</span><span>-{{ money(sale.discount) }}</span></div> }
      <div class="row between r-total"><span>الإجمالي</span><span>{{ total }}</span></div>
      @if (pays.length > 1) {
        @for (p of pays; track $index) {
          <div class="row between"><span>دفع {{ payLabelFor(p.method) }}</span><span>{{ money(p.amount) }}</span></div>
        }
        <div class="row between"><span>إجمالي المدفوع</span><span>{{ tendered }}</span></div>
      } @else {
        <div class="row between"><span>طريقة الدفع</span><span>{{ payLabel }}</span></div>
      }
      @if (sale.payment === 'cash') {
        <div class="row between"><span>المستلم من العميل</span><span>{{ tendered }}</span></div>
        <div class="row between"><span>الباقي للعميل</span><span>{{ change }}</span></div>
      }
      <div class="r-line"></div>
      <div class="r-center tiny">{{ settings.receiptFooter }}</div>
    </div>
  `,
})
export class ReceiptView {
  money = money;
  @Input({ required: true }) sale!: Sale;
  @Input({ required: true }) settings!: Settings;
  get when(): string { return fmtDateTime(this.sale.createdAt); }
  get total(): string { return money(this.sale.total); }
  get payLabel(): string { return paymentLabel(this.sale.payment); }
  get pays(): { method: string; amount: number }[] { return this.sale.payments ?? []; }
  payLabelFor(method: string): string { return paymentLabel(method as never); }
  /** اللي اتمنح فعليًا من العميل: مجموع الدفعات، أو المدفوع + الباقي للفواتير القديمة */
  get tendered(): string {
    const pays = this.sale.payments ?? [];
    const sum = pays.reduce((a, p) => a + p.amount, 0);
    return money(pays.length ? sum : (this.sale.paid || 0) + (this.sale.change || 0));
  }
  get change(): string { return money(this.sale.change || 0); }
}
