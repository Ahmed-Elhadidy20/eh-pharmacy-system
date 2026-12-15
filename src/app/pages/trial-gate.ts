import { Component, inject } from '@angular/core';
import { Auth } from '../core/auth';
import { Db } from '../core/store';
import { Trial } from '../core/trial';
import { TRIAL_DAYS, WHATSAPP_DISPLAY, waLink } from '../core/flags';
import { Icon } from '../shared/icon';

/**
 * شاشة بتقفل النظام في حالتين:
 * 1. التجربة خلصت → يكمّل على واتساب أو ياخد بياناته.
 * 2. أول دخول في حساب تجربة ومحتاج يربط جوجل درايف (ورا فلاج `FLAGS.driveLink`).
 */
@Component({
  selector: 'app-trial-gate',
  imports: [Icon],
  template: `
    <div class="gate">
      <div class="card gate-card">
        <div class="card-body stack">
          <div class="ico"><app-icon [name]="trial.needsDrive() ? 'upload' : 'clock'" [size]="22" /></div>
          @if (trial.needsDrive()) {
            <h2>اربط جوجل درايف بتاعك</h2>
            <p class="muted small">
              عشان بيانات نشاطك تتحفظ على مساحتك إنت، مش عندنا. أول ما تربط، النظام بيبدأ يشتغل عادي،
              ولو كمّلت بعد التجربة بتكمل على نفس البيانات.
            </p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn" disabled><app-icon name="upload" [size]="16" /> ربط جوجل درايف (قريب)</button>
              <a class="btn ghost" [href]="waHelp" target="_blank" rel="noopener">محتاج مساعدة على واتساب</a>
            </div>
          } @else {
            <h2>التجربة خلصت</h2>
            <p class="muted small">
              حسابك كان في تجربة {{ trial.days }} يوم. شغلك كله محفوظ زي ما هو — لو عايز تكمّل، كلّمنا على واتساب
              وبنسلّمك نفس الحساب ونفس البيانات من غير أي إعادة إدخال.
            </p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <a class="btn" [href]="trial.waContinue" target="_blank" rel="noopener">كمّل الاشتراك على واتساب</a>
              <a class="btn ghost" [href]="trial.waExtend" target="_blank" rel="noopener">اطلب نسخة من بياناتي</a>
            </div>
          }
          <div class="tiny muted" style="margin-top:10px">
            التواصل المباشر: واتساب {{ phone }} — {{ storeName() }}
          </div>
          <button class="btn ghost sm" style="align-self:flex-start" (click)="logout()">خروج</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .gate{min-height:70vh;display:grid;place-items:center;padding:18px}
    .gate-card{max-width:520px;width:100%}
    .ico{width:44px;height:44px;border-radius:13px;background:var(--brand-soft);color:var(--brand-3);display:grid;place-items:center}
    h2{font-size:20px}
  `],
})
export class TrialGate {
  trial = inject(Trial);
  private auth = inject(Auth);
  private db = inject(Db);
  phone = WHATSAPP_DISPLAY;
  waHelp = waLink(`مرحبًا أحمد، محتاج مساعدة في حساب التجربة (${TRIAL_DAYS} يوم) لنظام إدارة الصيدلية.`);

  storeName(): string { return this.db.settings().storeName; }

  async logout() {
    await this.auth.logout();
    window.location.replace('/login');
  }
}
