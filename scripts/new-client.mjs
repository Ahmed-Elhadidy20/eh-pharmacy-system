#!/usr/bin/env node
/**
 * إنشاء نسخة عميل جديدة للصيدلية (فاضية تمامًا) في نفس مشروع Firebase + مشروع Pages منفصل.
 *
 * الاستخدام:
 *   node scripts/new-client.mjs --name "صيدلية الشفاء" --slug shifa --admin shifa-admin --password 'كلمة-مرور-قوية'
 *   node scripts/new-client.mjs ... --deploy        # كمان يعمل مشروع Pages جديد وينشر الباندل الحالي
 *
 * اللي بيعمله:
 *   1) ينشئ مستخدم Firebase Auth بإيميل داخلي: <admin>@ehpharmacy.app
 *   2) يكتب users/{uid}: { username, name, role: admin, active, storeId: <slug> }
 *   3) يكتب stores/<slug>/settings/main فيه noSeed=true + اسم الصيدلية
 *      → التطبيق مبيزرعش بيانات الديمو في متجر فيه noSeed (store.ts)
 *   4) (لو --deploy) ينشئ مشروع Cloudflare Pages اسمه eh-<slug> وينشر dist/eh-pharmacy/browser
 *
 * ملاحظات:
 *   - نفس مشروع Firebase معناه إن كل العملاء في مشروع واحد، مفصولين بـ storeId والقواعد.
 *     العميل اللي بيدفع: مشروع Firebase منفصل (شوف scripts/NEW-CLIENT.md).
 *   - الخدمة محتاجة service account عنده صلاحية إنشاء مستخدمين على المشروع.
 */
import { createSign } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (k, d = null) => {
  const i = args.indexOf('--' + k);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};
const flag = (k) => args.includes('--' + k);

const SA_PATH = arg('sa') || process.env.GOOGLE_APPLICATION_CREDENTIALS ||
  '/home/sandbox/.vault/firebase-service-account-eh-pharmacy-system-a93162/password';
const CF_PATH = arg('cf') || '/home/sandbox/.vault/cloudflare-eh-pharmacy-system-pages-deploy-api-token-8aa63a/password';
const ACCOUNT_ID = '08869133ad86e795cbbff180b4daabbc';
const EMAIL_DOMAIN = 'ehpharmacy.app';

const name = arg('name');
const slug = (arg('slug') || '').trim().toLowerCase();
const admin = (arg('admin') || '').trim().toLowerCase();
// كلمة المرور: من --password أو من ملف (--password-file) — عشان محدش يطبعها في أي مكان
const passwordFile = arg('password-file');
const password = arg('password') || (passwordFile && existsSync(passwordFile) ? readFileSync(passwordFile, 'utf8').trim() : null);
const pagesProject = arg('pages', slug ? `eh-${slug}` : null);
const trialDays = Number(arg('trial-days', '14'));
const trialStartsOn = arg('trial-starts-on', 'first-login');

if (!name || !slug || !admin || !password) {
  console.error('لازم: --name "اسم الصيدلية" --slug short-id --admin username --password "..."');
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9-]{1,28}$/.test(slug)) { console.error('--slug: حروف إنجليزي صغيرة وأرقام وشرطات فقط (2-29)'); process.exit(1); }
if (!/^[a-z0-9._-]{3,30}$/.test(admin)) { console.error('--admin: 3-30 حرف إنجليزي/أرقام'); process.exit(1); }
if (password.length < 8) { console.error('--password: 8 حروف على الأقل'); process.exit(1); }
if (['eh-nour', 'nour', 'ehpharmacy', 'demo'].includes(slug)) { console.error('الـ slug ده محجوز للديمو — اختار اسم تاني'); process.exit(1); }
if (!(trialDays > 0 && trialDays <= 365)) { console.error('--trial-days: من 1 لـ 365'); process.exit(1); }
if (!['first-login', 'create', 'first-invoice'].includes(trialStartsOn)) { console.error("--trial-starts-on: first-login (الافتراضي) أو create أو first-invoice"); process.exit(1); }

const sa = JSON.parse(readFileSync(SA_PATH, 'utf8'));
const projectId = sa.project_id;

