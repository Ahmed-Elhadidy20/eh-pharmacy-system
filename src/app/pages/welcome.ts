import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon';
import { ACTIVE_SYSTEM, Plan, planWa } from '../core/systems';
import { TRIAL_DAYS, WHATSAPP_DISPLAY, waLink } from '../core/flags';

/**
 * صفحة البيع (اللاندينج) — مش فيها أي نص خاص بنظام معيّن.
 * كل الكلام والفيديوهات والأسعار جايين من `core/systems.ts`، فالصفحة بتتكرر على أي نظام
 * بمجرد ما تحط كائن النظام في الكتالوج وتغيّر ACTIVE_SYSTEM.
 *
 * الصفحة فيها: فكرة المشروع، فيديو/جولة، كل المميزات، طلب المشروع كامل،
 * طلب حساب تجريبي 14 يوم، طلب النظام، والديمو الكامل من غير تسجيل.
 */
@Component({
  selector: 'app-welcome',
  imports: [RouterLink, Icon],
  template: `
    <div class="page">
      <header class="nav">
        <div class="wrap nav-in">
          <a class="brand" [routerLink]="['/welcome']">
            <span class="logo"><app-icon [name]="sys.icon" [size]="20" /></span>
            <span class="brand-txt">
              <b>{{ sys.name }}</b>
              <span>تطوير أحمد الحديدي</span>
            </span>
          </a>
          <nav class="links">
            <a href="#idea">الفكرة</a>
            <a href="#video">فيديو</a>
            <a href="#features">المميزات</a>
            <a href="#trial">التجربة</a>
            <a href="#pricing">الأسعار</a>
            <a href="#faq">أسئلة</a>
          </nav>
          <div class="nav-cta">
            <a class="btn ghost sm" routerLink="/login">دخول النظام</a>
            <a class="btn ghost sm" [attr.href]="sys.demoPath">جرّب الديمو</a>
            <a class="btn sm" [href]="waOrder" target="_blank" rel="noopener">اطلب النظام</a>
          </div>
        </div>
      </header>

      <section class="hero">
        <div class="wrap hero-in">
          <div class="hero-copy">
            <span class="eyebrow">{{ sys.name }} — {{ sys.short }}</span>
            <h1>{{ sys.headline }}</h1>
            <p class="lead">{{ sys.pitch }}</p>
            <div class="cta-row">
              <a class="btn lg" [href]="waTrial" target="_blank" rel="noopener">
                <app-icon name="clock" [size]="18" /> اطلب حساب تجريبي {{ days }} يوم
              </a>
              <a class="btn ghost lg" [attr.href]="sys.demoPath">
                <app-icon name="cart" [size]="18" /> جرّب الديمو الآن
              </a>
            </div>
            <div class="trust">
              <span>✔ ديمو كامل من غير تسجيل</span>
              <span>✔ تجربة {{ days }} يوم ببياناتك</span>
              <span>✔ تدريب ودعم على واتساب</span>
            </div>
          </div>
          <div class="hero-shot">
            <img [src]="sys.shots[0].src" [alt]="sys.name" loading="eager">
            <div class="shot-badge">لقطة حقيقية من النظام</div>
          </div>
        </div>
      </section>

      <section id="video" class="wrap section">
        <div class="sec-head">
          <h2>شوف النظام شغال</h2>
          <p class="sub">جولة سريعة على أهم الشاشات — من غير ما تسجل ولا تعمل حساب.</p>
        </div>
        @if (sys.videoId) {
          <div class="video-frame">
            <iframe [src]="videoUrl" title="شرح النظام" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen></iframe>
          </div>
        } @else {
          <div class="video-fallback">
            <div class="vf-txt">
              <b>الفيديو بيتجهز</b>
              <span class="small muted">لحد ما ينزل، تقدر تفتح الديمو الكامل وتلف في النظام بنفسك، أو أعملك عرض مباشر على واتساب في وقت يناسبك.</span>
              <div class="cta-row" style="margin-top:10px">
                <a class="btn" [attr.href]="sys.demoPath">افتح الديمو الكامل</a>
                <a class="btn ghost" [href]="waDemo" target="_blank" rel="noopener">اطلب عرض مباشر على واتساب</a>
              </div>
            </div>
            <div class="vf-shots">
              @for (s of sys.shots.slice(1); track s.src) {
                <img [src]="s.src" [alt]="s.cap" loading="lazy">
              }
            </div>
          </div>
        }
      </section>

      <section id="idea" class="idea-wrap">
        <div class="wrap section">
          <div class="sec-head">
            <h2>فكرة المشروع</h2>
            <p class="sub">إيه المشكلة اللي النظام بيحلها، وإيه اللي بيتغيّر بعد ما تشتغل عليه.</p>
          </div>
          <div class="idea">
            @for (x of sys.idea; track x.t) {
              <div class="idea-card">
                <b class="idea-t">{{ x.t }}</b>
                <div class="idea-row before"><span class="lbl">قبل</span><span>{{ x.before }}</span></div>
                <div class="idea-row after"><span class="lbl">بعد</span><span>{{ x.after }}</span></div>
              </div>
            }
          </div>
        </div>
      </section>

      <section id="features" class="wrap section">
        <div class="sec-head">
          <h2>كل اللي في النظام</h2>
          <p class="sub">كل حاجة هنا شغالة فعليًا في النسخة اللايف — مش لستة وعود.</p>
        </div>
        <div class="feats">
          @for (f of sys.features; track f.t) {
            <div class="feat">
              <span class="fico"><app-icon [name]="f.i" [size]="18" /></span>
              <b>{{ f.t }}</b>
              <span class="small muted">{{ f.d }}</span>
            </div>
          }
        </div>
      </section>

      <section class="shots-wrap">
        <div class="wrap section">
          <div class="sec-head">
            <h2>من داخل النظام</h2>
            <p class="sub">لقطات حقيقية من النسخة اللايف.</p>
          </div>
          <div class="shots">
            @for (s of sys.shots; track s.src) {
              <figure><img [src]="s.src" [alt]="s.cap" loading="lazy"><figcaption>{{ s.cap }}</figcaption></figure>
            }
          </div>
        </div>
      </section>

      <section id="demo" class="wrap section">
        <div class="demo-box">
          <div>
            <h2>جرّب الديمو كامل — من غير حساب</h2>
            <p class="small">
              بتفتح النظام ببيانات جاهزة، وتقدر تضيف وتعدّل وتمسح براحتك: بيع، مخزون، فواتير، عملاء، ورديات.
              كل اللي بتعمله في الديمو مش بيتحفظ، وبيتشال أول ما تقفل الصفحة.
            </p>
            <ul class="demo-list">
              <li>شاشات كاملة بصلاحيات المدير</li>
              <li>مفيش تسجيل ولا باسورد</li>
              <li>مفيش أي بيانات بتتبعت أو بتتحفظ</li>
            </ul>
            <div class="cta-row">
              <a class="btn lg" [attr.href]="sys.demoPath">افتح الديمو الآن</a>
              <a class="btn ghost lg" [href]="waTrial" target="_blank" rel="noopener">عايز تجربة {{ days }} يوم</a>
            </div>
          </div>
          <div class="demo-phone">
            <img [src]="sys.shots[1].src" [alt]="sys.shots[1].cap" loading="lazy">
          </div>
        </div>
      </section>

      <section id="trial" class="trial-wrap">
        <div class="wrap section">
          <div class="sec-head">
            <h2>التجربة {{ days }} يوم — إزاي بتشتغل</h2>
            <p class="sub">بتتطلب على واتساب، وبتتفتح لك على النسخة اللايف ببيانات نشاطك.</p>
          </div>
          <div class="steps">
            @for (st of sys.steps; track st.t; let i = $index) {
              <div class="step">
                <span class="num-badge">{{ i + 1 }}</span>
                <b>{{ st.t }}</b>
                <span class="small muted">{{ st.d }}</span>
              </div>
            }
          </div>
          <div class="trial-note">
            <app-icon name="upload" [size]="18" />
            <span>
              أول دخول بيربط حسابك بجوجل درايف بتاعك، فبياناتك بتتحفظ على مساحتك إنت.
              لو كمّلت بعد التجربة بتكمل على نفس البيانات، ولو مش عايز تكمّل بياناتك موجودة عندك وتاخدها معاك.
            </span>
          </div>
          <div class="cta-row" style="margin-top:14px">
            <a class="btn lg" [href]="waTrial" target="_blank" rel="noopener">اطلب حساب تجريبي {{ days }} يوم</a>
            <a class="btn ghost lg" [href]="waOrder" target="_blank" rel="noopener">اطلب النظام كامل</a>
          </div>
        </div>
      </section>

      <section id="order" class="wrap section">
        <div class="sec-head">
          <h2>طلب المشروع كامل</h2>
          <p class="sub">اللي بتاخده لما تطلب النظام مش برنامج بس — ده الطلب كامل.</p>
        </div>
        <div class="order-grid">
          <div class="order-list">
            @for (x of sys.included; track x; let i = $index) {
              <div class="order-item">
                <span class="num-badge sm">{{ i + 1 }}</span>
                <span>{{ x }}</span>
              </div>
            }
          </div>
          <div class="order-card">
            <b>إيه اللي بتحتاجه عشان نبدأ</b>
            <ul>
              <li>اسم النشاط والعنوان ورقم التليفون (بيظهروا في الفواتير)</li>
              <li>اللوجو لو موجود</li>
              <li>ملف الأصناف/الأسعار لو عندك (Excel أو من نظامك القديم)</li>
              <li>أسماء الموظفين وصلاحية كل واحد</li>
            </ul>
            <a class="btn block" [href]="waOrder" target="_blank" rel="noopener">ابدأ طلب النظام على واتساب</a>
            <div class="tiny muted center" style="margin-top:8px">واتساب {{ phone }} — رد في نفس اليوم</div>
          </div>
        </div>
      </section>

      <section id="pricing" class="pricing-wrap">
        <div class="wrap section">
          <div class="sec-head">
            <h2>الأسعار</h2>
            <p class="sub">بالجنيه المصري: مرة واحدة للتركيب والتشغيل + اشتراك شهري. التجربة {{ days }} يوم مجانًا.</p>
          </div>
          <div class="plans">
            @for (p of sys.plans; track p.key) {
              <div class="plan" [class.hot]="p.hot">
                @if (p.badge) { <span class="tag">{{ p.badge }}</span> }
                <b class="pname">{{ p.name }}</b>
                <div class="price">
                  <span class="num">{{ money(p.setup) }}</span>
                  <span class="cur">ج.م تركيب</span>
                </div>
                <div class="monthly">+ {{ money(p.monthly) }} ج.م / شهر</div>
                <ul>
                  @for (pt of p.points; track pt) { <li>{{ pt }}</li> }
                </ul>
                <a class="btn block" [href]="waPlan(p)" target="_blank" rel="noopener">اطلب «{{ p.name }}»</a>
              </div>
            }
          </div>
          <div class="extras">
            @for (e of sys.extras; track e.t) {
              <div class="extra"><span>{{ e.t }}</span><b>{{ e.p }}</b></div>
            }
          </div>
          <p class="note-line">السعر النهائي بيتأكد في عرض مكتوب على واتساب قبل أي دفع — من غير أي رسوم مخفية.</p>
        </div>
      </section>

      <section id="faq" class="wrap section">
        <div class="sec-head">
          <h2>أسئلة شائعة</h2>
        </div>
        <div class="faq">
          @for (q of sys.faqs; track q.q) {
            <details>
              <summary>{{ q.q }}</summary>
              <p class="small muted">{{ q.a }}</p>
            </details>
          }
        </div>
      </section>

      <section class="contact">
        <div class="wrap contact-in">
          <div>
            <h2>اطلب النظام أو اسأل</h2>
            <p class="sub light">واتساب أو مكالمة — بتكلم معايا أنا شخصيًا، مش مركز خدمة.</p>
          </div>
          <div class="contact-cards">
            <a class="cc" [href]="waOrder" target="_blank" rel="noopener"><span>واتساب</span><b>{{ phone }}</b></a>
            <a class="cc" href="tel:+201000412617"><span>مكالمة</span><b>{{ phone }}</b></a>
            <a class="cc" [attr.href]="sys.demoPath"><span>الديمو</span><b>افتح النظام الآن</b></a>
          </div>
        </div>
      </section>

      <footer class="foot">
        <div class="wrap foot-in">
          <span class="small">© {{ year }} {{ sys.name }} — تطوير أحمد الحديدي · {{ phone }}</span>
          <span class="small"><a [routerLink]="['/login']">دخول النظام</a></span>
        </div>
      </footer>

      <div class="mobile-bar">
        <a class="btn" [href]="waTrial" target="_blank" rel="noopener">تجربة {{ days }} يوم</a>
        <a class="btn ghost" [attr.href]="sys.demoPath">جرّب الديمو</a>
      </div>
    </div>
  `,
  styles: [`
    :host{display:block;background:#f7fafa;color:#0f172a}
    .wrap{max-width:1120px;margin:0 auto;padding:0 18px}
    .nav{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.95);backdrop-filter:blur(8px);border-bottom:1px solid #e6eef0}
    .nav-in{display:flex;align-items:center;gap:14px;height:66px}
    .brand{display:flex;align-items:center;gap:10px;min-width:0}
    .brand-txt{display:flex;flex-direction:column;min-width:0}
    .brand-txt b{font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .brand-txt span{font-size:11px;color:#64748b}
    .logo{width:38px;height:38px;border-radius:11px;background:#0f766e;color:#fff;display:grid;place-items:center;flex:none}
    .links{display:flex;gap:15px;margin-inline-start:auto}
    .links a{font-size:13.5px;color:#334155;font-weight:600}
    .links a:hover{color:#0f766e}
    .nav-cta{display:flex;gap:8px;align-items:center}
    .hero{background:linear-gradient(180deg,#effaf8,#f7fafa);padding:42px 0 30px;border-bottom:1px solid #e6eef0}
    .hero-in{display:grid;grid-template-columns:1.05fr .95fr;gap:26px;align-items:center}
    .eyebrow{display:inline-block;background:#d9f2ee;color:#0b5f59;font-size:12px;font-weight:700;padding:6px 11px;border-radius:999px}
    h1{font-size:33px;line-height:1.28;margin:14px 0 12px;letter-spacing:-.4px}
    .lead{color:#475569;font-size:15px;line-height:1.85;margin:0;max-width:540px}
    .cta-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
    .btn.lg{padding:12px 18px;font-size:14.5px;border-radius:13px}
    .trust{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:16px;font-size:12.5px;color:#0b5f59;font-weight:600}
    .hero-shot{position:relative}
    .hero-shot img{width:100%;border-radius:16px;border:1px solid #dbe7e6;box-shadow:0 24px 50px -30px rgba(15,23,42,.45);display:block}
    .shot-badge{position:absolute;bottom:10px;inset-inline-start:10px;background:rgba(15,23,42,.72);color:#fff;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px}
    .section{padding:42px 18px}
    .sec-head{margin-bottom:18px}
    h2{font-size:23px;margin:0 0 6px}
    .sub{color:#64748b;font-size:13.5px;margin:0}
    .sub.light{color:#b9dbd6}
    .video-frame{position:relative;padding-top:56.25%;border-radius:16px;overflow:hidden;border:1px solid #dbe7e6;background:#0b3b38}
    .video-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
    .video-fallback{display:grid;grid-template-columns:1fr 1.1fr;gap:18px;background:#fff;border:1px solid #e6eef0;border-radius:16px;padding:18px}
    .vf-txt b{display:block;font-size:16px;margin-bottom:6px}
    .vf-shots{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .vf-shots img{width:100%;border-radius:10px;border:1px solid #e6eef0;display:block}
    .idea-wrap{background:#fff;border-block:1px solid #e6eef0}
    .idea{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
    .idea-card{border:1px solid #e6eef0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:8px;background:#fbfdfd}
    .idea-t{font-size:14.5px}
    .idea-row{display:flex;gap:8px;font-size:12.8px;line-height:1.7;color:#334155}
    .idea-row .lbl{flex:none;font-size:10.5px;font-weight:800;border-radius:6px;padding:2px 7px;height:fit-content}
    .idea-row.before .lbl{background:#fee2e2;color:#b91c1c}
    .idea-row.after .lbl{background:#dcfce7;color:#15803d}
    .feats{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
    .feat{background:#fff;border:1px solid #e6eef0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:5px}
    .feat b{font-size:13.5px}
    .fico{width:32px;height:32px;border-radius:9px;background:#e6f5f3;color:#0f766e;display:grid;place-items:center;margin-bottom:2px}
    .shots-wrap{background:#fff;border-block:1px solid #e6eef0}
    .shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
    figure{margin:0;background:#fff;border:1px solid #e6eef0;border-radius:14px;overflow:hidden}
    figure img{width:100%;display:block;border-bottom:1px solid #eef4f4}
    figcaption{font-size:12px;color:#64748b;padding:9px 12px}
    .demo-box{display:grid;grid-template-columns:1.2fr .8fr;gap:22px;align-items:center;background:linear-gradient(135deg,#0b3b38,#0f766e);color:#eaf7f5;border-radius:20px;padding:26px}
    .demo-box h2{color:#fff}
    .demo-box p{color:#cbe8e4;line-height:1.85;margin:8px 0 0}
    .demo-list{margin:12px 0 0;padding-inline-start:18px;display:grid;gap:5px;font-size:12.8px;color:#d7efec}
    .demo-phone img{width:100%;max-width:260px;display:block;margin:0 auto;border-radius:14px;border:1px solid rgba(255,255,255,.2)}
    .trial-wrap{background:#fff;border-block:1px solid #e6eef0}
    .steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
    .step{background:#fbfdfd;border:1px solid #e6eef0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px}
    .num-badge{width:26px;height:26px;border-radius:50%;background:#0f766e;color:#fff;display:grid;place-items:center;font-weight:800;font-size:13px;flex:none}
    .num-badge.sm{width:22px;height:22px;font-size:12px}
    .trial-note{display:flex;gap:10px;align-items:flex-start;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:13px 15px;margin-top:14px;font-size:12.8px;color:#065f46;line-height:1.8}
    .order-grid{display:grid;grid-template-columns:1.3fr .7fr;gap:16px;align-items:start}
    .order-list{display:flex;flex-direction:column;gap:10px}
    .order-item{display:flex;gap:10px;align-items:flex-start;background:#fff;border:1px solid #e6eef0;border-radius:12px;padding:12px 14px;font-size:13.2px;line-height:1.7}
    .order-card{background:#fff;border:1px solid #e6eef0;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:8px}
    .order-card ul{margin:0;padding-inline-start:18px;display:grid;gap:5px;font-size:12.8px;color:#334155;line-height:1.7}
    .pricing-wrap{background:#fff;border-block:1px solid #e6eef0}
    .plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
    .plan{position:relative;border:1px solid #e2e8f0;border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:6px;background:#fff}
    .plan.hot{border-color:#14b8a6;box-shadow:0 18px 40px -30px rgba(15,118,110,.9)}
    .plan .tag{position:absolute;top:-11px;inset-inline-start:18px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px}
    .pname{font-size:17px}
    .price{display:flex;align-items:baseline;gap:6px;margin-top:4px}
    .price .num{font-size:29px;font-weight:800;color:#0f766e}
    .price .cur{font-size:12.5px;color:#64748b;font-weight:700}
    .monthly{font-size:13px;font-weight:700;color:#334155}
    .plan ul{margin:8px 0 14px;padding-inline-start:18px;display:flex;flex-direction:column;gap:6px}
    .plan li{font-size:12.8px;color:#334155;line-height:1.6}
    .extras{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:14px}
    .extra{background:#f7fafa;border:1px solid #e6eef0;border-radius:12px;padding:10px 14px;display:flex;justify-content:space-between;font-size:13px}
    .extra b{color:#0f766e}
    .note-line{text-align:center;color:#0b5f59;font-weight:700;font-size:12.5px;margin:14px 0 0}
    .faq{display:flex;flex-direction:column;gap:8px}
    details{background:#fff;border:1px solid #e6eef0;border-radius:12px;padding:12px 14px}
    summary{cursor:pointer;font-weight:700;font-size:13.5px}
    details p{margin:8px 0 0;line-height:1.8}
    .contact{background:#0b3b38;color:#e9f7f5;padding:34px 0}
    .contact-in{display:grid;grid-template-columns:1fr 1.2fr;gap:20px;align-items:center}
    .contact h2{color:#fff}
    .contact-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
    .cc{display:flex;flex-direction:column;gap:3px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:10px 12px;color:#e9f7f5}
    .cc span{font-size:11.5px;color:#9dc3bf}
    .cc b{font-size:14px}
    .foot{background:#082a28;color:#9dc3bf;padding:14px 0}
    .foot-in{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
    .foot a{color:#d7ecea}
    .mobile-bar{display:none}
    @media(max-width:900px){
      .hero-in{grid-template-columns:1fr}
      .links{display:none}
      .video-fallback{grid-template-columns:1fr}
      .demo-box{grid-template-columns:1fr}
      .demo-phone{display:none}
      .order-grid{grid-template-columns:1fr}
      .contact-in{grid-template-columns:1fr}
      h1{font-size:26px}
    }
    @media(max-width:560px){
      .section{padding:30px 16px}
      h2{font-size:20px}
      .nav-in{height:58px;gap:8px}
      .brand-txt span{display:none}
      .brand-txt b{font-size:12.5px;max-width:130px}
      .nav-cta .btn.sm{padding:7px 9px;font-size:11.5px}
      .hero{padding:26px 0 22px}
      h1{font-size:23px}
      .lead{font-size:13.5px}
      .btn.lg{padding:11px 14px;font-size:13.5px}
      .cta-row .btn{flex:1 1 auto}
      .demo-box{padding:18px;border-radius:16px}
      .mobile-bar{display:flex;gap:8px;position:fixed;bottom:0;inset-inline:0;padding:8px 10px calc(8px + env(safe-area-inset-bottom));background:rgba(255,255,255,.97);border-top:1px solid #e2e8f0;z-index:40}
      .mobile-bar .btn{flex:1;padding:11px 8px;font-size:13px}
      .page{padding-bottom:70px}
    }
  `],
})
export class WelcomePage {
  sys = ACTIVE_SYSTEM;
  days = TRIAL_DAYS;
  phone = WHATSAPP_DISPLAY;
  year = new Date().getFullYear();
  waOrder = waLink(ACTIVE_SYSTEM.orderMessage);
  waTrial = waLink(ACTIVE_SYSTEM.trialMessage);
  waDemo = waLink(`مرحبًا أحمد، عايز أعرض مباشر على واتساب لنظام ${ACTIVE_SYSTEM.name}.`);
  videoUrl = ACTIVE_SYSTEM.videoId ? `https://www.youtube.com/embed/${ACTIVE_SYSTEM.videoId}?rel=0` : '';

  money(n: number): string { return n.toLocaleString('en-US'); }
  waPlan(p: Plan): string { return planWa(p, this.sys); }
}
