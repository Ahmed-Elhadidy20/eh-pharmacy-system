import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../core/auth';
import { allowedPermissions, effectivePermissions, type Perm } from '../core/permissions';
import { Db } from '../core/store';
import { DeviceBackup } from '../core/device-backup';
import { BackupMeta, Role, Settings, User } from '../core/models';
import { discountLimit } from '../core/discounts';
import { fmtDateTime, roleLabel, uid } from '../core/util';
import { Icon } from '../shared/icon';
import { Picker } from '../shared/picker';
import { Toast } from '../core/toast';
import { FLAGS } from '../core/flags';

@Component({
  selector: 'app-settings',
  imports: [FormsModule, Icon, Picker],
  template: `
    <div class="stack">
      <div>
        <h1>الإعدادات والمستخدمين</h1>
        <p class="muted small">بيانات الصيدلية، حسابات الفريق، وبيانات العرض التجريبي</p>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>بيانات الصيدلية</h3>
          @if (!editingStore()) {
            <button class="btn ghost sm" (click)="startEditStore()"><app-icon name="edit" [size]="15" /> تعديل</button>
          }
        </div>
        <div class="card-body">
          @if (!editingStore()) {
            <div class="info-grid">
              <div><div class="tiny muted">اسم الصيدلية</div><b>{{ settings().storeName }}</b></div>
              <div><div class="tiny muted">التليفون</div><b class="num">{{ settings().phone || '—' }}</b></div>
              <div><div class="tiny muted">العنوان</div><b>{{ settings().address || '—' }}</b></div>
              <div><div class="tiny muted">تنبيه الصلاحية قبل</div><b>{{ settings().expiryAlertDays }} يوم</b></div>
              <div><div class="tiny muted">حد الخصم قبل موافقة المدير</div><b>{{ effectiveDiscountLimit(settings().discountLimitPercent) }}٪</b>
                <p class="tiny muted">فوق الحد، شاشة البيع بتطلب بيانات دخول المدير وبتسجل اعتماده. ده ضابط داخل التطبيق، مش منع من السيرفر. التحقق الإلزامي محتاج خلفية موثوقة، زي Firebase Functions على خطة Blaze.</p>
              </div>
              <div class="full"><div class="tiny muted">تذييل الإيصال</div><b>{{ settings().receiptFooter || '—' }}</b></div>
            </div>
          } @else {
            <div class="form-grid">
              <div class="field"><label>اسم الصيدلية</label><input [(ngModel)]="storeForm.storeName"></div>
              <div class="field"><label>التليفون</label><input [(ngModel)]="storeForm.phone" inputmode="tel"></div>
              <div class="field full"><label>العنوان</label><input [(ngModel)]="storeForm.address"></div>
              <div class="field full"><label>تذييل الإيصال</label><input [(ngModel)]="storeForm.receiptFooter"></div>
              <div class="field"><label>تنبيه الصلاحية قبل (أيام)</label><input type="number" min="7" [(ngModel)]="storeForm.expiryAlertDays"></div>
              <div class="field"><label for="discount-limit">حد الخصم قبل موافقة المدير (%)</label><input id="discount-limit" type="number" min="0" max="100" step="0.01" [(ngModel)]="storeForm.discountLimitPercent" placeholder="10"></div>
            </div>
            <div class="row" style="margin-top:14px">
              <button class="btn" (click)="saveStore()">حفظ</button>
              <button class="btn ghost" (click)="editingStore.set(false)">إلغاء</button>
            </div>
          }
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>المستخدمين والصلاحيات</h3>
          <button class="btn sm" (click)="openNewUser()"><app-icon name="plus" [size]="15" /> مستخدم جديد</button>
        </div>
        <div class="table-wrap">
          <table class="users-table">
            <thead><tr><th>الاسم</th><th class="u-user">اسم المستخدم</th><th>الدور</th><th>الحالة</th><th class="u-note">ملاحظة</th><th></th></tr></thead>
            <tbody>
              @for (u of users(); track u.id) {
                <tr>
                  <td style="font-weight:600">{{ u.name }}</td>
                  <td class="num tiny u-user">{{ u.username }}</td>
                  <td><span class="badge brand">{{ role(u.role) }}</span></td>
                  <td>@if (u.active) { <span class="badge ok">نشط</span> } @else { <span class="badge">موقوف</span> }</td>
                  <td class="tiny muted u-note">{{ u.id === auth.user()?.id ? 'الحساب الحالي' : '—' }}</td>
                  <td class="nowrap">
                    <button class="icon-btn" (click)="openEditUser(u)" title="تعديل"><app-icon name="edit" [size]="15" /></button>
                    @if (u.id === auth.user()?.id) {
                      <button class="icon-btn" (click)="openPassword()" title="تغيير كلمة المرور"><app-icon name="shield" [size]="15" /></button>
                    } @else {
                      <button class="icon-btn" [style.color]="u.active ? '#b45309' : '#0f766e'" (click)="toggleActive(u)" [title]="u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'">
                        <app-icon [name]="u.active ? 'alert' : 'check'" [size]="15" />
                      </button>
                      <button class="icon-btn" style="color:#b91c1c" (click)="askDeleteUser(u)" title="حذف المستخدم"><app-icon name="trash" [size]="15" /></button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="card-body" style="border-top:1px solid #e2e8f0">
          <div class="perms small">
            <div><b>مدير:</b> كل حاجة (إعدادات، مستخدمين، حذف أصناف، أرباح)</div>
            <div><b>صيدلي:</b> بيع، مرتجعات، أصناف، موردين وتقارير حسب الصلاحيات المحددة، من غير إعدادات</div>
            <div><b>كاشير:</b> بيع واستلام حسب صلاحيات الحساب، من غير تكلفة أو تقارير أو إعدادات</div>
            <div><b>عرض فقط:</b> حساب من غير صلاحيات تشغيل</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>النسخ الاحتياطي والاستعادة</h3>
          <span class="tiny muted">{{ backups().length }} نسخة محفوظة</span>
        </div>
        <div class="card-body stack">
          <div class="row wrap" style="gap:10px;align-items:center">
            <div class="grow small">
              آخر نسخة ناجحة:
              @if (lastBackup(); as lb) {
                <b>{{ when(lb.at) }}</b> — {{ lb.by }} ({{ lb.reason }})
                @if (backupStale()) { <span class="badge warn">أقدم من 24 ساعة</span> }
              } @else {
                <b>مفيش نسخة لسه</b>
              }
            </div>
            <button class="btn sm" [disabled]="busy()" (click)="makeBackup()">
              @if (busy()) { <span class="spin"></span> } @else { <app-icon name="download" [size]="15" /> }
              نسخة احتياطية الآن
            </button>
            <button class="btn ghost sm" [disabled]="busy()" (click)="downloadBackup()">تنزيل نسخة على الجهاز (JSON)</button>
          </div>


          @if (backups().length) {
            <div class="table-wrap">
              <table>
                <thead><tr><th>التاريخ</th><th>بواسطة</th><th>السبب</th><th>الحجم</th><th>فواتير</th><th>أصناف</th><th></th></tr></thead>
                <tbody>
                  @for (b of backups(); track b.id) {
                    <tr>
                      <td class="tiny">{{ when(b.at) }}</td>
                      <td class="tiny">{{ b.by }}</td>
                      <td class="tiny">{{ b.reason }}</td>
                      <td class="tiny num">{{ (b.sizeBytes / 1024).toFixed(0) }} ك.ب</td>
                      <td class="tiny num">{{ b.counts['sales'] ?? '—' }}</td>
                      <td class="tiny num">{{ b.counts['items'] ?? '—' }}</td>
                      <td><button class="btn ghost xs" [disabled]="busy()" (click)="restore(b)">استعادة</button></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <div class="note small">
            النسخة بتتحفظ على السيرفر تلقائيًا مرة كل 24 ساعة أول ما المدير يفتح النظام، وبتحتوي الأصناف والتشغيلات والفواتير
            والمرتجعات والمشتريات والعملاء والورديات والإعدادات. الاستعادة بتسأل تأكيد وبتتسجل في سجل الحركات.
          </div>
        </div>
      </div>

      @if (auth.role() === 'admin') {
        <!-- مؤقت: زرار مسح/استرجاع البيانات التجريبية — لازم يتشال قبل أول عميل حقيقي (شوف README) -->
        <div class="card" style="border:2px dashed #f59e0b">
          <div class="card-head">
            <h3>البيانات التجريبية — مسح واسترجاع (مؤقت)</h3>
            <span class="badge warn">{{ wipeTotal() }} سجل</span>
          </div>
          <div class="card-body stack" style="gap:12px">
            <div class="small">
              الزرار ده بيمسح كل بيانات المتجر (أصناف، تشغيلات، فواتير، مرتجعات، مشتريات، موردين، عملاء، ورديات، تسويات).
              <b>سجل الحركات بيفضل</b>، وبتتاخد نسخة كاملة الأول في مكان منفصل، والاسترجاع بيرجع من النسخة دي بالظبط.
            </div>
            <div class="row wrap" style="gap:10px">
              @for (c of wipeCounts(); track c.key) {
                <span class="badge">{{ c.label }}: {{ c.count }}</span>
              }
            </div>
            <div class="row wrap" style="gap:10px;align-items:end">
              <div class="field" style="min-width:220px">
                <label class="tiny">اكتب كلمة «امسح» للتأكيد</label>
                <input [(ngModel)]="wipeWord" placeholder="امسح">
              </div>
              <button class="btn danger" [disabled]="wipeWord.trim() !== 'امسح' || busy() || !wipeTotal()" (click)="wipeData()">
                مسح البيانات ({{ wipeTotal() }} سجل)
              </button>
            </div>
            @if (wipeSnapshots().length) {
              <div class="table-wrap">
                <table>
                  <thead><tr><th>النسخة</th><th>التاريخ</th><th>بواسطة</th><th>السبب</th><th></th></tr></thead>
                  <tbody>
                    @for (b of wipeSnapshots(); track b.id) {
                      <tr>
                        <td class="tiny num">{{ b.id }}</td>
                        <td class="tiny">{{ when(b.at) }}</td>
                        <td class="tiny">{{ b.by }}</td>
                        <td class="tiny">{{ b.reason }}</td>
                        <td><button class="btn ghost xs" [disabled]="busy()" (click)="restoreSnapshot(b.id)">استرجاع</button></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
        </div>
      }

      <div class="card">
        <div class="card-head">
          <h3>نسخة احتياطية على جهازك</h3>
          <span class="badge" [class.ok]="device.settings().enabled" [class.warn]="!device.settings().enabled">
            {{ device.settings().enabled ? 'شغالة' : 'متوقفة' }}
          </span>
        </div>
        <div class="card-body stack">
          <label class="row small" style="gap:8px">
            <input type="checkbox" style="width:auto" [checked]="device.settings().enabled" (change)="toggleDevice($event)">
            نسخة تلقائية على الجهاز (غير النسخ اللي على السيرفر)
          </label>

          <div class="row wrap" style="gap:12px;align-items:flex-end">
            <div class="field" style="min-width:190px">
              <label>مكان الحفظ</label>
              <app-picker [options]="modeOptions" [value]="device.settings().mode" (valueChange)="setDeviceMode($event)" placeholder="مكان الحفظ…" />
            </div>
            <div class="field" style="min-width:150px">
              <label>كل</label>
              <app-picker [options]="intervalOptions" [value]="device.settings().intervalHours.toString()" (valueChange)="setDeviceInterval(+$event)" placeholder="كل قد إيه…" />
            </div>
            <div class="field" style="min-width:150px">
              <label>عدد النسخ المحفوظة</label>
              <app-picker [options]="keepOptions" [value]="device.settings().keep.toString()" (valueChange)="setDeviceKeep(+$event)" placeholder="عدد النسخ…" />
            </div>
            <button class="btn ghost sm" (click)="pickFolder()">اختار فولدر / هارد خارجي</button>
            <button class="btn sm" [disabled]="device.state() === 'running'" (click)="deviceNow()">
              @if (device.state() === 'running') { <span class="spin"></span> } @else { نسخة على الجهاز الآن }
            </button>
          </div>

          <div class="tiny">
            آخر نسخة على الجهاز:
            <b>{{ device.lastAt() ? when(device.lastAt()) : 'لسه مفيش' }}</b>
            @if (device.lastWhere()) { <span class="muted">— {{ device.lastWhere() }}</span> }
            @if (device.stale()) { <span class="badge warn">عدّى 7 أيام — نزّل نسخة على جهازك</span> }
          </div>
          <div class="live-box" style="border-top:1px dashed #e2e8f0;padding-top:10px;display:flex;flex-direction:column;gap:6px">
            <label class="row small" style="gap:8px">
              <input type="checkbox" style="width:auto" [checked]="device.liveEnabled()" (change)="toggleLive($event)">
              نسخة لحظية على الجهاز — بتتحدث لوحدها بعد كل عملية ناجحة
            </label>
            <div class="tiny">
              آخر تحديث لحظي:
              <b>{{ device.liveAt() ? when(device.liveAt()) : 'لسه مفيش' }}</b>
              @if (device.liveWhere()) { <span class="muted">— {{ device.liveWhere() }}</span> }
            </div>
            <div class="row wrap" style="gap:8px">
              <button class="btn ghost sm" (click)="refreshLive()">حدّث النسخة اللحظية الآن</button>
              <button class="btn ghost sm" [disabled]="busy() || !device.liveAt()" (click)="restoreLive()">استعادة من نسخة الجهاز</button>
            </div>
            <div class="tiny muted">النسخة اللحظية بتتحفظ في ذاكرة المتصفح على الجهاز دايمًا، وفي الفولدر المختار كملف واحد بيتكتب فوق نفسه.</div>
          </div>

          @if (device.folderName()) {
            <div class="tiny muted">الفولدر المختار: <b>{{ device.folderName() }}</b></div>
          }
          @if (device.message()) {
            <div class="tiny" [class.device-warn]="device.state() === 'error'" [class.muted]="device.state() !== 'error'">{{ device.message() }}</div>
          }
          <div class="note small">
            النسخة بتتنفذ والنظام مفتوح في تاب — المتصفح مش بيسمح للموقع يكتب على الجهاز والتطبيق مقفول.
            لو الفولدر اتقفل أو الهارد اتفصل، النسخة بتنزل في التنزيلات تلقائي ومفيش نسخة بتضيع.
            المتصفح مش بيسمح للموقع يمسح من التنزيلات، فعدد النسخ بيتطبق على الفولدر المختار بس.
          </div>
        </div>
      </div>

      @if (driveVisible()) {
        <div class="card">
          <div class="card-head">
            <h3>النسخ الاحتياطي على جوجل درايف</h3>
            <span class="badge" [class.ok]="driveState() === 'linked'" [class.warn]="driveState() !== 'linked'">
              {{ driveState() === 'linked' ? 'متصل' : (driveState() === 'busy' ? 'بيتم الربط…' : 'غير متصل') }}
            </span>
          </div>
          <div class="card-body stack">
            @if (driveState() === 'unconfigured') {
              <div class="tiny muted">مزامنة جوجل مش متظبطة على النسخة دي. كلم الدعم.</div>
            } @else if (driveState() === 'linked') {
              <div class="tiny">الحساب المربوط: <b>{{ driveEmail() || '—' }}</b></div>
              <div class="row wrap" style="gap:8px">
                <button class="btn sm" [disabled]="busy()" (click)="driveBackupNow()">نسخة الآن على جوجل</button>
                <button class="btn ghost sm" (click)="openDriveFolder()">افتح مجلد النسخ</button>
                <button class="btn ghost sm" (click)="unlinkDrive()">فصل الحساب</button>
              </div>
              @if (remote().length) {
                <div class="tiny muted">آخر {{ remote().length }} نسخة على درايف</div>
                <div class="stack" style="gap:6px">
                  @for (f of remote(); track f.id) {
                    <div class="row" style="justify-content:space-between;gap:8px">
                      <span class="tiny mono" style="direction:ltr">{{ f.name }}</span>
                      <button class="btn ghost xs" (click)="restoreRemote(f.id)">استرجاع</button>
                    </div>
                  }
                </div>
              } @else {
                <div class="tiny muted">مفيش نسخ على درايف لسه — اضغط «نسخة الآن على جوجل».</div>
              }
            } @else {
              <div class="tiny muted">
                اربط حساب جوجل مرة واحدة، والنسخ هتتحفظ في درايفك في فولدر <b>EH Systems</b> وتقدر ترجعها من أي جهاز.
              </div>
              <button class="btn sm" [disabled]="driveState() === 'busy'" (click)="linkDrive()">
                @if (driveState() === 'busy') { <span class="spin"></span> } @else { اربط جوجل }
              </button>
            }
            @if (driveError()) { <div class="tiny device-warn">{{ driveError() }}</div> }
          </div>
        </div>
      }

      <div class="card">
        <div class="card-head"><h3>بيانات العرض التجريبي</h3></div>
        <div class="card-body stack">
          <p class="small muted">
            بيانات الديمو محفوظة على Firestore (مجموعات items / batches / invoices / returns / purchases …) وبتتقرأ من أي جهاز.
            مفيش أي بيانات عميل حقيقي — كله بيانات تجريبية بأسعار مصرية.
            آخر تحديث للبيانات: {{ seeded() }}
          </p>
          <div class="row wrap">

          </div>
          <div class="note small">
            <b>ملاحظة أمنية:</b> الدخول بيتم على Firebase Auth، وقواعد Firestore بترفض أي قراءة أو كتابة من غير تسجيل دخول،
            وبتحدد الكتابة حسب الدور المحفوظ في <code>users/{{ '{' }}uid{{ '}' }}</code>. حساب العرض (demo) قراءة فقط من السيرفر كمان مش من الواجهة بس.
          </div>
        </div>
      </div>
    </div>

    @if (userForm(); as f) {
      <div class="overlay" (click)="userForm.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>{{ f.id ? 'تعديل مستخدم' : 'مستخدم جديد' }}</h3>
            <button class="icon-btn" (click)="userForm.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="field"><label>الاسم</label><input [(ngModel)]="f.name" placeholder="اسم الموظف"></div>
              <div class="field"><label>اسم المستخدم</label><input [(ngModel)]="f.username" [disabled]="!!f.id" placeholder="username"></div>
              @if (!f.id) {
                <div class="field"><label>كلمة المرور</label><input [(ngModel)]="f.password" placeholder="6 حروف على الأقل"></div>
              }
              <div class="field">
                <label>الدور</label>
                @if (f.id === auth.user()?.id) {
                  <div>{{ role(f.role) }}</div>
                } @else {
                  <app-picker [options]="roleOptions" [value]="f.role" (valueChange)="setUserRole(f, asRole($event))" placeholder="الدور…" />
                }
              </div>
              <div class="field">
                <label>الصلاحيات</label>
                @if (f.role === 'admin') {
                  <div class="tiny muted">حساب المدير له كل الصلاحيات.</div>
                } @else if (f.role === 'viewer') {
                  <div class="tiny muted">الحساب ده ملوش صلاحيات تشغيل.</div>
                } @else {
                  @for (p of allowedPermissions(f.role); track p) {
                    <label class="row tiny" style="gap:8px">
                      <input type="checkbox" style="width:auto" [checked]="userHas(f, p)" (change)="toggleUserPermission(f, p, $event)">
                      {{ permissionLabels[p] }}
                    </label>
                  }
                }
              </div>
              @if (f.id && f.id !== auth.user()?.id) {
                <label class="row" style="gap:8px;font-weight:600"><input type="checkbox" style="width:auto" [(ngModel)]="f.active"> الحساب نشط</label>
              }
              @if (f.id && f.id === auth.user()?.id) {
                <div class="tiny muted">حسابك الحالي — مينفعش توقف حسابك بنفسك.</div>
              }
              <div class="tiny muted">
                الحساب بيتعمل فعليًا في Firebase Auth مع مستند <code>users/{{ '{' }}uid{{ '}' }}</code> بالدور ده، والقواعد بتقرأ منه.
              </div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="saveUser()" [disabled]="saving()">حفظ</button>
            <button class="btn ghost" (click)="userForm.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (restoreTarget(); as rt) {
      <div class="overlay" (click)="cancelRestore()">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3>استعادة نسخة احتياطية</h3>
              <div class="tiny muted">{{ when(rt.at) }} — {{ rt.reason }}</div>
            </div>
            <button class="icon-btn" (click)="cancelRestore()"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            @if (restoreImpact(); as im) {
              @if (im.changed !== undefined && im.changed > 0) {
                <div class="impact danger"><b>الاستعادة هتغير {{ im.changed }} مستند.</b><div class="tiny">هنراجع الأرصدة والفواتير وأرشيف التكلفة بعد الكتابة، من غير حذف سجلات جديدة.</div></div>
              } @else if (im.invoices || im.others) {
                <div class="impact danger">
                  <b>هتضيع {{ im.invoices }} فاتورة و{{ im.others }} حركة بعد تاريخ النسخة دي.</b>
                  <div class="tiny">يعني كل اللي اتعمل بعد {{ when(im.at) }} هيرجع لحظة النسخة ومش هينفع ترجعه إلا من نسخة تانية.</div>
                  <div class="impact-list">
                    @for (l of im.lost; track l.label) { <span class="chip">{{ l.count }} {{ l.label }}</span> }
                  </div>
                </div>
              } @else {
                <div class="impact ok">
                  <b>مفيش أي حاجة هتضيع — مفيش عمليات اتسجلت بعد النسخة دي.</b>
                  <div class="tiny">الاستعادة هترجع نفس البيانات الموجودة دلوقتي.</div>
                </div>
              }
              <p class="tiny muted" style="margin-top:10px">
                قبل التنفيذ النظام بياخد نسخة تلقائية من الحالة الحالية باسم «نسخة ما قبل الاستعادة» تلقائيًا،
                والاستعادة بتتسجل في سجل الحركات.
              </p>
            } @else {
              <div class="row" style="gap:8px;align-items:center"><span class="spin"></span><span class="small muted">بحسب اللي هيضيع…</span></div>
            }
          </div>
          <div class="modal-foot">
            <button class="btn danger" [disabled]="busy() || !restoreImpact()" (click)="confirmRestore()">
              {{ restoreImpact() && (restoreImpact()!.invoices || restoreImpact()!.others) ? 'فاهم، استرجع النسخة' : 'استرجع النسخة' }}
            </button>
            <button class="btn ghost" (click)="cancelRestore()">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (pwForm(); as p) {
      <div class="overlay" (click)="pwForm.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>تغيير كلمة المرور</h3>
            <button class="icon-btn" (click)="pwForm.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <div class="stack">
              <div class="field"><label>كلمة المرور الحالية</label><input type="password" [(ngModel)]="p.current" autocomplete="current-password"></div>
              <div class="field"><label>كلمة المرور الجديدة</label><input type="password" [(ngModel)]="p.next" autocomplete="new-password" placeholder="6 حروف على الأقل"></div>
              <div class="tiny muted">بيتغير في Firebase Auth مباشرة للحساب اللي داخل بيه دلوقتي.</div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" (click)="savePassword()" [disabled]="saving()">حفظ</button>
            <button class="btn ghost" (click)="pwForm.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }

    @if (deleteTarget(); as du) {
      <div class="overlay" (click)="deleteTarget.set(null)">
        <div class="modal narrow" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h3>حذف المستخدم</h3>
            <button class="icon-btn" (click)="deleteTarget.set(null)"><app-icon name="close" [size]="16" /></button>
          </div>
          <div class="modal-body">
            <p class="small">هتحذف حساب <b>{{ du.username }}</b> ({{ du.name }}) نهائيًا. الحذف مش رجوع فيه، والحساب مش هيعرف يدخل النظام بعد كده.</p>
            <div class="notice" style="background:#fee2e2;border-color:#fecaca;color:#b91c1c">
              فواتير وحركات المستخدم ده بتفضل في السجل باسمه — اللي بيتمسح هو الحساب بس.
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" style="background:#b91c1c" (click)="confirmDeleteUser()">احذف {{ du.username }}</button>
            <button class="btn ghost" (click)="deleteTarget.set(null)">إلغاء</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .info-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
    .device-warn{color:#b45309;font-weight:600}
    .impact{border-radius:12px;padding:12px 14px;display:grid;gap:6px}
    .impact.danger{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}
    .impact.ok{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46}
    .impact-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
    .chip{background:#fff;border:1px solid #fecaca;border-radius:999px;padding:2px 10px;font-size:12px}
    .info-grid .full{grid-column:1/-1}
    .perms{display:flex;flex-direction:column;gap:6px;color:#475569}
    .note{background:#f0fbf9;border:1px solid #bfe6e2;border-radius:12px;padding:12px;color:#0b5f59}
    td .icon-btn{width:30px;height:30px;margin-inline-start:4px}
    /* على الموبايل: الأزرار لازم تبان من غير سحب أفقي — بنشيل الأعمدة الثانوية ونقلل الحشو */
    @media(max-width:620px){
      .users-table{width:100%;table-layout:auto}
      .users-table th.u-user,.users-table td.u-user,.users-table th.u-note,.users-table td.u-note{display:none}
      .users-table th,.users-table td{padding-left:5px;padding-right:5px;font-size:12px}
      .users-table td .icon-btn{width:28px;height:28px;margin-inline-start:1px}
      .users-table td .badge{font-size:10.5px;padding:2px 6px}
    }
    @media(max-width:640px){.info-grid{grid-template-columns:1fr}}
  `],
})
export class SettingsPage {
  private db = inject(Db);
  device = inject(DeviceBackup);
  auth = inject(Auth);
  private toast = inject(Toast);

