import { Component, computed, inject, signal } from '@angular/core';
import { Auth } from '../core/auth';
import { clearErrors, errorsText, readErrors, LoggedError } from '../core/error-log';
import { Icon } from '../shared/icon';
import { Toast } from '../core/toast';
import { fmtDateTime } from '../core/util';

interface HelpCard { icon: string; title: string; steps: string[]; link?: string; }

@Component({
  selector: 'app-help',
  imports: [Icon],
  template: `
    <div class="stack">
      <div>
        <h1>المساعدة</h1>
        <p class="muted small">أهم الحاجات اللي بتتعمل كل يوم، خطوة بخطوة. ولو حصل خطأ، سجله تحت وابعته للدعم.</p>
      </div>

      <div class="grid cards">
        @for (c of cards; track c.title) {
          <div class="card help-card">
            <div class="row between">
              <b>{{ c.title }}</b>
              <span class="ico"><app-icon [name]="c.icon" [size]="17" /></span>
            </div>
            <ol>
              @for (s of c.steps; track $index) { <li>{{ s }}</li> }
            </ol>
            @if (c.link) { <a class="btn ghost sm" [href]="c.link">افتح الشاشة</a> }
          </div>
        }
      </div>

      <div class="card">
        <div class="row between wrap">
          <div>
            <h2 style="margin:0">سجل الأخطاء</h2>
            <div class="tiny muted">
              بيتسجل على الجهاز ده لوحده (آخر {{ max }} خطأ) — مفيش حاجة بتتبعت لوحدها.
              @if (count()) { · فيه <b>{{ count() }}</b> خطأ مسجل }
            </div>
          </div>
          <div class="row" style="gap:8px">
            <button class="btn ghost sm" (click)="refresh()"><app-icon name="check" [size]="15" /> تحديث</button>
            <button class="btn ghost sm" (click)="copy()" [disabled]="!count()"><app-icon name="template" [size]="15" /> نسخ</button>
            <button class="btn ghost sm" (click)="download()" [disabled]="!count()"><app-icon name="download" [size]="15" /> تنزيل ملف</button>
            <button class="btn ghost sm" style="color:#b91c1c" (click)="clear()" [disabled]="!count()"><app-icon name="trash" [size]="15" /> مسح</button>
          </div>
        </div>

        @if (errors().length) {
          <table style="margin-top:12px">
            <thead><tr><th style="width:130px">الوقت</th><th style="width:90px">النوع</th><th>الرسالة</th><th style="width:120px">الصفحة</th></tr></thead>
            <tbody>
              @for (e of errors(); track e.id) {
                <tr>
                  <td class="tiny">{{ when(e.at) }}</td>
                  <td class="tiny">{{ kindLabel(e.kind) }}</td>
                  <td class="small" style="word-break:break-word">{{ e.message }}</td>
                  <td class="tiny muted">{{ e.url || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <div class="empty" style="margin-top:10px">مفيش أخطاء مسجلة — ده وضع طبيعي.</div>
        }

        <div class="tiny muted" style="margin-top:10px">
          لو حصلت مشكلة، اضغط «نسخ» وابعت النص على واتساب للدعم، ومعاه وقت المشكلة وإنت كنت بتعمل إيه.
        </div>
      </div>
    </div>
  `,
  styles: [`
    .cards{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
    .help-card{display:flex;flex-direction:column;gap:8px}
    .help-card .ico{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:#f0f7f6;color:#0f766e}
    .help-card ol{margin:0;padding-inline-start:18px;font-size:13px;color:#334155;line-height:1.85}
    .help-card .btn{align-self:flex-start}
    .empty{padding:18px;text-align:center;color:#64748b}
  `],
})
export class HelpPage {
  private toast = inject(Toast);
  auth = inject(Auth);

  max = 60;
  errors = signal<LoggedError[]>([]);
  count = computed(() => this.errors().length);
  when = fmtDateTime;

