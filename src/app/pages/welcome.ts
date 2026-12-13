import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon';

const WA = 'https://wa.me/201000412617';
const WA_TRIAL = WA + '?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%20%D8%A3%D8%AD%D9%85%D8%AF%D8%8C%20%D8%B9%D8%A7%D9%8A%D8%B2%20%D8%A3%D8%AC%D8%B1%D9%91%D8%A8%20%D9%86%D8%B8%D8%A7%D9%85%20%D8%A7%D9%84%D8%B5%D9%8A%D8%AF%D9%84%D9%8A%D8%A9%20%D9%82%D8%A8%D9%84%20%D9%85%D8%A7%20%D8%A3%D9%82%D8%B1%D8%B1.';
const WA_BASIC = WA + '?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%20%D8%A3%D8%AD%D9%85%D8%AF%D8%8C%20%D8%B9%D8%A7%D9%8A%D8%B2%20%D8%A3%D8%B9%D8%B1%D9%81%20%D8%AA%D9%81%D8%A7%D8%B5%D9%8A%D9%84%20%D8%A8%D8%A7%D9%82%D8%A9%20%C2%AB%D8%A3%D8%B3%D8%A7%D8%B3%D9%8A%C2%BB%20%D9%88%D8%A3%D8%AE%D8%AF%20%D8%B9%D8%B1%D8%B6%20%D8%B3%D8%B9%D8%B1.';
const WA_MID = WA + '?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%20%D8%A3%D8%AD%D9%85%D8%AF%D8%8C%20%D8%B9%D8%A7%D9%8A%D8%B2%20%D8%A3%D8%B9%D8%B1%D9%81%20%D8%AA%D9%81%D8%A7%D8%B5%D9%8A%D9%84%20%D8%A8%D8%A7%D9%82%D8%A9%20%C2%AB%D9%85%D8%AA%D9%88%D8%B3%D8%B7%C2%BB%20%D9%88%D8%A3%D8%AE%D8%AF%20%D8%B9%D8%B1%D8%B6%20%D8%B3%D8%B9%D8%B1.';
const WA_FULL = WA + '?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%20%D8%A3%D8%AD%D9%85%D8%AF%D8%8C%20%D8%B9%D8%A7%D9%8A%D8%B2%20%D8%A3%D8%B9%D8%B1%D9%81%20%D8%AA%D9%81%D8%A7%D8%B5%D9%8A%D9%84%20%D8%A8%D8%A7%D9%82%D8%A9%20%C2%AB%D9%83%D8%A7%D9%85%D9%84%C2%BB%20%D9%88%D8%A3%D8%AE%D8%AF%20%D8%B9%D8%B1%D8%B6%20%D8%B3%D8%B9%D8%B1.';

interface Plan {
  key: string;
  name: string;
  badge?: string;
  install: number;
  monthly: number;
  wa: string;
  points: string[];
  hot?: boolean;
}

