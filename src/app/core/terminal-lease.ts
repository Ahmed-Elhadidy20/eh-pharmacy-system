/**
 * Single selling device — pure rules only.
 *
 * The pharmacy may have one device selling or receiving at a time. A phone is a
 * selling device only while the manager is inside the pharmacy and the desktop is
 * not holding the lease; outside the pharmacy the phone is review-only (no sale,
 * no receiving). Changing the selling device is only allowed after the outgoing
 * device's queue is settled and matches the server, so nothing is sold twice or
 * lost in a handover.
 *
 * No caller yet: wiring this into the app, the queue and Firestore is a separate
 * approved step.
 */
export type TerminalMode = 'sell' | 'review';
export type TerminalSite = 'in_pharmacy' | 'outside';
export type TerminalOp = 'sale' | 'receive';

/** How long a holder's heartbeat stays valid before another device may take over. */
export const LEASE_STALE_MS = 120_000;

export interface TerminalState {
  deviceId: string;
  mode: TerminalMode;
  site: TerminalSite;
}

/** The server-side lease document. One row, one holder. */
export interface Lease {
  holder: string;
  heartbeatAt: number;
  /** Sequence of the last sale the server accepted from this holder. */
  lastSeq: number;
}

/** What a device knows about its own outbound queue. */
export interface QueueState {
  deviceId: string;
  pendingCount: number;
  lastLocalSeq: number;
  lastServerSeq: number;
}

function device(id: string): string {
  const value = String(id ?? '').trim();
  if (!value) throw new Error('الجهاز غير معروف.');
  return value;
}
function stamp(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('وقت غير صالح.');
  return value;
}

/** Review-only means review only: no sale and no receiving. */
export function mayOperate(state: TerminalState, op: TerminalOp): { allowed: boolean; reason?: string } {
  device(state.deviceId);
  if (state.mode !== 'sell') return { allowed: false, reason: 'الجهاز ده للمراجعة بس، مفيش بيع ولا استلام.' };
  if (state.site !== 'in_pharmacy') return { allowed: false, reason: 'بره الصيدلية التليفون للمراجعة بس.' };
  if (op !== 'sale' && op !== 'receive') return { allowed: false, reason: 'عملية غير معروفة.' };
  return { allowed: true };
}

export function isStale(lease: Lease, now: number): boolean {
  return stamp(now) - stamp(lease.heartbeatAt) >= LEASE_STALE_MS;
}

/** A queue is settled only when nothing is pending and local and server agree. */
export function isSettled(queue: QueueState): boolean {
  device(queue.deviceId);
  if (!Number.isSafeInteger(queue.pendingCount) || queue.pendingCount < 0) return false;
  if (!Number.isSafeInteger(queue.lastLocalSeq) || !Number.isSafeInteger(queue.lastServerSeq)) return false;
  return queue.pendingCount === 0 && queue.lastLocalSeq === queue.lastServerSeq;
}

/**
 * Taking the lease. A live lease on another device blocks everyone; a stale lease
 * may only be taken by a device whose own queue is settled and matches the server.
 */
export function canAcquire(
  lease: Lease | null,
  state: TerminalState,
  queue: QueueState,
  now: number,
): { allowed: boolean; reason?: string } {
  const me = device(state.deviceId);
  const operate = mayOperate(state, 'sale');
  if (!operate.allowed) return operate;
  if (!lease) return { allowed: true };
  if (device(lease.holder) === me) return { allowed: true };
  if (!isStale(lease, now)) return { allowed: false, reason: 'فيه جهاز تاني بيبيع دلوقتي. لازم يتقفل الأول.' };
  if (!isSettled(queue)) return { allowed: false, reason: 'طابور الجهاز اللي بياخد البيع لسه مش متساوي.' };
  if (queue.lastServerSeq !== lease.lastSeq) {
    return { allowed: false, reason: 'آخر عملية على السيرفر مش مطابقة لطابور الجهاز. محتاج مطابقة.' };
  }
  return { allowed: true };
}

/**
 * Handing the selling device over: the outgoing device must be settled and its last
 * accepted sale must be the one the server recorded, otherwise the handover stops.
 */
export function handoff(lease: Lease, outgoing: QueueState, target: TerminalState, now: number): Lease {
  const to = device(target.deviceId);
  if (device(lease.holder) !== device(outgoing.deviceId)) throw new Error('الجهاز اللي بيسلّم مش هو اللي ماسك البيع.');
  if (!isSettled(outgoing)) throw new Error('طابور الجهاز الحالي لسه فيه عمليات ما اتزامنتش. مفيش تسليم قبل المطابقة.');
  if (outgoing.lastLocalSeq !== lease.lastSeq) throw new Error('آخر عملية على السيرفر مش مطابقة. مفيش تسليم قبل المراجعة.');
  const operate = mayOperate(target, 'sale');
  if (!operate.allowed) throw new Error(operate.reason);
  return { holder: to, heartbeatAt: stamp(now), lastSeq: lease.lastSeq };
}

/** A sale or receipt may only be written by the current holder in sell mode on site. */
export function mayWrite(lease: Lease | null, state: TerminalState, op: TerminalOp): { allowed: boolean; reason?: string } {
  const operate = mayOperate(state, op);
  if (!operate.allowed) return operate;
  if (!lease) return { allowed: false, reason: 'مفيش جهاز ماسك البيع.' };
  if (device(lease.holder) !== device(state.deviceId)) return { allowed: false, reason: 'جهاز تاني هو اللي ماسك البيع.' };
  return { allowed: true };
}

/** Where a device may be used, from the manager's location, without granting selling off site. */
export function deviceStateFor(deviceId: string, managerInPharmacy: boolean, desktopHoldsLease: boolean): TerminalState {
  const id = device(deviceId);
  if (!managerInPharmacy) return { deviceId: id, mode: 'review', site: 'outside' };
  if (desktopHoldsLease) return { deviceId: id, mode: 'review', site: 'in_pharmacy' };
  return { deviceId: id, mode: 'sell', site: 'in_pharmacy' };
}
