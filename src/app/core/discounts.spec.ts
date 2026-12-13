import { describe, expect, it } from 'vitest';
import { discountLimit, quoteDiscounts, refundAmount } from './discounts';

describe('discount arithmetic', () => {
  it('applies item discounts first and allocates invoice discounts proportionally', () => {
    const quote = quoteDiscounts([{ qty: 1, price: 10, discount: 20 }, { qty: 1, price: 12, discount: 0 }], 10, 'percent');
    expect(quote.net).toEqual([7.2, 10.8]);
    expect(quote.total).toBe(18);
    expect(quote.discount).toBe(4);
    expect(quote.overLimit(10)).toBe(true);
  });
  it('preserves each cent with indivisible discounts and repeated partial refunds', () => {
    const quote = quoteDiscounts([{ qty: 3, price: 1, discount: 0 }, { qty: 1, price: 1, discount: 0 }], 0.03, 'amount');
    expect(quote.net).toEqual([2.98, 0.99]);
    expect(quote.total).toBe(3.97);
    expect([0, 1, 2].map(previous => refundAmount(2.98, 3, previous, 1))).toEqual([0.99, 1, 0.99]);
  });
  it('clamps discounts and allows exactly the configured limit', () => {
    const line = { qty: 1, price: 8, discount: 0 };
    expect(discountLimit(undefined)).toBe(10);
    expect(discountLimit(0)).toBe(0);
    expect(quoteDiscounts([line], 10, 'percent').overLimit(10)).toBe(false);
    expect(quoteDiscounts([line], 1000, 'amount').total).toBe(0);
  });
});
