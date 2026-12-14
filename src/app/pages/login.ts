import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <div class="login-wrap">
      <div class="login-art">
        <div class="art-inner">
          <div class="row" style="gap:12px">
            <div class="logo-lg"><app-icon name="pill" [size]="26" /></div>
            <div>
              <div style="font-size:20px;font-weight:800">نظام إدارة الصيدلية</div>
              <div class="tiny" style="color:#a7e3dd">EH Pharmacy System</div>
            </div>
          </div>
          <h1 style="margin:34px 0 10px;font-size:30px;line-height:1.35">
            كل صيدليتك في مكان واحد:<br />مخزون، كاشير، صلاحية، وتقارير
          </h1>
          <p style="color:#c7e6e2;max-width:460px">
            نظام عربي كامل يشتغل على الموبايل والكمبيوتر: أصناف ودفعات بالتشغيلة وتاريخ الانتهاء،
            بيع سريع بالباركود، مرتجعات، مشتريات من الموردين، وتنبيهات قبل انتهاء الصلاحية.
          </p>
          <div class="art-points">
            @for (p of points; track p.t) {
              <div class="art-point">
                <span class="dot"><app-icon name="check" [size]="14" /></span>
                <div><b>{{ p.t }}</b><div class="tiny" style="color:#a7e3dd">{{ p.d }}</div></div>
              </div>
            }
          </div>
        </div>
      </div>

      <div class="login-form">
        <div class="login-card card">
          <div class="card-body">
            <h2 style="font-size:22px">تسجيل الدخول</h2>
            <p class="muted small" style="margin-top:4px">ادخل بيانات حسابك للوصول للنظام</p>
            @if (demoMode()) {
              <div class="note small" style="margin-top:10px">
                دي تجربة بقراءة فقط — البيانات جاهزة، اضغط «دخول» واتفرج على الشاشات من غير ما تعدّل حاجة.
              </div>
            }

            <form (ngSubmit)="submit()" class="stack" style="margin-top:18px">
              <div class="field">
                <label for="u">اسم المستخدم</label>
                <input id="u" name="username" [(ngModel)]="username" autocomplete="username" placeholder="اسم المستخدم" required>
              </div>
              <div class="field">
                <label for="p">كلمة المرور</label>
                <div class="pass-wrap">
                  <input id="p" name="password" [type]="show() ? 'text' : 'password'" [(ngModel)]="password" autocomplete="current-password" placeholder="••••" required>
                  <button type="button" class="icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'إخفاء' : 'إظهار'">
                    <app-icon [name]="show() ? 'close' : 'shield'" [size]="16" />
                  </button>
                </div>
              </div>
              @if (error()) { <div class="alert-err">{{ error() }}</div> }
              <button class="btn block" type="submit" [disabled]="loading()">
                @if (loading()) { <span class="spin"></span> } @else { دخول }
              </button>
            </form>

            <div class="accounts">
              <div class="accounts-title">حساب العرض التجريبي (قراءة فقط)</div>
              <ul class="accounts-list">
                <li><b>demo</b> / <b>123456</b><span>بيتصفح كل الشاشات والتقارير، وأي محاولة تعديل مرفوضة من السيرفر</span></li>
              </ul>
              <div class="tiny muted" style="margin-top:6px">
                حسابك الخاص بتاخده من اللي ركّبلك النظام. الدخول حقيقي عن طريق Firebase Auth والصلاحيات محفوظة على السيرفر.
                <a routerLink="/welcome" style="font-weight:700">عن النظام والأسعار</a>
              </div>
            </div>
          </div>
        </div>
        <div class="tiny muted center" style="margin-top:14px">© {{ year }} {{ storeName() }} — نظام تجريبي (Demo)</div>
      </div>
    </div>
  `,
  styles: [`
    .login-wrap{display:grid;grid-template-columns:1.05fr .95fr;min-height:100vh;background:#fff}
    .login-art{background:radial-gradient(1200px 600px at 20% 0%,#0f766e 0%,#0b3f3a 55%,#072a27 100%);color:#fff;padding:46px;display:flex;align-items:center;position:relative;overflow:hidden}
    .login-art:after{content:'';position:absolute;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,rgba(20,184,166,.35),transparent 65%);inset-inline-end:-160px;bottom:-180px}
    .art-inner{position:relative;z-index:1}
    .logo-lg{width:48px;height:48px;border-radius:14px;background:linear-gradient(135deg,#14b8a6,#0d9488);display:grid;place-items:center;box-shadow:0 10px 30px -10px rgba(20,184,166,.9)}
    .art-points{display:grid;gap:14px;margin-top:34px;max-width:460px}
    .art-point{display:flex;gap:10px;align-items:flex-start}
    .dot{width:22px;height:22px;border-radius:50%;background:rgba(20,184,166,.22);display:grid;place-items:center;color:#5eead4;flex:none;margin-top:2px}
    .login-form{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:34px 22px;background:#f7fafa}
    .login-card{width:100%;max-width:420px}
    .pass-wrap{position:relative;display:flex;align-items:center;gap:8px}
    .pass-wrap .icon-btn{flex:none}
    .alert-err{background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:600}
    .accounts{margin-top:16px;border:1px dashed #cbd5e1;border-radius:12px;padding:10px 12px;background:#f8fafc}
    .accounts-title{font-size:12px;font-weight:700;color:#0f766e;margin-bottom:6px}
    .accounts-list{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:12px}
    .accounts-list li{display:flex;gap:8px;align-items:baseline;color:#0f172a}
    .accounts-list li span{color:#64748b}
    .demo-accounts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .demo-acc{display:flex;flex-direction:column;gap:2px;text-align:right;background:#fff;border:1px solid #e2e8f0;border-radius:11px;padding:9px 11px;cursor:pointer;font-size:13px}
    .demo-acc:hover{border-color:#14b8a6;background:#f0fbf9}
    @media(max-width:900px){.login-wrap{grid-template-columns:1fr}.login-art{padding:26px 20px}.login-art h1{font-size:23px!important;margin-top:22px!important}.art-points{margin-top:20px;gap:10px}}
  `],
})
export class LoginPage {
  private auth = inject(Auth);
  private db = inject(Db);
  private router = inject(Router);

  username = '';
  password = '';
  error = signal('');
  loading = signal(false);
  show = signal(false);
  year = new Date().getFullYear();

  points = [
    { t: 'بيع سريع بالباركود', d: 'بحث بالاسم أو الباركود، خصم، وطباعة إيصال 80 مم' },
    { t: 'متابعة الصلاحية والتشغيلات', d: 'كل صنف بدفعاته ورقم التشغيلة وتاريخ الانتهاء' },
    { t: 'تقارير وأرباح', d: 'مبيعات اليوم والفترة، الأكثر مبيعًا، والأرباح التقديرية' },
  ];

  demoMode = signal(false);

  constructor() {
    const wantsDemo = new URLSearchParams(window.location.search).get('demo') === '1';
    if (this.auth.isLoggedIn()) {
      if (wantsDemo) this.clearDemoParam();
      this.router.navigateByUrl('/dashboard');
      return;
    }
    // زر «جرّب النظام» في صفحة البيع، ولينك «ادخل بحساب تجريبي» في البورتفوليو، بيوصلوا هنا بـ?demo=1
    if (wantsDemo) {
      this.username = 'demo';
      this.password = '123456';
      this.demoMode.set(true);
      // بندخل لوحدنا بعد ما الشاشة تترسم، عشان الزائر ميعملش أي خطوة
      setTimeout(() => {
        if (!this.loading() && !this.auth.isLoggedIn()) void this.submit();
      }, 0);
    }
  }

  /** بنشيل ?demo من اللينك بعد الدخول، عشان الريلود ميعملش دخول تلقائي كل مرة */
  private clearDemoParam(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('demo')) return;
    url.searchParams.delete('demo');
    const qs = url.searchParams.toString();
    window.history.replaceState(null, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
  }

  storeName(): string { return this.db.settings().storeName; }

  async submit() {
    this.error.set('');
    if (!this.username.trim()) { this.error.set('اكتب اسم المستخدم'); return; }
    if (!this.password) { this.error.set('اكتب كلمة المرور'); return; }
    this.loading.set(true);
    const err = await this.auth.login(this.username, this.password);
    this.loading.set(false);
    if (err) { this.error.set(err); return; }
    this.clearDemoParam();
    this.router.navigateByUrl('/dashboard');
  }
}
