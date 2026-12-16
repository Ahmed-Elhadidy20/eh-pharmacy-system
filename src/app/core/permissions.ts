import type { Role } from './models';

export type Perm =
  | 'sell' | 'receive' | 'returns' | 'items.edit' | 'items.delete' | 'purchases' | 'suppliers.edit'
  | 'reports' | 'profit' | 'alerts' | 'settings' | 'users' | 'shifts' | 'audit' | 'void' | 'dispensing';

/** Keep in sync with firestore.rules. Untrusted grants can only narrow a role's permitted actions. */
const ROLE_MAXIMUM: Record<Role, readonly Perm[]> = {
  admin: ['sell','receive','returns','items.edit','items.delete','purchases','suppliers.edit','reports','profit','alerts','settings','users','shifts','audit','void','dispensing'],
  pharmacist: ['sell','receive','returns','items.edit','suppliers.edit','reports','profit','alerts','shifts','audit','void','dispensing'],
  cashier: ['sell','receive','returns'],
  viewer: [],
};

export function allowedPermissions(role: Role): readonly Perm[] { return ROLE_MAXIMUM[role] ?? []; }

export function effectivePermissions(role: Role, stored: unknown): Perm[] {
  const maximum = allowedPermissions(role);
  if (role === 'admin' || stored == null) return [...maximum];
  if (!Array.isArray(stored)) return [];
  return maximum.filter(p => stored.includes(p));
}