// ---- OAuth token من الـ service account (JWT RS256، من غير مكتبات) ----
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const jwt = `${header}.${claim}.${b64url(signer.sign(sa.private_key))}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error('فشل التوكن: ' + JSON.stringify(j).slice(0, 300));
  return j.access_token;
}

const token = await accessToken();
const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const email = `${admin}@${EMAIL_DOMAIN}`;

// ---- 1) مستخدم Auth ----
let uid = null;
{
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ email, password, displayName: name, emailVerified: true }),
  });
  const j = await res.json();
  if (j.localId) uid = j.localId;
  else if (j.error?.message?.includes('EMAIL_EXISTS')) {
    // موجود بالفعل: نجيب الـ uid بالبحث
    const look = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ email: [email] }),
    });
    const lj = await look.json();
    uid = lj.users?.[0]?.localId ?? null;
    if (uid) {
      await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ localId: uid, password, displayName: name }),
      });
      console.log('المستخدم موجود بالفعل — حَدّثت كلمة المرور والاسم:', email);
    }
  }
  if (!uid) throw new Error('فشل إنشاء مستخدم Auth: ' + JSON.stringify(j).slice(0, 300));
  console.log('Auth user:', email, '→', uid);
}

// ---- 2) users/{uid} ----
const FS = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
async function patch(path, fields) {
  const res = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: authHeaders, body: JSON.stringify({ fields }) });
  const j = await res.json();
  if (j.error) throw new Error(`فشل كتابة ${path}: ${j.error.message}`);
  return j;
}
const S = (v) => ({ stringValue: v });
const B = (v) => ({ booleanValue: v });
const N = (v) => ({ integerValue: String(v) });

await patch(`users/${uid}`, {
  username: S(admin), name: S(name), role: S('admin'), active: B(true), storeId: S(slug),
  createdAt: S(new Date().toISOString()),
});
console.log('users/' + uid, 'ok — storeId =', slug);

// ---- 3) settings/main: noSeed دايمًا + التجربة ----
// noSeed: المتجر بيفضل فاضي (مفيش بيانات ديمو تتحط في متجر عميل أبدًا).
// trialUntil: عدّاه → قراءة بس (القواعد + التطبيق بيمنعوا الكتابة).
const trialFields = {
  trialMode: S('readonly'),
  trialStartsOn: S(trialStartsOn),
  trialDays: N(trialDays),
};
if (trialStartsOn === 'first-login') {
  // العد يبدأ من أول دخول ناجح لمدير المتجر (auth.ts بيكتب trialStartedAt + trialUntil ساعتها)
  console.log(`التجربة: ${trialDays} يوم بتبدأ من أول دخول للمدير — قبل كده المتجر مفتوح بلا حد زمني`);
} else if (trialStartsOn === 'create') {
  const until = new Date(Date.now() + trialDays * 86400000).toISOString();
  trialFields.trialUntil = { timestampValue: until };
  console.log(`التجربة: ${trialDays} يوم من تاريخ الإنشاء → تنتهي ${until}`);
} else {
  console.log(`التجربة: ${trialDays} يوم بتبدأ من أول فاتورة (trialUntil هتتكتب ساعتها)`);
}
await patch(`stores/${slug}/settings/main`, {
  noSeed: B(true),
  settings: { mapValue: { fields: {
    storeName: S(name), phone: S(''), address: S(''), receiptFooter: S(''),
    expiryAlertDays: N(90), taxNote: S(''), discountLimitPercent: N(10),
  } } },
  seededAt: S(new Date().toISOString()),
  version: N(1),
  // لازم يكون موجود: قراءة/كتابة النسخ الاحتياطية بتتحقق من رقم الفواتير
  invoiceSeq: N(1),
  ...trialFields,
});
console.log(`stores/${slug}/settings/main ok — noSeed=true (المتجر هيفضل فاضي) + تجربة ${trialDays} يوم`);

// ---- 4) Worker النسخة الليلية (Worker مستقل لكل عميل) ----
if (!flag('no-worker')) {
  try {
    execFileSync('node', ['backup-worker/deploy-client.mjs',
      '--project', projectId, '--store', slug, '--sa', SA_PATH,
      '--name', `eh-${slug}-nightly-backup`], {
      stdio: 'inherit',
      env: { ...process.env, CLOUDFLARE_API_TOKEN: existsSync(CF_PATH) ? readFileSync(CF_PATH, 'utf8').trim() : process.env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID },
    });
    console.log(`Worker النسخة الليلية: eh-${slug}-nightly-backup (cron 0 1 * * *)`);
  } catch (e) {
    console.error('تحذير: الـWorker ما اتنشرش —', e && e.message ? e.message : e);
  }
}

// ---- 5) Pages ----
if (flag('deploy')) {
  if (!existsSync(CF_PATH)) throw new Error('مفيش توكن Cloudflare في: ' + CF_PATH);
  const cfToken = readFileSync(CF_PATH, 'utf8').trim();
  const create = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects`, {
    method: 'POST', headers: { Authorization: `Bearer ${cfToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: pagesProject, production_branch: 'main' }),
  });
  const cj = await create.json();
  if (!cj.success && !JSON.stringify(cj.errors || '').includes('already exists')) {
    throw new Error('فشل إنشاء مشروع Pages: ' + JSON.stringify(cj.errors).slice(0, 300));
  }
  console.log('Pages project:', pagesProject);
  const out = arg('dir', 'dist/eh-pharmacy/browser');
  execFileSync('npx', ['wrangler', 'pages', 'deploy', out, '--project-name', pagesProject, '--branch', 'main', '--commit-dirty=true'], {
    stdio: 'inherit', env: { ...process.env, CLOUDFLARE_API_TOKEN: cfToken, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID },
  });
  console.log('اللينك: https://' + pagesProject + '.pages.dev');
}

console.log('\nتم. الدخول: اسم المستخدم =', admin, '/ كلمة المرور اللي كتبتها. المتجر فاضي (noSeed).');
