import { describe, it, expect } from 'vitest';
import { effectivePermissions } from './permissions';

describe('pharmacy role limits', () => {
  it('grants sale, receipt and returns to legacy cashiers', () => expect(effectivePermissions('cashier', undefined)).toEqual(['sell','receive','returns']));
  it('still refuses cost, administration and deletion for cashiers', () => {
    for (const denied of ['profit','users','settings','items.delete','items.edit','purchases','shifts','void','dispensing','reports','audit']) {
      expect(effectivePermissions('cashier', undefined)).not.toContain(denied);
    }
  });
  it('does not widen cashier permissions, including for explicit spoofed grants', () => expect(effectivePermissions('cashier', ['receive','profit','users','settings','purchases'])).toEqual(['receive']));
  it('treats empty and malformed permission arrays as no grants', () => {
    expect(effectivePermissions('cashier', [])).toEqual([]);
    expect(effectivePermissions('cashier', 'sell')).toEqual([]);
  });
  it('keeps administrator capabilities without historical grants', () => expect(effectivePermissions('admin', undefined)).toContain('users'));
});
