import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { DeviceBackup } from '../core/device-backup';
import { Toast } from '../core/toast';
import { Role } from '../core/models';
import { roleLabel } from '../core/util';
import { Icon } from '../shared/icon';

interface NavItem { path: string; label: string; icon: string; roles: Role[]; badge?: number; }

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  template: `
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
        </main>
      </div>

      <nav class="bottom-nav">
        @for (n of mobileNav(); track n.path) {
          <a [routerLink]="n.path" routerLinkActive="active">
            <app-icon [name]="n.icon" [size]="21" />
            <span>{{ n.short }}</span>
          </a>
        }
      </nav>
    </div>
  `,
})
export class Shell {
  auth = inject(Auth);
  private db = inject(Db);
  private router = inject(Router);
  private deviceBackup = inject(DeviceBackup);
  private toast = inject(Toast);

  user = this.auth.user;
  roleLabel = roleLabel;
  today = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  title = signal('لوحة التحكم');

  storeName = computed(() => this.db.settings().storeName);
  initial = computed(() => (this.user()?.name || '?').trim().charAt(0));

  private allNav: NavItem[] = [
    { path: '/dashboard', label: 'لوحة التحكم', icon: 'dashboard', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/pos', label: 'الكاشير', icon: 'cart', roles: ['admin', 'pharmacist', 'cashier'] },
    { path: '/items', label: 'الأصناف والمخزون', icon: 'box', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    { path: '/invoices', label: 'الفواتير والمرتجعات', icon: 'receipt', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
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

  nav = computed<NavItem[]>(() => {
    const r = this.auth.role();
    if (!r) return [];
    const alerts = this.db.alertSummary().total;
    return this.allNav
      .filter(n => n.roles.includes(r))
      .map(n => n.path === '/alerts' && alerts > 0 ? { ...n, badge: alerts } : n);
  });

  mobileNav = computed(() => {
    const r = this.auth.role();
    const base: Array<NavItem & { short: string }> = [
      { path: '/dashboard', label: 'لوحة التحكم', short: 'الرئيسية', icon: 'dashboard', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/pos', label: 'الكاشير', short: 'بيع', icon: 'cart', roles: ['admin', 'pharmacist', 'cashier'] },
      { path: '/items', label: 'الأصناف', short: 'الأصناف', icon: 'box', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/invoices', label: 'الفواتير', short: 'الفواتير', icon: 'receipt', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
      { path: '/shifts', label: 'الورديات والدرج', short: 'الوردية', icon: 'clock', roles: ['admin', 'pharmacist', 'cashier'] },
      { path: '/alerts', label: 'التنبيهات', short: 'تنبيهات', icon: 'bell', roles: ['admin', 'pharmacist', 'cashier', 'viewer'] },
    ];
    const list = base.filter(b => !!r && b.roles.includes(r));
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
    this.router.events.subscribe(() => this.syncTitle());
    this.syncTitle();
    // النسخ على جهاز العميل (بيشتغل والنظام مفتوح — المتصفح مش بيسمح بيه والتطبيق مقفول)
    this.deviceBackup.start(() => this.db.snapshotPayload());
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
