export type DiscountMode = 'amount' | 'percent';

const cents = (amount: number) => Math.round(amount * 100);
const clamp = (value: number, max: number) => Number.isFinite(value) ? Math.min(Math.max(0, value), max) : 0;

export function discountLimit(value: number | undefined): number {
  return value == null ? 10 : clamp(value, 100);
}

export function quoteDiscounts(
  lines: readonly { qty: number; price: number; discount: number }[],
  value: number,
  mode: DiscountMode,
) {
  const gross = lines.map(l => Math.max(0, cents(l.qty * l.price)));
  const direct = lines.map((l, i) => Math.round(clamp(l.discount, 100) * gross[i] / 100));
  const afterLines = gross.map((g, i) => g - direct[i]);
  const base = afterLines.reduce((a, b) => a + b, 0);
  const invoice = mode === 'percent' ? Math.round(base * clamp(value, 100) / 100) : cents(clamp(value, base / 100));
  let running = 0;
  let allocated = 0;
  const net = afterLines.map(amount => {
    running += amount;
    const next = base ? Math.round(invoice * running / base) : 0;
    const result = amount - (next - allocated);
    allocated = next;
    return result / 100;
  });
  const grossTotal = gross.reduce((a, b) => a + b, 0);
  const combined = grossTotal - base + invoice;
  return {
    gross: grossTotal / 100,
    lineDiscount: (grossTotal - base) / 100,
    invoiceDiscount: invoice / 100,
    discount: combined / 100,
    total: (grossTotal - combined) / 100,
    net,
    overLimit: (limit: number) => combined * 100 > grossTotal * discountLimit(limit),
  };
}

// Cumulative rounding preserves the exact sale-line total across partial refunds.
export function refundAmount(netTotal: number, sold: number, alreadyReturned: number, quantity: number): number {
  if (sold <= 0 || quantity <= 0) return 0;
  const total = cents(netTotal);
  const start = clamp(alreadyReturned, sold);
  const end = clamp(start + quantity, sold);
  return (Math.round(total * end / sold) - Math.round(total * start / sold)) / 100;
}