@Component({
  selector: 'app-welcome',
  imports: [RouterLink, Icon],
  template: `
    <div class="page">
      <header class="nav">
        <div class="wrap nav-in">
          <div class="brand">
            <span class="logo"><app-icon name="pill" [size]="20" /></span>
            <div>
              <b>نظام إدارة الصيدلية</b>
              <span>تطوير: أحمد الحديدي</span>
            </div>
          </div>
          <nav class="links">
            <a href="#features">المميزات</a>
            <a href="#pricing">الباقات</a>
            <a href="#shots">من داخل النظام</a>
            <a href="#faq">أسئلة</a>
            <a href="#steps">خطوات البداية</a>
          </nav>
          <div class="row" style="gap:8px">
            <a class="btn ghost sm" [routerLink]="['/login']" [queryParams]="{ demo: 1 }">تجربة آمنة</a>
            <a class="btn sm" [href]="waTrial" target="_blank" rel="noopener">اطلب تجربة على واتساب</a>
          </div>
        </div>
      </header>

      <section class="hero">
        <div class="wrap hero-in">
          <div class="hero-copy">
            <span class="eyebrow">نظام إدارة صيدلية — تطوير أحمد الحديدي</span>
            <h1>صيدليتك ومخزونها وحساباتها في مكان واحد</h1>
            <p>
              بيع بالباركود، مخزون بالتشغيلات والصلاحية، آجل للعملاء، ورديات وتقفيل درج، وتقارير أرباح —
              كل ده من الموبايل أو الكمبيوتر، وبياناتك محفوظة على السحابة بنسخة احتياطية يومية.
            </p>
            <div class="row wrap" style="gap:10px;margin-top:18px">
              <a class="btn lg" [href]="waTrial" target="_blank" rel="noopener">
                <app-icon name="cart" [size]="18" /> اطلب تجربة على واتساب
              </a>
              <a class="btn ghost lg" [routerLink]="['/login']" [queryParams]="{ demo: 1 }">تجربة آمنة (قراءة فقط)</a>
            </div>
            <div class="trust">
              <span>✔ تجربة 14 يوم</span>
              <span>✔ نسخة احتياطية يومية</span>
              <span>✔ دعم على واتساب</span>
            </div>
          </div>
          <div class="hero-shot">
            <img src="shots/dashboard.png" alt="لوحة تحكم نظام إدارة الصيدلية">
          </div>
        </div>
      </section>

      <section id="features" class="wrap section">
        <h2>إيه اللي بتاخده من أول يوم</h2>
        <p class="sub">كل حاجة هنا شغالة في النظام فعليًا — مش لستة وعود.</p>
        <div class="feats">
          @for (f of features; track f.t) {
            <div class="feat">
              <span class="fico"><app-icon [name]="f.i" [size]="18" /></span>
              <b>{{ f.t }}</b>
              <span class="small muted">{{ f.d }}</span>
            </div>
          }
        </div>
      </section>

      <section id="pricing" class="pricing-wrap">
        <div class="wrap section">
          <h2>الباقات</h2>
          <p class="sub">اختار اللي يناسب صيدليتك، وأنا أبعتلك عرض سعر مفصّل على واتساب.</p>
          <div class="plans">
            @for (p of plans; track p.key) {
              <div class="plan" [class.hot]="p.hot">
                @if (p.badge) { <span class="tag">{{ p.badge }}</span> }
                <b class="pname">{{ p.name }}</b>
                <div class="quote small">عرض سعر حسب عدد المحطات وحجم المخزون</div>
                <ul>
                  @for (pt of p.points; track pt) { <li>{{ pt }}</li> }
                </ul>
                <a class="btn block" [href]="p.wa" target="_blank" rel="noopener">اطلب عرض سعر لـ«{{ p.name }}»</a>
              </div>
            }
          </div>
          <p class="note-line">تجربة قبل الاشتراك، والسعر بيتحدد في عرض مكتوب بعد ما نشوف احتياج الصيدلية.</p>

          <div class="incl">
            <span class="incl-ico"><app-icon name="check" [size]="18" /></span>
            <div>
              <b>نقل البيانات والتدريب والدعم داخل العرض</b>
              <div class="small">بننقل أصنافك ومخزونك وعملاءك من النظام القديم، وندرّب فريق الصيدلية على الكاشير والورديات، والدعم الفني معاك — كلهم داخل العرض من غير رسوم زيادة.</div>
            </div>
          </div>

          <div class="addons">
            <div class="addon"><span>محطات إضافية</span><b>حسب الطلب</b></div>
            <div class="addon"><span>فروع إضافية</span><b>حسب الطلب</b></div>
            <div class="addon"><span>نقل البيانات والتدريب والدعم</span><b>داخل العرض</b></div>
          </div>
        </div>
      </section>

      <section id="shots" class="wrap section">
        <h2>من داخل النظام</h2>
        <p class="sub">لقطات حقيقية من النسخة اللايف.</p>
        <div class="shots">
          <figure><img src="shots/dashboard.png" alt="لوحة التحكم"><figcaption>لوحة التحكم — مبيعات اليوم والأرباح والتنبيهات</figcaption></figure>
          <figure><img src="shots/shifts.png" alt="الورديات وتقفيل الدرج"><figcaption>الورديات وتقفيل الدرج بالفرق بين المتوقع والمعدود</figcaption></figure>
          <figure><img src="shots/users.png" alt="إدارة المستخدمين والصلاحيات"><figcaption>مستخدمين وصلاحيات لكل موظف من داخل النظام</figcaption></figure>
          <figure><img src="shots/audit.png" alt="سجل الحركات"><figcaption>سجل حركات: مين عمل إيه وامتى وبكام</figcaption></figure>
        </div>
      </section>

      <section id="faq" class="wrap section">
        <h2>أسئلة شائعة</h2>
        <div class="faq">
          @for (q of faqs; track q.q) {
            <details>
              <summary>{{ q.q }}</summary>
              <p class="small muted">{{ q.a }}</p>
            </details>
          }
        </div>
      </section>

      <section id="steps" class="wrap section">
        <h2>خطوات البداية</h2>
        <div class="steps">
          @for (st of steps; track st.t; let i = $index) {
            <div class="step">
              <span class="num-badge">{{ i + 1 }}</span>
              <b>{{ st.t }}</b>
              <span class="small muted">{{ st.d }}</span>
            </div>
          }
        </div>
        <div class="row wrap" style="gap:10px;margin-top:18px">
          <a class="btn lg" [href]="waTrial" target="_blank" rel="noopener">ابدأ تجربة 14 يوم</a>
          <a class="btn ghost lg" [routerLink]="['/login']" [queryParams]="{ demo: 1 }">شوف النظام شغال</a>
        </div>
      </section>

      <section class="contact">
        <div class="wrap contact-in">
          <div>
            <h2>تواصل معنا</h2>
            <p class="sub" style="color:#b9dbd6;margin-bottom:0">أي سؤال عن النظام أو التركيب — على طول.</p>
          </div>
          <div class="contact-cards">
            <a class="cc" href="tel:+201000412617"><span>الهاتف</span><b>01000412617</b></a>
            <a class="cc" [href]="wa" target="_blank" rel="noopener"><span>واتساب</span><b>01000412617</b></a>
            <div class="cc"><span>العنوان</span><b>المنصورة — شارع الجيش</b></div>
          </div>
        </div>
      </section>

      <footer class="foot">
        <div class="wrap row between wrap" style="gap:10px">
          <span class="small">© {{ year }} نظام إدارة الصيدلية — تطوير أحمد الحديدي · 01000412617</span>
          <span class="small"><a [routerLink]="['/login']">دخول النظام</a></span>
        </div>
      </footer>
    </div>
  `,
  styles: [`
    :host{display:block;background:#f7fafa;color:#0f172a;font-family:inherit}
    .wrap{max-width:1120px;margin:0 auto;padding:0 18px}
    .nav{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.94);backdrop-filter:blur(8px);border-bottom:1px solid #e6eef0}
    .nav-in{display:flex;align-items:center;gap:16px;height:66px}
    .brand{display:flex;align-items:center;gap:10px}
    .brand b{display:block;font-size:15px}
    .brand span{font-size:11.5px;color:#64748b}
    .logo{width:38px;height:38px;border-radius:11px;background:#0f766e;color:#fff;display:grid;place-items:center}
    .links{display:flex;gap:16px;margin-inline-start:auto}
    .links a{font-size:13.5px;color:#334155;text-decoration:none;font-weight:600}
    .links a:hover{color:#0f766e}
    .hero{background:linear-gradient(180deg,#effaf8 0%,#f7fafa 100%);padding:44px 0 32px;border-bottom:1px solid #e6eef0}
    .hero-in{display:grid;grid-template-columns:1.05fr .95fr;gap:28px;align-items:center}
    .eyebrow{display:inline-block;background:#d9f2ee;color:#0b5f59;font-size:12px;font-weight:700;padding:6px 11px;border-radius:999px}
    h1{font-size:33px;line-height:1.3;margin:14px 0 12px;letter-spacing:-.4px}
    .hero-copy p{color:#475569;font-size:15px;line-height:1.85;margin:0;max-width:520px}
    .trust{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:18px;font-size:12.5px;color:#0b5f59;font-weight:600}
    .hero-shot img{width:100%;border-radius:16px;border:1px solid #dbe7e6;box-shadow:0 24px 50px -30px rgba(15,23,42,.45)}
    .section{padding:44px 18px}
    h2{font-size:24px;margin:0 0 6px}
    .sub{color:#64748b;font-size:13.5px;margin:0 0 20px}
    .feats{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
    .feat{background:#fff;border:1px solid #e6eef0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:5px}
    .feat b{font-size:13.5px}
    .fico{width:32px;height:32px;border-radius:9px;background:#e6f5f3;color:#0f766e;display:grid;place-items:center;margin-bottom:2px}
    .pricing-wrap{background:#fff;border-block:1px solid #e6eef0}
    .plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:14px}
    .plan{position:relative;border:1px solid #e2e8f0;border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:6px;background:#fff}
    .plan.hot{border-color:#14b8a6;box-shadow:0 18px 40px -30px rgba(15,118,110,.9)}
    .plan .tag{position:absolute;top:-11px;inset-inline-start:18px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px}
    .pname{font-size:17px}
    .price{display:flex;align-items:baseline;gap:6px;margin-top:6px}
    .price .num{font-size:32px;font-weight:800;color:#0f766e}
    .price .cur{font-size:13px;color:#64748b;font-weight:700}
    .install{font-weight:700;color:#334155}
    .plan ul{margin:10px 0 14px;padding-inline-start:18px;display:flex;flex-direction:column;gap:6px}
    .plan li{font-size:12.8px;color:#334155;line-height:1.6}
    .note-line{text-align:center;color:#0b5f59;font-weight:700;font-size:13px;margin:16px 0 10px}
    .addons{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
    .addon{background:#f7fafa;border:1px solid #e6eef0;border-radius:12px;padding:10px 14px;display:flex;justify-content:space-between;font-size:13px}
    .addon b{color:#0f766e}
    .incl{display:flex;gap:12px;align-items:flex-start;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:14px 16px;margin:0 0 12px}
    .incl-ico{width:30px;height:30px;border-radius:9px;background:#0f766e;color:#fff;display:grid;place-items:center;flex:0 0 auto}
    .incl b{display:block;color:#065f46;margin-bottom:3px}
    .shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
    figure{margin:0;background:#fff;border:1px solid #e6eef0;border-radius:14px;overflow:hidden}
    figure img{width:100%;display:block;border-bottom:1px solid #eef4f4}
    figcaption{font-size:12px;color:#64748b;padding:9px 12px}
    .faq{display:flex;flex-direction:column;gap:8px}
    details{background:#fff;border:1px solid #e6eef0;border-radius:12px;padding:12px 14px}
    summary{cursor:pointer;font-weight:700;font-size:13.5px}
    details p{margin:8px 0 0;line-height:1.8}
    .steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
    .step{background:#fff;border:1px solid #e6eef0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px;position:relative}
    .num-badge{width:26px;height:26px;border-radius:50%;background:#0f766e;color:#fff;display:grid;place-items:center;font-weight:800;font-size:13px}
    .contact{background:#0b3b38;color:#e9f7f5;padding:36px 0}
    .contact h2{color:#fff}
    .contact-in{display:grid;grid-template-columns:1fr 1.2fr;gap:20px;align-items:center}
    .contact-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
    .cc{display:flex;flex-direction:column;gap:3px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:10px 12px;color:#e9f7f5;text-decoration:none}
    .cc span{font-size:11.5px;color:#9dc3bf}
    .cc b{font-size:14px}
    .foot{background:#082a28;color:#9dc3bf;padding:14px 0}
    .foot a{color:#d7ecea;text-decoration:none}
    @media(max-width:900px){
      .hero-in{grid-template-columns:1fr}
      .contact-in{grid-template-columns:1fr}
      h1{font-size:26px}
      .links{display:none}
      .nav-in{height:60px}
    }
    @media(max-width:560px){
      .section{padding:32px 16px}
      h2{font-size:21px}
      .price .num{font-size:28px}
      .brand span{display:none}
      .brand b{font-size:13.5px;white-space:nowrap}
      .nav-in{gap:8px}
      .nav-in .btn.sm{font-size:11.5px;padding:7px 9px}
      .trust{gap:6px 12px;font-size:11.5px}
    }
  `],
})
export class WelcomePage {
  wa = WA;
  waTrial = WA_TRIAL;
  year = new Date().getFullYear();

