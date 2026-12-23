import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Auth, type Perm } from '../core/auth';
import { Db } from '../core/store';
import { DeviceBackup } from '../core/device-backup';
import { DriveBackup } from '../core/drive-backup';
import { clearDemoSession } from '../core/demo';
import { Toast } from '../core/toast';
import { Trial } from '../core/trial';
import { TRIAL_DAYS, WHATSAPP_DISPLAY, waLink } from '../core/flags';
import { Role } from '../core/models';
import { roleLabel } from '../core/util';
import { Icon } from '../shared/icon';
import { TrialGate } from './trial-gate';

interface NavItem { path: string; label: string; icon: string; roles: Role[]; permission?: 'receive' | 'returns'; badge?: number; }

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, TrialGate],
  template: `
    @if (demo()) {
      <div class="demo-bar">
        <span class="tag">وضع تجريبي</span>
        <span class="txt">كل اللي بتعمله هنا بيتجرب ومش بيتحفظ — بيتشال أول ما تقفل الصفحة.</span>
        <a class="demo-link" [href]="waTrial" target="_blank" rel="noopener">اطلب حساب {{ days }} يوم</a>
        <button class="demo-exit" (click)="exitDemo()">خروج من الديمو</button>
      </div>
    }
    @if (!demo() && db.trialUntil()) {
      <div class="store-trial" [class.over]="db.trialLocked()">
        @if (db.trialLocked()) {
          <span class="tag">التجربة خلصت</span>
          <span class="txt">النظام في وضع القراءة فقط — بياناتك كلها محفوظة زي ما هي. فعّل الاشتراك عشان تكمّل بيع وإضافة.</span>
          <a class="cta" [href]="waStoreTrial" target="_blank" rel="noopener">فعّل الاشتراك</a>
        } @else {
          <span class="tag ok">تجربة</span>
          <span class="txt">فاضل <b>{{ db.trialDaysLeft() }}</b> يوم في التجربة — لحد {{ trialUntilDate() }}</span>
          <a class="cta" [href]="waStoreTrial" target="_blank" rel="noopener">كمّل الاشتراك</a>
        }
      </div>
    }
    <div class="app">
      <aside class="sidebar">
        <div class="side-brand">
          <div class="logo"><app-icon name="pill" [size]="20" /></div>
          <div>
            <b>{{ storeName() }}</b>
            <span>نظام إدارة الصيدلية</span>
          </div>
        </div>
        <nav class="side-nav">
          @for (n of nav(); track n.path) {
            <a [routerLink]="n.path" routerLinkActive="active">
              <span class="ico"><app-icon [name]="n.icon" [size]="18" /></span>
              <span class="grow">{{ n.label }}</span>
              @if (n.badge) { <span class="badge danger" style="padding:1px 7px">{{ n.badge }}</span> }
            </a>
          }
        </nav>
        <div class="side-foot">
          <div class="row between">
            <span>{{ user()?.name }}</span>
            <span class="badge" style="background:rgba(255,255,255,.1);color:#c7e6e2;border-color:rgba(255,255,255,.15)">{{ roleLabel(user()?.role || '') }}</span>
          </div>
          <button class="btn ghost sm block" style="margin-top:8px;background:transparent;color:#c7e6e2;border-color:rgba(255,255,255,.18)" (click)="logout()">
            <app-icon name="logout" [size]="15" /> خروج
          </button>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <div class="grow">
            <div class="title">{{ title() }}</div>
            <div class="sub">{{ today }}</div>
          </div>
          @if (trialLeft() !== null && !demo()) {
            <a class="trial-chip" [class.warn]="trialLeft()! <= 3" [href]="trial.waContinue" target="_blank" rel="noopener" [title]="'فاضل في التجربة ' + trialLeft() + ' يوم'">
              <app-icon name="clock" [size]="14" />
              <span>التجربة: {{ trialLeft() }} يوم</span>
            </a>
          }
          @if (db.localMode()) {
            <span class="sync-chip" [title]="db.localEngine?.bridge.reason() || 'فايربيس شغال'"
              [style.background]="db.localEngine?.bridge.state() === 'ok' ? '#ecfdf5' : '#fffbeb'"
              [style.color]="db.localEngine?.bridge.state() === 'ok' ? '#047857' : '#b45309'">
              {{ db.localEngine?.bridge.state() === 'ok' ? 'سحابة' : 'على الجهاز' }}
            </span>
          }
          @if (pendingCount() > 0) {
            <button class="sync-chip" (click)="showPending()" [title]="pendingTitle()">
              <app-icon name="upload" [size]="15" />
              <span class="num">{{ pendingCount() }}</span>
            </button>
          }
          @if (auth.can('sell')) {
            <a class="btn sm" routerLink="/pos"><app-icon name="cart" [size]="16" /> بيع سريع</a>
          }
          <div class="user-chip">
            <span class="avatar">{{ initial() }}</span>
            <div class="tiny" style="line-height:1.15">
              <div style="font-weight:700">{{ user()?.name }}</div>
              <div class="muted">{{ roleLabel(user()?.role || '') }}</div>
            </div>
          </div>
          <button class="icon-btn" (click)="logout()" aria-label="خروج"><app-icon name="logout" [size]="17" /></button>
        </header>

        <main class="content">
          @if (db.syncError()) {
            <div class="alert-err" style="margin-bottom:12px">
              <b>مشكلة في الحفظ على السيرفر:</b> {{ db.syncError() }}
              <div class="tiny" style="margin-top:4px">
                التغييرات اللي عملتها لسه في الشاشة بس ومش متسجلة. متقفلش الصفحة، ولو الخطأ فضل ظاهر جرّب تعمل تحديث.
              </div>
            </div>
          }
          <router-outlet />
          @if (trial.blocked()) {
            <div class="gate-cover"><app-trial-gate /></div>
          }
        </main>
      </div>

      <nav class="bottom-nav">
        @for (n of mobileNav(); track n.path) {
          <a [routerLink]="n.path" routerLinkActive="active" [attr.aria-label]="n.path === '/receive' ? n.label : null">
            <app-icon [name]="n.icon" [size]="21" />
            <span>{{ n.short }}</span>
          </a>
        }
      </nav>
    </div>
  `,
  styles: [`
    .store-trial{position:sticky;top:0;z-index:44;display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#ecfdf5;color:#065f46;border-bottom:1px solid #a7f3d0;padding:7px 14px;font-size:12.5px;font-weight:600}
    .store-trial.over{background:#fef2f2;color:#991b1b;border-bottom-color:#fecaca}
    .store-trial .tag{background:#0d9488;color:#fff;font-weight:800;padding:2px 9px;border-radius:999px;font-size:11px}
    .store-trial.over .tag{background:#dc2626}
    .store-trial .txt{flex:1;min-width:180px;line-height:1.5}
    .store-trial .cta{background:#0d9488;color:#fff;font-weight:800;padding:4px 10px;border-radius:9px;white-space:nowrap}
    .store-trial.over .cta{background:#dc2626}
    .demo-bar{position:sticky;top:0;z-index:45;display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#0f172a;color:#e2e8f0;padding:7px 14px;font-size:12px}
    .demo-bar .tag{background:#f59e0b;color:#111827;font-weight:800;padding:2px 9px;border-radius:999px;font-size:11px}
    .demo-bar .txt{flex:1;min-width:180px;line-height:1.5}
    .demo-bar .demo-link{background:#14b8a6;color:#04211f;font-weight:800;padding:4px 10px;border-radius:9px;white-space:nowrap}
    .demo-bar .demo-exit{background:transparent;color:#cbd5e1;border:1px solid rgba(255,255,255,.3);border-radius:9px;padding:4px 10px;font-weight:700;cursor:pointer;white-space:nowrap}
    .demo-bar .demo-exit:hover{background:rgba(255,255,255,.08);color:#fff}
    .trial-chip{display:inline-flex;align-items:center;gap:5px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;border-radius:999px;padding:5px 10px;font-size:12px;font-weight:700;white-space:nowrap}
    .trial-chip.warn{background:#fef3c7;color:#92400e;border-color:#fde68a}
    .gate-cover{position:fixed;inset:0;background:var(--bg);z-index:70;overflow:auto}
    @media(max-width:980px){.demo-bar{padding:6px 10px;font-size:11.5px;gap:6px}.demo-bar .txt{min-width:120px}.trial-chip span{display:none}}
  `],
})
export class Shell {
  auth = inject(Auth);
  trial = inject(Trial);
  private db = inject(Db);
  private router = inject(Router);
  private deviceBackup = inject(DeviceBackup);
  private driveBackup = inject(DriveBackup);
  private toast = inject(Toast);

