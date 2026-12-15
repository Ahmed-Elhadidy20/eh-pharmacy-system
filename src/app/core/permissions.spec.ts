import { describe, it, expect } from 'vitest';
import { effectivePermissions } from './permissions';

describe('pharmacy role limits', () => {
  it('grants only sale and receipt to legacy cashiers', () => expect(effectivePermissions('cashier', undefined)).toEqual(['sell','receive']));
  it('does not widen cashier permissions, including for explicit spoofed grants', () => expect(effectivePermissions('cashier', ['receive','profit','users','settings','purchases'])).toEqual(['receive']));
  it('treats empty and malformed permission arrays as no grants', () => {
    expect(effectivePermissions('cashier', [])).toEqual([]);
    expect(effectivePermissions('cashier', 'sell')).toEqual([]);
  });
  it('keeps administrator capabilities without historical grants', () => expect(effectivePermissions('admin', undefined)).toContain('users'));
});