  cards: HelpCard[] = [
    {
      icon: 'cart', title: 'بيع في الكاشير', link: '/pos',
      steps: ['اكتب اسم الصنف أو امسح الباركود', 'اضغط على الصنف — التشغيلة اللي تنتهي الأول بتتخصم الأول', 'اختار طريقة الدفع ثم «إتمام البيع»', 'تقدر تطبع إيصال حراري أو فاتورة A4'],
    },
    {
      icon: 'receipt', title: 'مرتجع', link: '/invoices',
      steps: ['الفواتير ← اضغط «عرض» على الفاتورة', '«عمل مرتجع» وحدد الكميات المرتجعة', 'الكميات بترجع للمخزون تلقائيًا'],
    },
    {
      icon: 'clock', title: 'تقفيل الوردية', link: '/shifts',
      steps: ['الورديات ← «تقفيل»', 'اكتب النقدية اللي عدّيتها في الدرج', 'النظام يطلع الفرق بين المتوقع والمعدود'],
    },
    {
      icon: 'upload', title: 'استيراد أصناف من إكسل', link: '/items',
      steps: ['الأصناف ← «استيراد من إكسل»', 'نزّل القالب واملا الأصناف والتشغيلات والصلاحية', 'ارفع الملف — الأصناف الغلط بتظهر بسطرها وسبب الخطأ'],
    },
    {
      icon: 'download', title: 'نسخة احتياطية', link: '/settings',
      steps: ['الإعدادات ← النسخ الاحتياطي', '«نزّل نسخة» بتحفظ كل البيانات كملف', 'خليها عادة أسبوعية، والنظام بينبهك لو بقالك 7 أيام'],
    },
    {
      icon: 'print', title: 'فاتورة A4 وكشف حساب',
      steps: ['الفواتير ← «عرض» ← «فاتورة A4»', 'كشف الحساب: العملاء ← «كشف حساب» ← «طباعة كشف الحساب A4»', 'المعاينة بتظهر الأول وبعدين تضغط «طباعة A4»'],
    },
    {
      icon: 'alert', title: 'لو النت قطع', link: '/pos',
      steps: ['البيع بيكمل عادي والفواتير بتتسجل على الجهاز', 'أرقامها بتبدأ بـ OFF وبتترفع لوحدها لما النت يرجع', 'ماتقفلش التاب قبل ما النت يرجع'],
    },
    {
      icon: 'download', title: 'تثبيت النظام على الجهاز (يشتغل من غير نت)',
      steps: ['افتح النظام مرة واحدة والنت شغال، واستنى ثانيتين', 'من كروم: أيقونة التثبيت في شريط العنوان ← «تثبيت»', 'بعد كده يفتح من أيقونته على الديسكتوب حتى لو النت قطع', 'على الموبايل: قائمة المتصفح ← «إضافة إلى الشاشة الرئيسية»'],
    },
    {
      icon: 'shield', title: 'صلاحيات الموظفين', link: '/settings',
      steps: ['الإعدادات ← المستخدمين', 'كل موظف له دور: مدير، صيدلي، كاشير، مشاهدة', 'المرتجع والإلغاء والخصم فوق الحد بيحتاج موافقة مدير'],
    },
  ];

  constructor() {
    this.refresh();
  }

  refresh() { this.errors.set(readErrors()); }

  kindLabel(k: LoggedError['kind']): string {
    return k === 'promise' ? 'وعد مرفوض' : k === 'http' ? 'شبكة' : k === 'manual' ? 'يدوي' : 'خطأ';
  }

  async copy() {
    try {
      await navigator.clipboard.writeText(errorsText());
      this.toast.show('اتنسخ — ابعته للدعم');
    } catch {
      this.toast.show('المتصفح منع النسخ، جرّب «تنزيل ملف»', 'err');
    }
  }

  download() {
    const blob = new Blob([errorsText()], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pharmacy-errors-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  clear() {
    clearErrors();
    this.refresh();
    this.toast.show('اتمسح السجل');
  }
}
