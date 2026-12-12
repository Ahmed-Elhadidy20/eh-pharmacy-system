export const EGP = new Intl.NumberFormat('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function money(n: number | null | undefined): string {
  const v = Number(n || 0);
  return EGP.format(v) + ' ج.م';
}

export function moneyShort(n: number | null | undefined): string {
  const v = Math.round(Number(n || 0));
  return v.toLocaleString('en-US') + ' ج.م';
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function todayISO(): string {
  const d = new Date();
  return ymd(d);
}

export function ymd(d: Date): string {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + n);
  return x;
}

export function fmtDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function fmtDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return '—';
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const ap = h < 12 ? 'ص' : 'م';
  return `${fmtDate(d)} - ${h12}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
}

export function daysUntil(iso: string): number {
  const d = new Date(iso + 'T23:59:59');
  const now = new Date();
  return Math.ceil((d.getTime() - now.getTime()) / 86400000);
}

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

export function downloadCsv(filename: string, rows: (string | number)[][]): void {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csv = '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function roleLabel(r: string): string {
  switch (r) {
    case 'admin': return 'مدير';
    case 'pharmacist': return 'صيدلي';
    case 'cashier': return 'كاشير';
    case 'viewer': return 'عرض تجريبي';
    default: return r;
  }
}

export function paymentLabel(p: string): string {
  switch (p) {
    case 'cash': return 'نقدي';
    case 'card': return 'بطاقة';
    case 'wallet': return 'محفظة';
    case 'credit': return 'آجل';
    default: return p;
  }
}