  features = [
    { i: 'cart', t: 'كاشير سريع', d: 'مسح باركود أو بحث بالاسم، خصم، دفع نقدي أو بطاقة أو محفظة، وإيصال 80 مم.' },
    { i: 'box', t: 'مخزون دقيق بالصلاحية', d: 'كل صنف بتشغيلاته وتاريخ انتهائه، والبيع بيخصم من أقرب تشغيلية انتهاءً (FEFO).' },
    { i: 'users', t: 'آجل وعملاء', d: 'رصيد كل عميل وكشف حساب وتحصيل، ومنع البيع الآجل من غير عميل مسجل.' },
    { i: 'truck', t: 'مشتريات وموردين', d: 'التوريد بيضيف الكميات على التشغيلات ويحدّث سعر الشراء، مع سجل لكل مورد.' },
    { i: 'clock', t: 'ورديات وتقفيل درج', d: 'فتح وردية برصيد فكة، متوقع الدرج لحظيًا، وتقفيل بالفرق بين المتوقع والمعدود.' },
    { i: 'bell', t: 'تنبيهات نقص وانتهاء', d: 'رقم واحد موحّد للأصناف تحت الحد الأدنى والتي قربت تنتهي أو انتهت.' },
    { i: 'shield', t: 'صلاحيات وسجل حركات', d: 'مدير وصيدلي وكاشير وحساب عرض للقراءة فقط، وكل حركة مالية مسجلة بمين وامتى.' },
    { i: 'cart', t: 'خصومات باعتماد المدير', d: 'خصم على الصنف أو على الفاتورة، وأي خصم فوق الحد المسموح محتاج اعتماد مدير الصيدلية وبيتسجل في السجل.' },
    { i: 'box', t: 'بيع بالشريط مع FEFO', d: 'تقدر تبيع علبة أو شريط، والنظام بيخصم من أقرب تشغيلية انتهاءً ويوزّع الكمية على أكتر من تشغيلية لو احتاج.' },
    { i: 'bell', t: 'أصناف سريعة وبحث', d: 'أصناف مفضلة في الكاشير بضغطة، وبحث في الكاشير بالمادة الفعالة والباركود، وبحث أصناف جوّه فاتورة التوريد.' },
    { i: 'shield', t: 'روشتات وأدوية مراقبة', d: 'علامة على الصنف اللي يحتاج روشتة أو مراقب، منع الصرف من غير تسجيل المريض والطبيب والروشتة، وسجل صرف بالبحث.' },
    { i: 'chart', t: 'تعاقدات وتأمين', d: 'جهات تعاقد بنسبة تحمل وحد أقصى للمطالبة، ومسودة مطالبة مربوطة بالفاتورة بتحمل العميل وقيمة الجهة.' },
    { i: 'download', t: 'نسخ احتياطي واستعادة', d: 'نسخة يومية تلقائية على السيرفر، وتنزيل نسخة، واستعادة بضغطة مع تسجيلها في السجل.' },
    { i: 'chart', t: 'تقارير أرباح', d: 'مبيعات اليوم والفترة، أعلى الأصناف، الربح التقديري، والنواقص.' },
  ];