  demo = () => this.db.demo;
  days = TRIAL_DAYS;
  waTrial = waLink(`مرحبًا أحمد، عايز حساب تجربة ${TRIAL_DAYS} يوم لنظام إدارة الصيدلية. اسم النشاط: … والمحافظة: …`);
  trialLeft = this.trial.daysLeft;

  // ---- تجربة المتجر (settings/main.trialUntil) ----
  waStoreTrial = waLink(`مرحبًا أحمد، عايز أفعّل اشتراك نظام إدارة الصيدلية بعد التجربة.`);
  trialUntilDate = computed(() => {
    const u = this.db.trialUntil();
    if (!u) return '';
    return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(u));
  });

  /**
   * التجربة خلصت → كل أزرار الإضافة/التعديل/الحذف تتقفل برسالة.
   * الاعتراض في مرحلة capture عشان يسبق هاندلر الزرار نفسه.
   * القراءة والتصدير والطباعة مش بيتلمسوا.
   */
  private readonly lockWords = ['إضافة', 'اضافة', 'جديد', 'جديدة', 'تعديل', 'حذف', 'حفظ', 'مسح', 'دفع', 'استلام', 'تقفيل', 'ترحيل', 'مرتجع', 'بيع', 'خصم', 'تسجيل', 'تأكيد', 'تفعيل'];
  private readonly allowWords = ['تنزيل', 'تصدير', 'طباعة', 'عرض', 'بحث', 'فلتر', 'خروج', 'كمّل', 'فعّل'];
  private readonly onLockedClick = (e: MouseEvent) => {
    if (!this.db.trialLocked()) return;
    const el = (e.target as HTMLElement | null)?.closest('button, a.btn, a.side-link');
    if (!el) return;
    const text = (el.textContent || '').trim();
    if (!text) return;
    if (this.allowWords.some(w => text.includes(w))) return;
    if (!this.lockWords.some(w => text.includes(w))) return;
    e.preventDefault();
    e.stopPropagation();
    this.toast.show('التجربة خلصت — فعّل الاشتراك عشان تعدّل أو تضيف');
  };

  exitDemo() {
    clearDemoSession();
    window.location.replace('/welcome');
  }

  user = this.auth.user;
  roleLabel = roleLabel;
  today = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  title = signal('لوحة التحكم');

  storeName = computed(() => this.db.settings().storeName);
  initial = computed(() => (this.user()?.name || '?').trim().charAt(0));

  private readonly receiveNav:NavItem&{short:string}={path:'/receive',label:'استلام الأصناف',short:'استلام',icon:'truck',roles:[],permission:'receive'};

  private allNav: NavItem[] = [
    { path: '/dashboard', label: 'لوحة التحكم', icon: 'dashboard', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/pos', label: 'الكاشير', icon: 'cart', roles: ['admin', 'pharmacist', 'cashier'] },
    this.receiveNav,
    { path: '/items', label: 'الأصناف والمخزون', icon: 'box', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/invoices', label: 'الفواتير والمرتجعات', icon: 'receipt', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/returns', label: 'المرتجعات', icon: 'logout', roles: [], permission: 'returns' },
    { path: '/customers', label: 'العملاء والآجل', icon: 'users', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/shifts', label: 'الورديات والدرج', icon: 'clock', roles: ['admin', 'pharmacist', 'cashier'] },
    { path: '/insurance', label: 'التعاقدات والتأمين', icon: 'receipt', roles: ['admin', 'pharmacist'] },
    { path: '/dispensing', label: 'سجل صرف الروشتات', icon: 'receipt', roles: ['admin', 'pharmacist'] },
    { path: '/stocktake', label: 'الجرد والتسويات', icon: 'box', roles: ['admin', 'pharmacist', 'viewer'] },
    { path: '/purchases', label: 'المشتريات والتوريد', icon: 'truck', roles: ['admin', 'pharmacist', 'viewer'] },
    { path: '/suppliers', label: 'الموردين', icon: 'store', roles: ['admin', 'pharmacist', 'viewer'] },
    { path: '/alerts', label: 'التنبيهات', icon: 'bell', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/reports', label: 'التقارير', icon: 'chart', roles: ['admin', 'pharmacist', 'viewer'] },
    { path: '/audit', label: 'سجل الحركات', icon: 'shield', roles: ['admin', 'pharmacist'] },
    { path: '/help', label: 'المساعدة', icon: 'shield', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/settings', label: 'الإعدادات والمستخدمين', icon: 'settings', roles: ['admin'] },
  ];

  private allowsNav(path: string): boolean {
    const byPath: Record<string, Perm> = {
      '/dashboard':'reports','/pos':'sell','/receive':'receive','/items':'items.edit','/invoices':'returns','/returns':'returns',
      '/customers':'reports','/shifts':'shifts','/insurance':'purchases','/dispensing':'dispensing','/stocktake':'profit',
      '/purchases':'purchases','/suppliers':'suppliers.edit','/alerts':'alerts','/reports':'reports','/audit':'audit','/settings':'settings',
    };
    const needed = byPath[path];
    return needed ? this.auth.can(needed) : path === '/help';
  }

  nav = computed<NavItem[]>(() => {
    const r = this.auth.role();
    if (!r) return [];
    const alerts = this.db.alertSummary().total;
    return this.allNav
      .filter(n => (n.permission ? this.auth.can(n.permission) : n.roles.includes(r)) && this.allowsNav(n.path))
      .map(n => n.path === '/alerts' && alerts > 0 ? { ...n, badge: alerts } : n);
  });

  mobileNav = computed(() => {
    const r = this.auth.role();
    const base: Array<NavItem & { short: string }> = [
      { path: '/dashboard', label: 'لوحة التحكم', short: 'الرئيسية', icon: 'dashboard', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/pos', label: 'الكاشير', short: 'بيع', icon: 'cart', roles: ['admin', 'pharmacist', 'cashier'] },
      this.receiveNav,
      { path: '/items', label: 'الأصناف', short: 'الأصناف', icon: 'box', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/invoices', label: 'الفواتير', short: 'الفواتير', icon: 'receipt', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/returns', label: 'المرتجعات', short: 'مرتجع', icon: 'logout', roles: [], permission: 'returns' },
      { path: '/shifts', label: 'الورديات والدرج', short: 'الوردية', icon: 'clock', roles: ['admin', 'pharmacist', 'cashier'] },
      { path: '/alerts', label: 'التنبيهات', short: 'تنبيهات', icon: 'bell', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/settings', label: 'الإعدادات والمستخدمين', short: 'إعدادات', icon: 'settings', roles: ['admin'] },
      { path: '/help', label: 'المساعدة', short: 'مساعدة', icon: 'shield', roles: ['pharmacist', 'cashier', 'viewer'] },
    ];
    const list = base.filter(b => !!r && (b.permission ? this.auth.can(b.permission) : b.roles.includes(r)) && this.allowsNav(b.path));
    return list;
  });

  /** فواتير اتسجلت على الجهاز ولسه ما وصلتش السيرفر — عدّاد هادي في الهيدر بس */
  pendingCount = computed(() => this.db.pendingOffline().length);
  pendingTitle = computed(() => `${this.pendingCount()} فاتورة مستنية الرفع`);

  showPending() {
    const n = this.pendingCount();
    this.toast.show(n === 1 ? 'فاتورة واحدة لسه بتترفع — هتتسجل لوحدها' : `${n} فواتير لسه بتترفع — هتتسجل لوحدها`);
  }

  constructor() {
    // التجربة خلصت → اعتراض أزرار الكتابة قبل ما توصل لهاندلرها
    document.addEventListener('click', this.onLockedClick, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('click', this.onLockedClick, true));
    this.router.events.subscribe(() => this.syncTitle());
    this.syncTitle();
    // وضع الديمو: مفيش نسخ ولا مزامنة ولا نسخة يومية — كل حاجة مؤقتة
    if (this.db.demo) return;
    // النسخ على جهاز العميل (بيشتغل والنظام مفتوح — المتصفح مش بيسمح بيه والتطبيق مقفول)
    this.deviceBackup.start(() => this.db.snapshotPayload());
    // النسخة اللحظية: أي عملية ناجحة بتحدّث نسخة الجهاز بعد شوية ثواني
    this.db.onWrite = () => {
      this.deviceBackup.scheduleLive();
      // نسخة تلقائية على درايف العميل بعد كل عملية ناجحة (لو مربوط)
      this.driveBackup.schedule(this.db.snapshotPayload());
    };
    // لو المتجر مربوط بدرايف قبل كده: نجدّد التوكن بصمت ونحدّث قائمة النسخ
    void this.driveBackup.init();
    // نسخة احتياطية يومية تلقائية أول ما المدير يفتح النظام
    if (this.auth.can('settings')) {
      setTimeout(() => {
        const u = this.auth.user();
        if (u) void this.db.ensureDailyBackup(u.name, u.id);
      }, 4000);
    }
  }

  private syncTitle() {
    let r = this.router.routerState.root;
    while (r.firstChild) r = r.firstChild;
    const t = (r.snapshot?.data?.['title'] as string) || 'لوحة التحكم';
    this.title.set(t);
  }

  async logout() {
    await this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
