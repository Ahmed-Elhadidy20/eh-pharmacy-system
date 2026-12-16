import { Routes } from '@angular/router';
import { adminGuard, authGuard, permGuard } from './core/guards';

export const routes: Routes = [
  {
    path: 'welcome',
    loadComponent: () => import('./pages/welcome').then(m => m.WelcomePage),
    title: 'نظام إدارة الصيدلية | صيدلية النور',
  },
  {
    path: 'login',
    loadComponent: () => import('./pages/login').then(m => m.LoginPage),
    title: 'تسجيل الدخول | نظام إدارة الصيدلية',
  },
  // الديمو الكامل: بيدخل على طول ببيانات جاهزة، وكل تعديل فيه بيتشال أول ما الزائر يخرج
  { path: 'demo', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/shell').then(m => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', canActivate: [permGuard('reports')], loadComponent: () => import('./pages/dashboard').then(m => m.DashboardPage), data: { title: 'لوحة التحكم' }, title: 'لوحة التحكم | نظام إدارة الصيدلية' },
      { path: 'pos', canActivate: [permGuard('sell')], loadComponent: () => import('./pages/pos').then(m => m.PosPage), data: { title: 'الكاشير' }, title: 'الكاشير | نظام إدارة الصيدلية' },
      { path: 'items', canActivate: [permGuard('items.edit')], loadComponent: () => import('./pages/items').then(m => m.ItemsPage), data: { title: 'الأصناف والمخزون' }, title: 'الأصناف والمخزون | نظام إدارة الصيدلية' },
      { path: 'invoices', canActivate: [permGuard('returns')], loadComponent: () => import('./pages/invoices').then(m => m.InvoicesPage), data: { title: 'الفواتير والمرتجعات' }, title: 'الفواتير | نظام إدارة الصيدلية' },
      { path: 'returns', canActivate: [permGuard('returns')], loadComponent: () => import('./pages/invoices').then(m => m.InvoicesPage), data: { title: 'المرتجعات', tab: 'returns' }, title: 'المرتجعات | نظام إدارة الصيدلية' },
      { path: 'customers', canActivate: [permGuard('reports')], loadComponent: () => import('./pages/customers').then(m => m.CustomersPage), data: { title: 'العملاء والآجل' }, title: 'العملاء والآجل | نظام إدارة الصيدلية' },
      { path: 'purchases', canActivate: [permGuard('purchases')], loadComponent: () => import('./pages/purchases').then(m => m.PurchasesPage), data: { title: 'المشتريات والتوريد' }, title: 'المشتريات | نظام إدارة الصيدلية' },
      { path: 'suppliers', canActivate: [permGuard('suppliers.edit')], loadComponent: () => import('./pages/suppliers').then(m => m.SuppliersPage), data: { title: 'الموردين' }, title: 'الموردين | نظام إدارة الصيدلية' },
      { path: 'insurance', canActivate: [permGuard('purchases')], loadComponent: () => import('./pages/insurance').then(m => m.InsurancePage), data: { title: 'التعاقدات والتأمين' }, title: 'التعاقدات والتأمين | نظام إدارة الصيدلية' },
      { path: 'dispensing', canActivate: [permGuard('dispensing')], loadComponent: () => import('./pages/dispensing').then(m => m.DispensingPage), data: { title: 'سجل صرف الروشتات' }, title: 'سجل صرف الروشتات | نظام إدارة الصيدلية' },
      { path: 'receive', canActivate: [permGuard('receive')], loadComponent: () => import('./pages/receive').then(m => m.ReceivePage), data: { title: 'استلام الأصناف' }, title: 'استلام الأصناف | نظام إدارة الصيدلية' },
      { path: 'stocktake', canActivate: [permGuard('profit')], loadComponent: () => import('./pages/stocktake').then(m => m.StocktakePage), data: { title: 'الجرد والتسويات' }, title: 'الجرد والتسويات | نظام إدارة الصيدلية' },
      { path: 'shifts', canActivate: [permGuard('shifts')], loadComponent: () => import('./pages/shifts').then(m => m.ShiftsPage), data: { title: 'الورديات والدرج' }, title: 'الورديات | نظام إدارة الصيدلية' },
      { path: 'audit', canActivate: [permGuard('audit')], loadComponent: () => import('./pages/audit').then(m => m.AuditPage), data: { title: 'سجل الحركات' }, title: 'سجل الحركات | نظام إدارة الصيدلية' },
      { path: 'alerts', canActivate: [permGuard('alerts')], loadComponent: () => import('./pages/alerts').then(m => m.AlertsPage), data: { title: 'التنبيهات' }, title: 'التنبيهات | نظام إدارة الصيدلية' },
      { path: 'reports', canActivate: [permGuard('reports')], loadComponent: () => import('./pages/reports').then(m => m.ReportsPage), data: { title: 'التقارير' }, title: 'التقارير | نظام إدارة الصيدلية' },
      { path: 'help', loadComponent: () => import('./pages/help').then(m => m.HelpPage), data: { title: 'المساعدة' }, title: 'المساعدة | نظام إدارة الصيدلية' },
      { path: 'settings', canActivate: [adminGuard], loadComponent: () => import('./pages/settings').then(m => m.SettingsPage), data: { title: 'الإعدادات والمستخدمين' }, title: 'الإعدادات | نظام إدارة الصيدلية' },
    ],
  },
  { path: '**', redirectTo: '' },
];
