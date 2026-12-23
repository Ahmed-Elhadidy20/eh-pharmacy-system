import { computed, inject, Injectable, signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, getAuth, initializeAuth, inMemoryPersistence,
  onAuthStateChanged, reauthenticateWithCredential, signInWithEmailAndPassword, signOut,
  updatePassword, User as FbUser,
} from 'firebase/auth';
import { doc, Firestore, getDoc, getDocFromServer, getFirestore, setDoc } from 'firebase/firestore';
import { emailFor, fbAuth, fbDb, firebaseConfig } from './firebase';
import { DEMO_STORE_ID, clearDemoSession, isDemoSession } from './demo';
import { Db } from './store';
import { localFirstEnabled } from './local-flag';
import { Role } from './models';
import { effectivePermissions, type Perm } from './permissions';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  perms?: Perm[];
  /** آخر يوم في التجربة المجانية (لو الحساب حساب تجربة) */
  trialEndsAt?: string;
  /** اتريط بجوجل درايف بتاع العميل ولا لسه */
  driveLinked?: boolean;
}

export type { Perm } from './permissions';

@Injectable({ providedIn: 'root' })
export class Auth {
  private db = inject(Db);
  private session = signal<SessionUser | null>(null);
  private started = false;

  readonly user = this.session.asReadonly();
  readonly isLoggedIn = computed(() => !!this.session());
  readonly role = computed<Role | null>(() => this.session()?.role ?? null);

  /** بتتنفذ قبل أول شاشة: لو فيه جلسة Firebase قديمة نرجّعها ونحمّل البيانات */
  async init(): Promise<void> {
    if (this.started) return;
    this.started = true;
    // وضع المعاينة/المحلي: البيانات على الجهاز، والجلسة محلية (مفيش سيرفر مصادقة)
    if (localFirstEnabled()) {
      const deviceId = this.db.ensureDeviceId();
      await this.db.enableLocal(deviceId);
      this.session.set({ id: 'local-admin', username: 'admin', name: 'مدير النظام (محلي)', role: 'admin' });
      this.db.writable = true;
      this.db.canReadPurchases = true;
      this.db.canReadUsers = true;
      this.db.canReadAudit = true;
      await this.db.loadAll();
      return;
    }
    // وضع الديمو: مفيش Firebase خالص — جلسة محلية باسم مدير الديمو
    if (isDemoSession()) {
      this.db.storeId = DEMO_STORE_ID;
      this.db.writable = true;
      this.db.canReadPurchases = true;
      this.db.canReadUsers = true;
      this.db.canReadAudit = true;
      this.session.set({ id: 'u-demo', username: 'admin', name: 'مدير الصيدلية (ديمو)', role: 'admin' });
      await this.db.loadAll();
      return;
    }
    const fbUser = await new Promise<FbUser | null>(resolve => {
      const stop = onAuthStateChanged(
        fbAuth,
        u => { stop(); resolve(u); },
        () => { stop(); resolve(null); },
      );
    });
    if (!fbUser) return;
    try {
      await this.attach(fbUser);
    } catch {
      /* جلسة قديمة من غير مستند صلاحيات → نرجّع المستخدم لشاشة الدخول */
      this.session.set(null);
      this.db.writable = false;
    }
  }

  private async attach(u: FbUser): Promise<void> {
    const snap = await getDoc(doc(fbDb, 'users', u.uid));
    if (!snap.exists()) {
      await signOut(fbAuth);
      this.session.set(null);
      this.db.writable = false;
      throw new Error('حسابك مش متسجل في قائمة المستخدمين — كلم المدير');
    }
    const d = snap.data() as { username?: string; name?: string; role?: Role; active?: boolean; storeId?: string; trialEndsAt?: string; driveLinked?: boolean; perms?: unknown; deleted?: boolean };
    if (d.active !== true || d.deleted === true) {
      await signOut(fbAuth);
      this.session.set(null);
      this.db.writable = false;
      throw new Error(d.deleted ? 'الحساب ده اتحذف، كلم المدير' : 'الحساب موقوف، كلم المدير');
    }
    const storeId = (d.storeId ?? '').trim();
    if (!storeId) {
      await signOut(fbAuth);
      this.session.set(null);
      this.db.writable = false;
      throw new Error('حسابك مش مربوط بصيدلية — كلم مدير النظام');
    }
    this.db.sessionReceipts.set([]);
    this.db.storeId = storeId;
    const role: Role = d.role ?? 'viewer';
    // التجربة بتبدأ من أول دخول للمدير: أول مرة بس بتتكتب trialStartedAt + trialUntil
    if (role === 'admin') void this.startTrialOnFirstLogin(storeId);
    this.session.set({
      id: u.uid,
      username: d.username || (u.email ?? '').split('@')[0],
      name: d.name || d.username || u.email || '',
      role,
      perms: effectivePermissions(role, d.perms),
      ...(d.trialEndsAt ? { trialEndsAt: d.trialEndsAt } : {}),
      ...(d.driveLinked !== undefined ? { driveLinked: d.driveLinked } : {}),
    });
    this.db.writable = this.session()?.perms?.length !== 0;
    this.db.canReadPurchases = this.can('purchases');
    this.db.canReadCost = this.can('profit');
    this.db.canManageTestEffect = role === 'admin';
    this.db.canReadUsers = role === 'admin';
    this.db.canReadAudit = this.can('audit') && this.can('profit');
    this.db.canReadInvoices = this.can('reports') || this.can('returns');
    this.db.canReadShifts = this.can('shifts');
    this.db.canDispense = this.can('dispensing');
    await this.db.loadAll();
  }

