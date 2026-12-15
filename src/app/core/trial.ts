import { computed, inject, Injectable } from '@angular/core';
import { Auth } from './auth';
import { FLAGS, TRIAL_DAYS, waLink } from './flags';

/**
 * حساب التجربة: 14 يوم بتتطلب على واتساب، وبيتفتح للعميل حساب حقيقي على النسخة اللايف.
 * - `trialEndsAt` في مستند المستخدم هو آخر يوم.
 * - أول ما يسجل، لازم يربط جوجل درايف بتاعه عشان بياناته تتحفظ على مساحته (ورا فلاج).
 * - بعد آخر يوم، النظام بيقفل الشاشات ويطلب منه يكمّل أو ياخد بياناته.
 */
@Injectable({ providedIn: 'root' })
export class Trial {
  private auth = inject(Auth);

  /** الحساب حساب تجربة؟ */
  readonly isTrial = computed(() => !!this.auth.user()?.trialEndsAt);

  /** فاضل كام يوم (بيتقصّ لصفر) */
  readonly daysLeft = computed(() => {
    const end = this.auth.user()?.trialEndsAt;
    if (!end) return null;
    const ms = Date.parse(end) - Date.now();
    return Math.max(0, Math.ceil(ms / 86400000));
  });

  readonly expired = computed(() => {
    if (!this.isTrial()) return false;
    return this.daysLeft() === 0;
  });

  /** ربط الدرايف مطلوب قبل أي شغل — بيتفعّل بس لما الفلاج يتفتح */
  readonly needsDrive = computed(() => {
    if (!FLAGS.driveLink) return false;
    if (!this.isTrial()) return false;
    return this.auth.user()?.driveLinked !== true;
  });

  /** الشاشات مقفولة؟ */
  readonly blocked = computed(() => this.expired() || this.needsDrive());

  readonly waContinue = waLink(`مرحبًا أحمد، عايز أكمّل نظام إدارة الصيدلية بعد التجربة.`);
  readonly waExtend = waLink(`مرحبًا أحمد، التجربة خلصت وعايز أعرف خطوات التكميل.`);
  readonly days = TRIAL_DAYS;
}
