import { describe, expect, it } from 'vitest';
import {
  canAcquire, deviceStateFor, handoff, isSettled, isStale, mayOperate, mayWrite, LEASE_STALE_MS,
  type Lease, type QueueState, type TerminalState,
} from './terminal-lease';

const now = 1_000_000;
const phone: TerminalState = { deviceId: 'phone', mode: 'sell', site: 'in_pharmacy' };
const desktop: TerminalState = { deviceId: 'desktop', mode: 'sell', site: 'in_pharmacy' };
const liveLease: Lease = { holder: 'desktop', heartbeatAt: now - 1000, lastSeq: 41 };
const staleLease: Lease = { holder: 'desktop', heartbeatAt: now - LEASE_STALE_MS - 1, lastSeq: 41 };
const settled: QueueState = { deviceId: 'phone', pendingCount: 0, lastLocalSeq: 41, lastServerSeq: 41 };

describe('one device sells or receives at a time', () => {
  it('refuses a second device while the first still holds a live lease', () => {
    expect(canAcquire(liveLease, phone, settled, now)).toEqual({
      allowed: false, reason: 'فيه جهاز تاني بيبيع دلوقتي. لازم يتقفل الأول.',
    });
  });

  it('lets the holder keep working without re-acquiring', () => {
    expect(canAcquire(liveLease, desktop, { ...settled, deviceId: 'desktop' }, now).allowed).toBe(true);
  });

  it('takes over a stale lease only when the taking device is settled and matches the server', () => {
    expect(isStale(staleLease, now)).toBe(true);
    expect(canAcquire(staleLease, phone, settled, now).allowed).toBe(true);
    expect(canAcquire(staleLease, phone, { ...settled, pendingCount: 2 }, now)).toEqual({
      allowed: false, reason: 'طابور الجهاز اللي بياخد البيع لسه مش متساوي.',
    });
    expect(canAcquire(staleLease, phone, { ...settled, lastLocalSeq: 40, lastServerSeq: 40 }, now)).toEqual({
      allowed: false, reason: 'آخر عملية على السيرفر مش مطابقة لطابور الجهاز. محتاج مطابقة.',
    });
  });

  it('treats an unsettled queue as not settled even with a zero count mismatch', () => {
    expect(isSettled({ deviceId: 'phone', pendingCount: 0, lastLocalSeq: 42, lastServerSeq: 41 })).toBe(false);
    expect(isSettled({ deviceId: 'phone', pendingCount: -1, lastLocalSeq: 41, lastServerSeq: 41 })).toBe(false);
    expect(isSettled(settled)).toBe(true);
  });

  it('blocks a sale or a receipt from a device that does not hold the lease', () => {
    expect(mayWrite(liveLease, phone, 'sale')).toEqual({
      allowed: false, reason: 'جهاز تاني هو اللي ماسك البيع.',
    });
    expect(mayWrite(liveLease, phone, 'receive').allowed).toBe(false);
    expect(mayWrite(liveLease, desktop, 'sale').allowed).toBe(true);
    expect(mayWrite(liveLease, desktop, 'receive').allowed).toBe(true);
    expect(mayWrite(null, desktop, 'sale')).toEqual({ allowed: false, reason: 'مفيش جهاز ماسك البيع.' });
  });

  it('hands the selling device over only after the outgoing queue is settled and matched', () => {
    const done: QueueState = { deviceId: 'desktop', pendingCount: 0, lastLocalSeq: 41, lastServerSeq: 41 };
    const next = handoff(liveLease, done, phone, now + 5);
    expect(next).toEqual({ holder: 'phone', heartbeatAt: now + 5, lastSeq: 41 });
    expect(() => handoff(liveLease, { ...done, pendingCount: 1 }, phone, now)).toThrow('ما اتزامنتش');
    expect(() => handoff(liveLease, { ...done, lastLocalSeq: 40, lastServerSeq: 40 }, phone, now)).toThrow('مش مطابقة');
    expect(() => handoff(liveLease, { ...done, deviceId: 'phone' }, phone, now)).toThrow('مش هو اللي ماسك البيع');
  });

  it('refuses a handover to a device that is not allowed to sell', () => {
    const done: QueueState = { deviceId: 'desktop', pendingCount: 0, lastLocalSeq: 41, lastServerSeq: 41 };
    const reviewPhone: TerminalState = { deviceId: 'phone', mode: 'review', site: 'in_pharmacy' };
    expect(() => handoff(liveLease, done, reviewPhone, now)).toThrow('للمراجعة بس');
    const outsidePhone: TerminalState = { deviceId: 'phone', mode: 'sell', site: 'outside' };
    expect(() => handoff(liveLease, done, outsidePhone, now)).toThrow('بره الصيدلية');
  });

  it('keeps the phone review-only outside the pharmacy and while the desktop is selling', () => {
    expect(deviceStateFor('phone', false, false)).toEqual({ deviceId: 'phone', mode: 'review', site: 'outside' });
    expect(mayOperate(deviceStateFor('phone', false, false), 'sale')).toEqual({
      allowed: false, reason: 'الجهاز ده للمراجعة بس، مفيش بيع ولا استلام.',
    });
    expect(deviceStateFor('phone', true, true)).toEqual({ deviceId: 'phone', mode: 'review', site: 'in_pharmacy' });
    expect(mayOperate(deviceStateFor('phone', true, true), 'sale')).toEqual({
      allowed: false, reason: 'الجهاز ده للمراجعة بس، مفيش بيع ولا استلام.',
    });
    expect(deviceStateFor('phone', true, false)).toEqual({ deviceId: 'phone', mode: 'sell', site: 'in_pharmacy' });
    expect(mayOperate(deviceStateFor('phone', true, false), 'sale').allowed).toBe(true);
  });

  it('refuses review mode for receiving too, and refuses an unknown device', () => {
    const review: TerminalState = { deviceId: 'phone', mode: 'review', site: 'in_pharmacy' };
    expect(mayOperate(review, 'receive')).toEqual({
      allowed: false, reason: 'الجهاز ده للمراجعة بس، مفيش بيع ولا استلام.',
    });
    expect(() => mayOperate({ deviceId: '  ', mode: 'sell', site: 'in_pharmacy' }, 'sale')).toThrow('الجهاز غير معروف');
  });
});