  async login(username: string, password: string): Promise<string | null> {
    if (isDemoSession()) {
      this.session.set({ id: 'u-demo', username: username || 'admin', name: 'مدير الصيدلية (ديمو)', role: 'admin' });
      await this.db.loadAll();
      return null;
    }
    try {
      const cred = await signInWithEmailAndPassword(fbAuth, emailFor(username), password);
      await this.attach(cred.user);
      return null;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const code = err?.code ?? '';
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found') || code.includes('invalid-email')) {
        return 'اسم المستخدم أو كلمة المرور غلط';
      }
      if (code.includes('too-many-requests')) return 'محاولات كثيرة — استنى شوية وجرب تاني';
      if (code.includes('network')) return 'مفيش اتصال بالسيرفر — اتأكد من الإنترنت';
      return err?.message || 'تعذر تسجيل الدخول';
    }
  }

  async logout(): Promise<void> {
    if (isDemoSession()) {
      // خروج من الديمو = مسح كل حاجة الزائر عملها والرجوع لصفحة البيع
      clearDemoSession();
      window.location.replace('/welcome');
      return;
    }
    try { await signOut(fbAuth); } catch { /* ignore */ }
    this.db.unlisten();
    this.db.sessionReceipts.set([]);
    this.db.clearPrivateCosts();
    this.db.canReadCost = false;
    this.session.set(null);
    this.db.writable = false;
  }

  /** الأدمن ينشئ حساب جديد: مستخدم في Firebase Auth (تطبيق ثانوي) + مستند users/{uid} */
  /**
   * أول دخول للمدير بيدشّن التجربة: trialStartedAt + trialUntil = +trialDays.
   * لو trialStartedAt موجود، أو المتجر مش متجرب (مفيش trialDays)، مفيش أي كتابة.
   * لو العميل ما دخلش خالص، المتجر بيفضل مفتوح بلا حد زمني.
   */
  private async startTrialOnFirstLogin(storeId: string): Promise<void> {
    try {
      const ref = doc(fbDb, `stores/${storeId}/settings/main`);
      const snap = await getDoc(ref);
      if (!snap.exists()) return;
      const d = snap.data() as { trialDays?: number; trialStartedAt?: unknown; trialUntil?: unknown; trialStartsOn?: string };
      if (d.trialStartedAt || d.trialUntil) return;
      if (typeof d.trialDays !== 'number' || d.trialDays <= 0) return;
      if (d.trialStartsOn && d.trialStartsOn !== 'first-login') return;
      const start = new Date();
      const until = new Date(start.getTime() + d.trialDays * 86400000);
      await setDoc(ref, { trialStartedAt: start.toISOString(), trialUntil: until.toISOString() }, { merge: true });
      this.db.trialUntil.set(until.toISOString());
      this.db.trialDays.set(d.trialDays);
    } catch {
      // مشكلة شبكة أو صلاحية: مش بنمنع الدخول — البانر هيظهر من القراءة العادية بعد كده
    }
  }

  async createUser(input: { username: string; name: string; role: Role; password: string; perms?: Perm[] }): Promise<string | null> {
    if (!this.can('users')) return 'مفيش صلاحية لإضافة المستخدمين';
    const perms = effectivePermissions(input.role, input.perms);
    if (isDemoSession()) {
      // في الديمو المستخدم بيتضاف في قائمة المستخدمين المحلية بس
      const uname = input.username.trim().toLowerCase();
      if (!uname) return 'اكتب اسم المستخدم';
      if (this.db.users().some(u => (u.username || '').toLowerCase() === uname)) return 'اسم المستخدم ده محجوز، جرّب غيره';
      this.db.saveUser({ id: 'u-demo-' + Date.now().toString(36), username: uname, name: input.name.trim() || uname, role: input.role, perms, password: '', active: true });
      return null;
    }
    const email = emailFor(input.username);
    const secondary = initializeApp(firebaseConfig, 'create-' + Date.now());
    try {
      const sAuth = getAuth(secondary);
      const cred = await createUserWithEmailAndPassword(sAuth, email, input.password);
      const uid = cred.user.uid;
      await signOut(sAuth);
      await setDoc(doc(fbDb, 'users', uid), {
        id: uid,
        username: input.username.trim().toLowerCase(),
        name: input.name.trim(),
        role: input.role,
        perms,
        active: true,
        // العزل: كل مستخدم لازم يكون مربوط بصيدلية، والقواعد بترفض أي مستخدم من غير storeId
        storeId: this.db.storeId,
      });
      return null;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const code = err?.code ?? '';
      if (code.includes('email-already-in-use')) return 'اسم المستخدم ده محجوز، جرّب غيره';
      if (code.includes('weak-password')) return 'كلمة المرور لازم 6 حروف على الأقل';
      if (code.includes('invalid-email')) return 'اسم المستخدم مش صالح';
      return err?.message || 'تعذر إنشاء المستخدم';
    } finally {
      try { await deleteApp(secondary); } catch { /* ignore */ }
    }
  }

  /** تحقق حساب المدير في جلسة مؤقتة لا تغيّر جلسة الكاشير. */
  async withDiscountManager<T>(username: string, password: string, write: (db: Firestore, manager: { userId: string; userName: string }) => Promise<T>): Promise<T> {
    if (isDemoSession()) {
      // مفيش تحقق حقيقي في الديمو — بنمرر اعتماد باسم مدير الديمو
      return write(null as unknown as Firestore, { userId: 'u-demo', userName: 'مدير الصيدلية (ديمو)' });
    }
    const storeId = this.db.storeId;
    if (!storeId || !this.user() || !username.trim() || !password) throw new Error('اكتب اسم المستخدم وكلمة مرور المدير');
    const app = initializeApp(firebaseConfig, 'discount-' + crypto.randomUUID());
    try {
      const secondary = initializeAuth(app, { persistence: inMemoryPersistence });
      const db = getFirestore(app);
      const manager = await (async () => {
        try {
          const { user } = await signInWithEmailAndPassword(secondary, emailFor(username), password);
          const profile = (await getDocFromServer(doc(db, 'users', user.uid))).data();
          if (profile?.['role'] !== 'admin' || profile['active'] === false || profile['storeId'] !== storeId) throw new Error();
          return { userId: user.uid, userName: String(profile['name'] || profile['username'] || user.uid) };
        } catch {
          throw new Error('الاعتماد مرفوض. اتأكد من بيانات دخول مدير نشط في نفس الصيدلية ومن الاتصال.');
        }
      })();
      return await write(db, manager);
    } finally {
      await deleteApp(app).catch(() => undefined);
    }
  }

  /** تحديث بيانات مستخدم (الاسم/الدور/التفعيل) — قواعد Firestore بتسمح للأدمن بس */
  async updateUserDoc(uid: string, patch: { name?: string; role?: Role; active?: boolean; perms?: Perm[] }): Promise<string | null> {
    if (!this.can('users')) return 'مفيش صلاحية لتعديل المستخدمين';
    const target = this.db.users().find(u => u.id === uid);
    if (!target || target.deleted) return 'المستخدم غير موجود';
    if (patch.perms !== undefined) patch = { ...patch, perms:effectivePermissions(patch.role ?? target.role, patch.perms) };
    if (target.role === 'admin' && (patch.active === false || (patch.role !== undefined && patch.role !== 'admin')) &&
        !this.db.users().some(u => u.id !== uid && u.role === 'admin' && u.active && !u.deleted)) return 'لازم يفضل مدير نشط واحد على الأقل';
    // حماية: محدش يقدر يغيّر حالة التفعيل بتاعت نفسه (وإلا يقفل حسابه ومش يقدر يرجع)
    if (uid === this.session()?.id && (patch.active !== undefined || patch.role !== undefined || patch.perms !== undefined)) return 'مينفعش تغيّر حالة حسابك أو صلاحياته بنفسك';
    if (isDemoSession()) {
      const u = this.db.users().find(x => x.id === uid);
      if (!u) return 'المستخدم غير موجود';
      this.db.saveUser({ ...u, ...patch });
      return null;
    }
    try {
      await setDoc(doc(fbDb, 'users', uid), patch, { merge: true });
      return null;
    } catch (e) {
      return (e as { message?: string })?.message || 'تعذر تحديث المستخدم';
    }
  }

  /** تغيير كلمة مرور الحساب الحالي (Firebase Auth) */
  async changeOwnPassword(current: string, next: string): Promise<string | null> {
    if (isDemoSession()) return null;
    const u = fbAuth.currentUser;
    if (!u || !u.email) return 'مفيش جلسة مسجلة';
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current));
      await updatePassword(u, next);
      return null;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const code = err?.code ?? '';
      if (code.includes('wrong-password') || code.includes('invalid-credential')) return 'كلمة المرور الحالية غلط';
      if (code.includes('weak-password')) return 'كلمة المرور الجديدة قصيرة (6 حروف على الأقل)';
      if (code.includes('requires-recent-login')) return 'سجّل خروج ودخول تاني وجرب';
      return err?.message || 'تعذر تغيير كلمة المرور';
    }
  }

  can(p: Perm): boolean {
    const user = this.session();
    return !!user && (user.perms ?? effectivePermissions(user.role, undefined)).includes(p);
  }

  homePath(): string {
    if (this.can('reports')) return '/dashboard';
    if (this.can('sell')) return '/pos';
    if (this.can('receive')) return '/receive';
    return '/help';
  }

  isReadOnly(): boolean {
    return this.session()?.role === 'viewer';
  }
}
