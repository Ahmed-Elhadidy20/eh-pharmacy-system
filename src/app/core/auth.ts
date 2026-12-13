import { computed, inject, Injectable, signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, getAuth,
  onAuthStateChanged, reauthenticateWithCredential, signInWithEmailAndPassword, signOut,
  updatePassword, User as FbUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { emailFor, fbAuth, fbDb, firebaseConfig } from './firebase';
import { Db } from './store';
import { Role } from './models';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
}

export type Perm =
  | 'sell' | 'returns' | 'items.edit' | 'items.delete' | 'purchases' | 'suppliers.edit'
  | 'reports' | 'profit' | 'alerts' | 'settings' | 'users' | 'shifts' | 'audit' | 'void';

const MATRIX: Record<Role, Perm[]> = {
  admin: ['sell', 'returns', 'items.edit', 'items.delete', 'purchases', 'suppliers.edit', 'reports', 'profit', 'alerts', 'settings', 'users', 'shifts', 'audit', 'void'],
  pharmacist: ['sell', 'returns', 'items.edit', 'purchases', 'suppliers.edit', 'reports', 'profit', 'alerts', 'shifts', 'audit', 'void'],
  cashier: ['sell', 'returns', 'alerts', 'shifts'],
  viewer: [],
};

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
    const d = snap.data() as { username?: string; name?: string; role?: Role; active?: boolean; storeId?: string };
    if (d.active === false) {
      await signOut(fbAuth);
      this.session.set(null);
      this.db.writable = false;
      throw new Error('الحساب موقوف، كلم المدير');
    }
    const storeId = (d.storeId ?? '').trim();
    if (!storeId) {
      await signOut(fbAuth);
      this.session.set(null);
      this.db.writable = false;
      throw new Error('حسابك مش مربوط بصيدلية — كلم مدير النظام');
    }
    this.db.storeId = storeId;
    const role: Role = d.role ?? 'viewer';
    this.session.set({
      id: u.uid,
      username: d.username || (u.email ?? '').split('@')[0],
      name: d.name || d.username || u.email || '',
      role,
    });
    this.db.writable = role !== 'viewer';
    this.db.canReadPurchases = role === 'admin' || role === 'pharmacist';
    this.db.canReadUsers = role === 'admin';
    this.db.canReadAudit = role === 'admin' || role === 'pharmacist';
    await this.db.loadAll();
  }

  async login(username: string, password: string): Promise<string | null> {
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
    try { await signOut(fbAuth); } catch { /* ignore */ }
    this.db.unlisten();
    this.session.set(null);
    this.db.writable = false;
  }

  /** الأدمن ينشئ حساب جديد: مستخدم في Firebase Auth (تطبيق ثانوي) + مستند users/{uid} */
  async createUser(input: { username: string; name: string; role: Role; password: string }): Promise<string | null> {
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

  /** تحديث بيانات مستخدم (الاسم/الدور/التفعيل) — قواعد Firestore بتسمح للأدمن بس */
  async updateUserDoc(uid: string, patch: { name?: string; role?: Role; active?: boolean }): Promise<string | null> {
    try {
      await setDoc(doc(fbDb, 'users', uid), patch, { merge: true });
      return null;
    } catch (e) {
      return (e as { message?: string })?.message || 'تعذر تحديث المستخدم';
    }
  }

  /** تغيير كلمة مرور الحساب الحالي (Firebase Auth) */
  async changeOwnPassword(current: string, next: string): Promise<string | null> {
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
    const r = this.session()?.role;
    if (!r) return false;
    return MATRIX[r].includes(p);
  }

  isReadOnly(): boolean {
    return this.session()?.role === 'viewer';
  }
}