  // مؤقت: بيانات المسح/الاسترجاع — يتشال مع الزرار قبل أول عميل حقيقي
  wipeWord = '';
  wipeCounts = computed(() => {
    const c = this.db.dataCounts();
    const labels: Record<string, string> = {
      items: 'أصناف', batches: 'تشغيلات', sales: 'فواتير', returns: 'مرتجعات', purchases: 'مشتريات',
      suppliers: 'موردين', supplierPayments: 'دفعات موردين', supplierReturns: 'مرتجع موردين',
      customers: 'عملاء', customerPayments: 'تحصيل عملاء', shifts: 'ورديات', stocktakes: 'تسويات',
    };
    return Object.entries(c).map(([key, count]) => ({ key, label: labels[key] ?? key, count }));
  });
  wipeTotal = computed(() => this.wipeCounts().reduce((a, c) => a + c.count, 0));
  wipeSnapshots = computed(() => this.backups().filter(b => (b.reason || '').includes('قبل مسح البيانات')));

  async wipeData() {
    const u = this.auth.user();
    if (!u || this.busy()) return;
    if (this.wipeWord.trim() !== 'امسح') { this.toast.show('اكتب «امسح» الأول', 'err'); return; }
    const total = this.wipeTotal();
    this.busy.set(true);
    try {
      const res = await this.db.wipeAllData(u.name, u.id);
      this.wipeWord = '';
      this.toast.show(`اتمسح ${res.total} سجل — النسخة ${res.snapshotId}`, 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  async restoreSnapshot(id: string) {
    const u = this.auth.user();
    if (!u || this.busy()) return;
    this.busy.set(true);
    try {
      await this.db.restoreBackup(id, u.name, u.id);
      this.toast.show('اترجعت البيانات من النسخة — اتسجلت في سجل الحركات', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  role = roleLabel;
  settings = this.db.settings;
  users = computed(() => this.db.users().filter(u => !u.deleted));
  editingStore = signal(false);
  storeForm: Settings = { ...this.db.settings() };
  userForm = signal<User | null>(null);
  pwForm = signal<{ current: string; next: string } | null>(null);
  saving = signal(false);
  busy = signal(false);
  backups = this.db.backups;
  when = fmtDateTime;
  restoreTarget = signal<BackupMeta | null>(null);
  restoreImpact = signal<{ at: string; lost: Array<{ label: string; count: number }>; invoices: number; others: number; changed?:number } | null>(null);

  // ---------- ربط جوجل درايف ----------
  readonly driveVisible = signal(FLAGS.driveLink || new URLSearchParams(location.search).has('drive'));
  private engine = () => this.db.localEngine;
  driveState = computed(() => this.engine()?.driveState() ?? 'unconfigured');
  driveEmail = computed(() => this.engine()?.driveEmail() ?? '');
  driveError = computed(() => this.engine()?.driveError() ?? '');
  remote = computed(() => this.engine()?.remoteBackups() ?? []);

  async linkDrive() {
    const e = this.engine();
    if (!e) {
      this.toast.show('مزامنة جوجل متاحة في وضع الجهاز بس', 'err');
      return;
    }
    await e.linkDrive();
    if (e.driveState() === 'linked') this.toast.show('تم ربط حساب جوجل — النسخ هتتحفظ على درايفك', 'ok');
    else if (e.driveError()) this.toast.show(e.driveError(), 'err');
  }

  async unlinkDrive() {
    const e = this.engine();
    if (!e) return;
    await e.unlinkDrive();
    this.toast.show('اتفصل حساب جوجل — مفيش نسخ هتترفع لحد ما تربطه تاني', 'ok');
  }

  async driveBackupNow() {
    await this.makeBackup();
    await this.engine()?.loadRemote();
  }

  async openDriveFolder() {
    const e = this.engine();
    if (!e) return;
    try {
      const url = await e.folderUrl();
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      this.toast.show((err as Error).message, 'err');
    }
  }

  async restoreRemote(fileId: string) {
    const e = this.engine();
    if (!e) return;
    if (!confirm('استرجاع النسخة دي هيستبدل كل البيانات الحالية على الجهاز. تكمل؟')) return;
    this.busy.set(true);
    try {
      const res = await e.restoreRemote(fileId);
      this.toast.show(`اترجعت النسخة: ${res.items} صنف و${res.sales} فاتورة`, 'ok');
    } catch (err) {
      this.toast.show((err as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  lastBackup = computed(() => this.db.lastBackup() ?? null);
  backupStale = computed(() => {
    const lb = this.lastBackup();
    return !lb || Date.now() - Date.parse(lb.at) > 24 * 3600 * 1000;
  });

  toggleDevice(e: Event) {
    const on = (e.target as HTMLInputElement).checked;
    this.device.update({ enabled: on });
    if (on && this.device.due()) void this.device.runNow('تشغيل النسخ التلقائي');
  }

  modeOptions = [
    { value: 'downloads', label: 'مجلد التنزيلات' },
    { value: 'folder', label: 'فولدر أو هارد مختار' },
  ];
  intervalOptions = [
    { value: '6', label: 'كل 6 ساعات' },
    { value: '12', label: 'كل 12 ساعة' },
    { value: '24', label: 'كل يوم' },
    { value: '168', label: 'كل أسبوع' },
  ];
  keepOptions = [
    { value: '7', label: 'نحتفظ بـ 7 نسخ' },
    { value: '14', label: 'نحتفظ بـ 14 نسخة' },
    { value: '30', label: 'نحتفظ بـ 30 نسخة' },
  ];
  asRole(v: string): Role { return v as Role; }

  roleOptions = [
    { value: 'admin', label: 'مدير' },
    { value: 'pharmacist', label: 'صيدلي' },
    { value: 'cashier', label: 'كاشير' },
    { value: 'viewer', label: 'مشاهدة (قراءة فقط)' },
  ];

  setDeviceMode(mode: string) { const m = mode === 'folder' ? 'folder' : 'downloads';
    this.device.update({ mode: m });
    if (m === 'folder' && !this.device.folderName()) {
      this.device.message.set('اضغط «اختار فولدر / هارد خارجي» واختار المكان اللي النسخ تتكتب فيه.');
    }
  }

  setDeviceInterval(hours: number) { this.device.update({ intervalHours: +hours }); }

  setDeviceKeep(keep: number) { this.device.update({ keep: +keep }); }

  async pickFolder() {
    const ok = await this.device.pickFolder();
    if (ok) this.toast.show('اتحفظ الفولدر — النسخ هتتكتب فيه تلقائي', 'ok');
    else if (this.device.message()) this.toast.show(this.device.message(), 'err');
  }

  async refreshLive(): Promise<void> {
    const ok = await this.device.writeLive();
    this.toast.show(ok ? 'اتحدثت النسخة اللحظية على الجهاز' : 'مش قادر أكتب النسخة اللحظية دلوقتي', ok ? 'ok' : 'err');
  }

  toggleLive(e: Event): void {
    this.device.setLive((e.target as HTMLInputElement).checked);
  }

  async restoreLive(): Promise<void> {
    if (this.busy()) return;
    const snap = await this.device.liveSnapshot();
    if (!snap) { this.toast.show('مفيش نسخة لحظية محفوظة على الجهاز', 'err'); return; }
    const u = this.auth.user();
    if (!u) return;
    let summary = '';
    try { summary = this.db.snapshotSummary(snap.payload); }
    catch { this.toast.show('نسخة الجهاز ناقصة أو تالفة — مفيش استعادة', 'err'); return; }
    const ok = window.confirm(`استعادة نسخة الجهاز (${this.when(snap.at)})؟\n${summary}\n\nهناخد نسخة أمان من الوضع الحالي قبل الاستعادة، وأي سجل جديد مش موجود في النسخة هيوقف العملية.`);
    if (!ok) return;
    this.busy.set(true);
    try {
      await this.db.restoreFromSnapshot(snap.payload, u.name, u.id);
      this.toast.show('اترجعت نسخة الجهاز', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  async deviceNow() {
    const ok = await this.device.runNow('يدوي');
    if (ok) this.toast.show('اتحفظت نسخة على الجهاز', 'ok');
    else if (this.device.message()) this.toast.show(this.device.message(), 'err');
  }

  async makeBackup() {
    const u = this.auth.user();
    if (!u || this.busy()) return;
    this.busy.set(true);
    try {
      const meta = await this.db.createBackup(u.name, u.id, 'نسخة يدوية');
      this.toast.show(`تم حفظ نسخة احتياطية (${(meta.sizeBytes / 1024).toFixed(0)} ك.ب)`, 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  async downloadBackup() {
    const u = this.auth.user();
    if (!u || this.busy()) return;
    this.busy.set(true);
    try {
      const meta = await this.db.createBackup(u.name, u.id, 'نسخة للتنزيل');
      const payload = await this.db.backupPayloadOf(meta.id);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `eh-pharmacy-backup-${meta.id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const at = new Date().toISOString();
      localStorage.setItem('eh-last-device-backup', at);
      this.lastDeviceBackup.set(at);
      this.device.lastAt.set(at);
      this.device.lastWhere.set('مجلد التنزيلات');
      this.toast.show('تم تنزيل النسخة على جهازك', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** فتح نافذة الاستعادة: بنحسب الأول اللي هيضيع، ومفيش استعادة من غير تأكيد صريح بعد الرسالة دي */
  async restore(b: BackupMeta) {
    const u = this.auth.user();
    if (!u || this.busy()) return;
    this.busy.set(true);
    this.restoreTarget.set(b);
    this.restoreImpact.set(null);
    try {
      const impact = await this.db.restoreImpact(b.id);
      this.restoreImpact.set(impact);
    } catch (e) {
      this.restoreTarget.set(null);
      this.toast.show('مش قادر أحسب اللي هيضيع: ' + (e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  async confirmRestore() {
    const b = this.restoreTarget();
    const u = this.auth.user();
    if (!b || !u || this.busy()) return;
    this.busy.set(true);
    try {
      await this.db.restoreBackup(b.id, u.name, u.id);
      this.restoreTarget.set(null);
      this.restoreImpact.set(null);
      this.toast.show('تمت استعادة النسخة الاحتياطية (وفيه نسخة من الحالة السابقة باسم «نسخة ما قبل الاستعادة»)', 'ok');
    } catch (e) {
      this.toast.show((e as Error).message, 'err');
    } finally {
      this.busy.set(false);
    }
  }

  cancelRestore() {
    this.restoreTarget.set(null);
    this.restoreImpact.set(null);
  }

  /** آخر مرة اتنزلت نسخة على الجهاز ده (محليًا) */
  lastDeviceBackup = signal<string>(localStorage.getItem('eh-last-device-backup') ?? '');
  deviceBackupStale = computed(() => {
    const at = this.lastDeviceBackup();
    return !at || Date.now() - Date.parse(at) > 7 * 24 * 3600 * 1000;
  });

  seeded = computed(() => `${fmtDateTime(this.db.data().seededAt)} (${this.db.seedAgeDays()} يوم)`);

  effectiveDiscountLimit = discountLimit;

  startEditStore() {
    this.storeForm = { ...this.settings() };
    this.editingStore.set(true);
  }

  saveStore() {
    if (!this.storeForm.storeName.trim()) { this.toast.show('اسم الصيدلية مطلوب', 'err'); return; }
    this.db.updateSettings({ ...this.storeForm, expiryAlertDays: Math.max(7, +this.storeForm.expiryAlertDays || 90), discountLimitPercent: discountLimit(this.storeForm.discountLimitPercent) });
    this.editingStore.set(false);
    this.toast.show('تم حفظ بيانات الصيدلية', 'ok');
  }

  readonly allowedPermissions = allowedPermissions;
  readonly permissionLabels: Record<Perm, string> = {
    sell:'البيع', receive:'استلام الأصناف', returns:'المرتجعات', 'items.edit':'إدارة الأصناف', 'items.delete':'حذف الأصناف',
    purchases:'المشتريات', 'suppliers.edit':'إدارة الموردين', reports:'التقارير', profit:'سعر الشراء والربح',
    alerts:'التنبيهات', settings:'الإعدادات', users:'إدارة المستخدمين', shifts:'الورديات', audit:'سجل الحركات', void:'إلغاء الفواتير', dispensing:'صرف الروشتات',
  };
  setUserRole(user: User, role: Role) {
    user.role = role;
    user.perms = effectivePermissions(role, undefined);
  }
  userHas(user: User, permission: Perm): boolean { return effectivePermissions(user.role, user.perms).includes(permission); }
  toggleUserPermission(user: User, permission: Perm, event: Event) {
    const current = effectivePermissions(user.role, user.perms);
    const checked = (event.target as HTMLInputElement).checked;
    user.perms = effectivePermissions(user.role, checked ? [...current, permission] : current.filter(p => p !== permission));
  }

  openNewUser() {
    this.userForm.set({ id: '', name: '', username: '', password: '', role: 'cashier' as Role, perms: effectivePermissions('cashier', undefined), active: true });
  }

  openEditUser(u: User) {
    this.userForm.set({ ...u, password: '', perms:effectivePermissions(u.role,u.perms) });
  }

  openPassword() {
    this.pwForm.set({ current: '', next: '' });
  }

  async saveUser() {
    const f = this.userForm();
    if (!f) return;
    if (!f.name.trim()) { this.toast.show('الاسم مطلوب', 'err'); return; }
    this.saving.set(true);
    try {
      if (!f.id) {
        if (!f.username.trim()) { this.toast.show('اسم المستخدم مطلوب', 'err'); return; }
        if (f.password.trim().length < 6) { this.toast.show('كلمة المرور لازم 6 حروف على الأقل', 'err'); return; }
        if (this.db.users().some(u => (u.username || '').toLowerCase() === f.username.trim().toLowerCase())) {
          this.toast.show('اسم المستخدم مستخدم بالفعل', 'err');
          return;
        }
        const err = await this.auth.createUser({ username: f.username, name: f.name, role: f.role, password: f.password, perms:f.perms });
        if (err) { this.toast.show(err, 'err'); return; }
        this.toast.show('تم إنشاء المستخدم — يقدر يدخل بالباسورد اللي كتبته', 'ok');
      } else {
        // حماية من القفل الدائري: مينفعش توقف حسابك، ومينفعش توقف آخر مدير نشط
        const isSelf = f.id === this.auth.user()?.id;
        const othersActiveAdmins = this.db.users().filter(u => u.id !== f.id && u.role === 'admin' && u.active && !u.deleted).length;
        if (isSelf && f.active === false) { this.toast.show('مينفعش توقف حسابك بنفسك', 'err'); return; }
        if (f.active === false && f.role === 'admin' && othersActiveAdmins === 0) { this.toast.show('لازم يفضل مدير نشط واحد على الأقل', 'err'); return; }
        const err = await this.auth.updateUserDoc(f.id, isSelf ? { name:f.name.trim() } : { name:f.name.trim(), role:f.role, active:f.active, perms:f.perms });
        if (err) { this.toast.show(err, 'err'); return; }
        this.toast.show('تم تحديث بيانات المستخدم', 'ok');
      }
      this.userForm.set(null);
    } finally {
      this.saving.set(false);
    }
  }

  deleteTarget = signal<User | null>(null);

  askDeleteUser(u: User) {
    if (u.id === this.auth.user()?.id) { this.toast.show('مينفعش تحذف حسابك', 'err'); return; }
    const otherActiveAdmins = this.db.users().filter(x => x.id !== u.id && x.role === 'admin' && x.active && !x.deleted).length;
    if (u.role === 'admin' && otherActiveAdmins === 0) { this.toast.show('مينفعش تحذف آخر مدير نشط', 'err'); return; }
    this.deleteTarget.set(u);
  }

  async confirmDeleteUser() {
    const u = this.deleteTarget();
    if (!u) return;
    this.saving.set(true);
    try {
      await this.db.softDeleteUser(u.id, { id: this.auth.user()?.id ?? '', name: this.auth.user()?.name ?? '' });
      this.deleteTarget.set(null);
      this.toast.show(`اتحذف حساب ${u.username}`, 'ok');
    } catch (e) {
      this.toast.show((e as Error).message || 'مقدرتش أحذف المستخدم', 'err');
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActive(u: User) {
    const next = !u.active;
    if (!confirm(next ? `تفعيل حساب «${u.name}»؟` : `إيقاف حساب «${u.name}»؟ هيتقفل عليه الدخول فورًا.`)) return;
    const err = await this.auth.updateUserDoc(u.id, { active: next });
    this.toast.show(err || (next ? 'تم تفعيل الحساب' : 'تم إيقاف الحساب'), err ? 'err' : 'ok');
  }

  async savePassword() {
    const p = this.pwForm();
    if (!p) return;
    if (p.next.trim().length < 6) { this.toast.show('كلمة المرور الجديدة لازم 6 حروف على الأقل', 'err'); return; }
    this.saving.set(true);
    const err = await this.auth.changeOwnPassword(p.current, p.next);
    this.saving.set(false);
    if (err) { this.toast.show(err, 'err'); return; }
    this.pwForm.set(null);
    this.toast.show('تم تغيير كلمة المرور', 'ok');
  }

  reset() {
    if (!confirm('إعادة ضبط بيانات الديمو هتمسح كل التعديلات والبيانات المسجلة وترجع البيانات التجريبية الأصلية. متأكد؟')) return;
    this.db.resetDemo();
    this.toast.show('تم إرجاع بيانات الديمو الأصلية', 'ok');
  }
}
