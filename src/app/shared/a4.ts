import { AfterViewInit, Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { Customer, Sale, Settings } from '../core/models';
import { fmtDate, fmtDateTime, money, paymentLabel } from '../core/util';
import { Icon } from './icon';

/** سطر في كشف الحساب — نفس شكل db.customerStatement */
export interface StatementRow {
  date: string;
  type: string;
  ref: string;
  debit: number;
  credit: number;
  balance: number;
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CSS = `
*{box-sizing:border-box}
@page{size:A4;margin:12mm}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a;font-size:12px;direction:rtl}
.doc{width:186mm;margin:0 auto;padding:1mm 0}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;border-bottom:2.2px solid #0f766e;padding-bottom:4mm}
.brand{max-width:105mm}
.brand h1{font-size:20px;margin:0 0 2mm;color:#0f766e}
.brand .muted{color:#475569;font-size:11px;line-height:1.65}
.meta{text-align:left;min-width:58mm}
.meta .badge{display:inline-block;background:#0f766e;color:#fff;border-radius:5px;padding:1.6mm 4mm;font-size:13px;font-weight:700}
.meta table{font-size:11px;margin-top:2.5mm;border-collapse:collapse;margin-inline-start:auto}
.meta td{padding:0.5mm 0}
.meta td.k{color:#64748b;padding-left:3mm;white-space:nowrap}
.meta td.v{font-weight:600;white-space:nowrap}
.party{margin-top:4mm;border:1px solid #cbd5e1;border-radius:2mm;padding:3mm 4mm;display:flex;justify-content:space-between;gap:6mm;font-size:11.5px;background:#f8fafc}
.party b{font-size:12.5px;display:block;margin-bottom:0.8mm}
.party .k{color:#64748b;font-size:10.5px}
table.items{width:100%;border-collapse:collapse;margin-top:5mm;font-size:11.5px}
table.items th{background:#0f766e;color:#fff;padding:2.2mm 2mm;font-size:11px;font-weight:700;text-align:right}
table.items td{padding:2mm;border-bottom:1px solid #e2e8f0;vertical-align:top}
table.items tbody tr:nth-child(even) td{background:#f8fafc}
table.items tfoot td{padding:2.4mm 2mm;font-weight:700;border-top:1.5px solid #94a3b8;border-bottom:none;background:#fff}
.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.c{text-align:center}
.totals{margin-top:4mm;margin-inline-start:auto;width:82mm;font-size:12px}
.totals .row{display:flex;justify-content:space-between;padding:1.3mm 0}
.totals .row span:last-child{font-variant-numeric:tabular-nums;white-space:nowrap}
.totals .grand{border-top:2px solid #0f766e;margin-top:1mm;padding-top:2mm;font-size:15px;font-weight:800;color:#0f766e}
.totals .due{color:#b45309;font-weight:700}
.note{margin-top:4mm;font-size:11px;color:#475569;line-height:1.6}
.foot{margin-top:6mm;border-top:1px dashed #94a3b8;padding-top:3mm;color:#475569;font-size:10.5px;display:flex;justify-content:space-between;gap:6mm}
.sign{margin-top:9mm;display:flex;justify-content:space-between;gap:16mm;font-size:11px;color:#334155}
.sign div{border-top:1px solid #94a3b8;padding-top:2mm;width:58mm;text-align:center}
.empty{padding:8mm 0;text-align:center;color:#64748b;font-size:12px}
.voided{color:#b91c1c;font-weight:800;font-size:12px}
@media print{.doc{padding:0}}
`;

function brandBlock(settings: Settings): string {
  const contact = [settings.address, settings.phone ? `ت: ${settings.phone}` : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="brand">
      <h1>${esc(settings.storeName || 'صيدلية')}</h1>
      <div class="muted">${contact}</div>
      ${settings.taxNote ? `<div class="muted">${esc(settings.taxNote)}</div>` : ''}
    </div>`;
}

function doc(settings: Settings, title: string, metaRows: string, body: string): string {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="doc">
  <div class="top">
    ${brandBlock(settings)}
    <div class="meta"><span class="badge">${esc(title)}</span>${metaRows}</div>
  </div>
  ${body}
</div></body></html>`;
}

/** فاتورة مبيعات على ورقة A4 — للعميل اللي بيطلب فاتورة رسمية */
export function invoiceA4Html(sale: Sale, settings: Settings): string {
  const rows = sale.lines
    .map((l, i) => `<tr>
      <td class="c num">${i + 1}</td>
      <td>${esc(l.name)}${l.unitLabel ? ` <span style="color:#64748b">(${esc(l.unitLabel)})</span>` : ''}</td>
      <td class="c num">${esc(l.qty)}</td>
      <td class="c num">${esc(money(l.price))}</td>
      <td class="c num">${esc(money(l.netTotal ?? l.qty * l.price))}</td>
    </tr>`)
    .join('');

  const count = sale.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const pays = sale.payments ?? [];
  const paidTotal = pays.length ? pays.reduce((a, p) => a + p.amount, 0) : (sale.paid || 0) + (sale.change || 0);
  const due = Math.max(0, Math.round((sale.total - (sale.paid || 0)) * 100) / 100);

  const totals: string[] = [];
  totals.push(`<div class="row"><span>الإجمالي قبل الخصم</span><span>${esc(money(sale.subtotal))}</span></div>`);
  if (sale.discount) totals.push(`<div class="row" style="color:#b45309"><span>الخصم</span><span>-${esc(money(sale.discount))}</span></div>`);
  totals.push(`<div class="row grand"><span>الإجمالي</span><span>${esc(money(sale.total))}</span></div>`);
  if (pays.length > 1) {
    pays.forEach(p => totals.push(`<div class="row"><span>دفع ${esc(paymentLabel(p.method))}</span><span>${esc(money(p.amount))}</span></div>`));
    totals.push(`<div class="row"><span>إجمالي المدفوع</span><span>${esc(money(paidTotal))}</span></div>`);
  } else {
    totals.push(`<div class="row"><span>طريقة الدفع</span><span>${esc(paymentLabel(sale.payment))}</span></div>`);
    totals.push(`<div class="row"><span>المدفوع</span><span>${esc(money(paidTotal))}</span></div>`);
  }
  if (sale.payment === 'cash' && sale.change) totals.push(`<div class="row"><span>الباقي للعميل</span><span>${esc(money(sale.change))}</span></div>`);
  if (sale.payment === 'credit') totals.push(`<div class="row due"><span>المتبقي على العميل (آجل)</span><span>${esc(money(due))}</span></div>`);
  if (sale.returnedTotal) totals.push(`<div class="row" style="color:#b91c1c"><span>المرتجع من الفاتورة</span><span>-${esc(money(sale.returnedTotal))}</span></div>`);

  const meta = `<table>
      <tr><td class="k">رقم الفاتورة</td><td class="v">${esc(sale.invoiceNo)}</td></tr>
      <tr><td class="k">التاريخ</td><td class="v">${esc(fmtDateTime(sale.createdAt))}</td></tr>
      <tr><td class="k">الكاشير</td><td class="v">${esc(sale.userName)}</td></tr>
    </table>`;

  const party = `<div class="party">
      <div><span class="k">العميل</span><b>${esc(sale.customerName || 'عميل نقدي')}</b></div>
      <div><span class="k">عدد الأصناف</span><b>${esc(sale.lines.length)}</b></div>
      <div><span class="k">إجمالي الكميات</span><b>${esc(count)}</b></div>
      <div><span class="k">الحالة</span><b>${sale.voided ? '<span class="voided">ملغاة</span>' : 'مسددة' + (sale.payment === 'credit' ? ' جزئيًا' : '')}</b></div>
    </div>`;

  const body = `${party}
    <table class="items">
      <thead><tr><th style="width:10mm" class="c">#</th><th>الصنف</th><th style="width:18mm" class="c">الكمية</th><th style="width:28mm" class="c">سعر الوحدة</th><th style="width:30mm" class="c">الإجمالي</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="empty">مفيش أصناف</td></tr>'}</tbody>
    </table>
    <div class="totals">${totals.join('')}</div>
    ${sale.voided ? `<div class="note" style="color:#b91c1c">الفاتورة دي ملغاة${sale.voidReason ? ` — السبب: ${esc(sale.voidReason)}` : ''}.</div>` : ''}
    ${sale.offline ? `<div class="note">اتسجلت وقت انقطاع الإنترنت برقم مؤقت، واترفعت على السيرفر لما الاتصال رجع.</div>` : ''}
    <div class="sign"><div>توقيع الكاشير</div><div>توقيع العميل</div></div>
    <div class="foot"><span>${esc(settings.receiptFooter || 'شكرًا لتعاملكم معنا')}</span><span>فاتورة إلكترونية — ${esc(sale.invoiceNo)}</span></div>`;

  return doc(settings, 'فاتورة مبيعات', meta, body);
}

/** كشف حساب عميل على A4 — يتسلّم للعميل أو يتبعتله */
export function statementA4Html(customer: Customer, rows: StatementRow[], settings: Settings, opts?: { from?: string; to?: string }): string {
  const body = rows
    .map(r => `<tr>
      <td class="c num">${esc(fmtDate(r.date))}</td>
      <td>${esc(r.type)}</td>
      <td class="c">${esc(r.ref || '—')}</td>
      <td class="c num">${r.debit ? esc(money(r.debit)) : '—'}</td>
      <td class="c num" style="color:#15803d">${r.credit ? esc(money(r.credit)) : '—'}</td>
      <td class="c num" style="font-weight:700">${esc(money(r.balance))}</td>
    </tr>`)
    .join('');

  const totalDebit = rows.reduce((a, r) => a + (r.debit || 0), 0);
  const totalCredit = rows.reduce((a, r) => a + (r.credit || 0), 0);
  const closing = rows.length ? rows[rows.length - 1].balance : 0;
  const from = opts?.from ?? (rows.length ? rows[0].date : '');
  const to = opts?.to ?? (rows.length ? rows[rows.length - 1].date : '');

  const meta = `<table>
      <tr><td class="k">تاريخ الكشف</td><td class="v">${esc(fmtDate(new Date().toISOString()))}</td></tr>
      <tr><td class="k">الفترة</td><td class="v">${rows.length ? `${esc(fmtDate(from))} — ${esc(fmtDate(to))}` : '—'}</td></tr>
      <tr><td class="k">عدد الحركات</td><td class="v">${esc(rows.length)}</td></tr>
    </table>`;

  const party = `<div class="party">
      <div><span class="k">العميل</span><b>${esc(customer.name)}</b>${customer.phone ? `<span class="k">${esc(customer.phone)}</span>` : ''}</div>
      ${customer.address ? `<div><span class="k">العنوان</span><b style="font-weight:600">${esc(customer.address)}</b></div>` : ''}
      <div><span class="k">الرصيد المستحق</span><b style="color:${closing > 0 ? '#b45309' : '#15803d'}">${esc(money(closing))}</b></div>
    </div>`;

  const table = `<table class="items">
      <thead><tr><th style="width:26mm" class="c">التاريخ</th><th>البيان</th><th style="width:32mm" class="c">مرجع</th><th style="width:28mm" class="c">مدين</th><th style="width:28mm" class="c">دائن</th><th style="width:30mm" class="c">الرصيد</th></tr></thead>
      <tbody>${body || '<tr><td colspan="6" class="empty">مفيش حركات على الحساب</td></tr>'}</tbody>
      <tfoot><tr>
        <td colspan="3">الإجمالي</td>
        <td class="c num">${esc(money(totalDebit))}</td>
        <td class="c num">${esc(money(totalCredit))}</td>
        <td class="c num" style="color:${closing > 0 ? '#b45309' : '#15803d'}">${esc(money(closing))}</td>
      </tr></tfoot>
    </table>`;

  const content = `${party}${table}
    <div class="note">الرصيد = مجموع المدين (فواتير الآجل) ناقص مجموع الدائن (الدفعات والمرتجعات). الرصيد الموجب معناه مستحق على العميل.</div>
    <div class="sign"><div>توقيع الصيدلية</div><div>توقيع العميل</div></div>
    <div class="foot"><span>${esc(settings.receiptFooter || 'شكرًا لتعاملكم معنا')}</span><span>كشف حساب — ${esc(customer.name)}</span></div>`;

  return doc(settings, 'كشف حساب عميل', meta, content);
}

/** يطبع مستند A4 من غير ما يلمس تنسيق الإيصال الحراري */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const w = frame.contentWindow;
  if (!w) return;
  const d = w.document;
  d.open();
  d.write(html);
  d.close();
  const go = () => {
    try {
      w.focus();
      w.print();
    } finally {
      setTimeout(() => frame.remove(), 60000);
    }
  };
  const fonts = (d as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
  if (fonts && typeof fonts.then === 'function') {
    Promise.race([fonts, new Promise(r => setTimeout(r, 1500))]).then(() => setTimeout(go, 150));
  } else {
    setTimeout(go, 400);
  }
}

/** معاينة A4 قبل الطباعة — نفس المستند بالظبط اللي هيطلع من الطابعة */
@Component({
  selector: 'app-a4-dialog',
  imports: [Icon],
  template: `
    <div class="overlay" (click)="close.emit()">
      <div class="modal wide" style="max-width:940px;width:96vw" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <h3>{{ title }}</h3>
          <button class="icon-btn" (click)="close.emit()" aria-label="إغلاق"><app-icon name="close" [size]="16" /></button>
        </div>
        <div class="modal-body" style="background:#e2e8f0;padding:10px">
          <iframe #frame title="معاينة الطباعة" style="width:100%;height:68vh;border:none;background:#fff;border-radius:8px"></iframe>
        </div>
        <div class="modal-foot">
          <button class="btn" (click)="doPrint()"><app-icon name="print" [size]="16" /> طباعة A4</button>
          <button class="btn ghost" (click)="close.emit()">إغلاق</button>
        </div>
      </div>
    </div>
  `,
})
export class A4Dialog implements AfterViewInit {
  @Input({ required: true }) html!: string;
  @Input() title = 'معاينة الطباعة';
  @Output() close = new EventEmitter<void>();
  @ViewChild('frame') frame?: ElementRef<HTMLIFrameElement>;

  ngAfterViewInit(): void {
    const d = this.frame?.nativeElement.contentWindow?.document;
    if (!d) return;
    d.open();
    d.write(this.html);
    d.close();
  }

  doPrint(): void {
    const w = this.frame?.nativeElement.contentWindow;
    if (w) {
      try {
        w.focus();
        w.print();
        return;
      } catch {
        /* fallback below */
      }
    }
    printHtml(this.html);
  }
}