  plans: Plan[] = [
    {
      key: 'basic', name: 'أساسي', install: 0, monthly: 0, wa: WA_BASIC,
      points: [
        'محطة واحدة',
        'بيع وباركود ومخزون بالتشغيلات والصلاحية',
        'فواتير ومرتجعات',
        'تنبيه نقص المخزون',
        'تقارير أساسية',
        'تدريب بسيط على التليفون ودعم عادي',
      ],
    },
    {
      key: 'mid', name: 'متوسط', install: 0, monthly: 0, wa: WA_MID,
      points: [
        'كل اللي في الأساسي + محطتين',
        'آجل وعملاء وكشف حساب',
        'مشتريات وموردين',
        'تنبيهات المنتهي وقرب الانتهاء',
        'صلاحيات لكل موظف',
        'نسخ احتياطي يومي',
      ],
    },
    {
      key: 'full', name: 'كامل', install: 0, monthly: 0, wa: WA_FULL,
      points: [
        'كل اللي في المتوسط',
        'فروع متعددة',
        'تقارير أرباح مفصلة',
        'سجل تدقيق كامل',
        'تركيب وتدريب حضوري ودعم أولوية',
      ],
    },
  ];

  faqs = [
    { q: 'بياناتي بتتحفظ فين؟', a: 'على قاعدة بيانات سحابية بحساب خاص بصيدليتك، مع نسخة احتياطية يومية تلقائية تقدر تستعيدها من شاشة الإعدادات.' },
    { q: 'محتاج إنترنت دائم؟', a: 'البيع والقراءة بيحتاجوا اتصال، عشان أرقام الفواتير تفضل فريدة ومسجلة على السيرفر.' },
    { q: 'بيشتغل من الموبايل؟', a: 'أيوه — الواجهة متظبطة للموبايل والتاتش، والكاشير بيشتغل بلمسة واحدة لكل صنف.' },
    { q: 'التجربة 14 يوم بتشمل إيه؟', a: 'كل مميزات الخطة اللي بتختارها، ومن غير أي التزام.' },
    { q: 'لو غلطت في حاجة، ينفع أرجّعها؟', a: 'أيوه — الفواتير بتتلغي وترجع الكميات للمخزون، وفي نسخة احتياطية يومية تقدر تستعيدها بنفسك من شاشة الإعدادات، وكل حركة مسجلة في سجل الحركات.' },
  ];

  steps = [
    { t: 'كلّمني على واتساب', d: 'ابعت رسالة وفيها اسم الصيدلية والخطة اللي تهمك.' },
    { t: 'نجهزلك التجربة', d: 'بندخّلك بيانات أصنافك ومخزونك، ونديك حساب لكل موظف بصلاحياته.' },
    { t: 'تدريب سريع', d: 'جلسة قصيرة للكاشير على البيع والمرتجعات وتقفيل الدرج.' },
    { t: 'تشغيل رسمي', d: 'لو عجبك، بنفعّل الاشتراك والنسخة الاحتياطية اليومية بتشتغل تلقائي.' },
  ];
}
