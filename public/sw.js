/* Service Worker — بيخلي النظام يفتح من غير نت.
 *
 * الفكرة:
 * - أول زيارة أونلاين: بنخزّن صفحة النظام وملفاتها (app shell) في الكاش.
 * - بعد كده: طلبات الصفحة (navigation) بتيجي من الشبكة الأول (عشان أي إصدار جديد
 *   يوصل فورًا)، ولو مفيش نت بترجع من الكاش.
 * - ملفات البناء (js/css/خطوط/صور) أسماؤها فيها هاش، فمفيش خطر إن نسخة قديمة تتخدم:
 *   بنخدمها من الكاش فورًا وبنحدّثها في الخلفية.
 * - طلبات Firestore (نطاق تاني) مش بنلمسها خالص — البيانات ليها منطقها في التطبيق.
 */

const VERSION = 'eh-sw-v2';
const CORE = `eh-core-${VERSION}`;
const ASSETS = `eh-assets-${VERSION}`;

const CORE_FILES = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/favicon.ico',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE);
    // كل ملف لوحده: لو واحد فشل مانخليش تثبيت الـSW يفشل كله
    await Promise.all(CORE_FILES.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res.clone());
      } catch {
        /* مش مشكلة — هيتخزن أول مرة يفتح */
      }
    }));
    // الملفات اللي index.html بيشاور عليها (main/styles/polyfills) لازم تتخزن معاه،
    // وإلا الصفحة المحفوظة هتطلب ملف مش موجود لما النت يقطع.
    try {
      const res = await fetch(new Request('/index.html', { cache: 'reload' }));
      if (res && res.ok) {
        const html = await res.clone().text();
        await cache.put('/index.html', res);
        const urls = Array.from(html.matchAll(/(?:src|href)="\/?((?:main|styles|polyfills)[-\w]*\.(?:js|css))"/g)).map(m => '/' + m[1]);
        await Promise.all(urls.map(async (url) => {
          try {
            const r = await fetch(new Request(url, { cache: 'reload' }));
            if (r && r.ok) await cache.put(url, r.clone());
          } catch { /* ignore */ }
        }));
      }
    } catch { /* ignore */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CORE && k !== ASSETS).map(k => caches.delete(k)));
    await self.clients.claim();
    // بلّغ كل تاب مفتوح إن فيه نسخة جديدة بقت هي المسيطرة، عشان يعمل تحديث واحد بس
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of list) client.postMessage({ type: 'EH_SW_UPDATED', version: VERSION });
    } catch { /* ignore */ }
    await warmCache().catch(() => 0);
  })());
});

function isAsset(url) {
  return /\.(js|css|woff2?|ttf|otf|svg|png|jpe?g|webp|ico|json|webmanifest)$/i.test(url.pathname);
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CORE);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      // نخزّن نفس النسخة الجديدة تحت المفتاحين، وإلا الرجوع للكاش وقت القطع
      // ممكن يقدّم صفحة قديمة بتشاور على ملفات مش موجودة (صفحة بيضا)
      const copy = fresh.clone();
      const text = await copy.text();
      cache.put('/index.html', new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      cache.put('/', new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      return fresh;
    }
    throw new Error('bad response');
  } catch {
    const cached = (await cache.match('/index.html')) || (await cache.match('/'));
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>مفيش نت</title>'
      + '<body style="font-family:system-ui;padding:40px;text-align:center;background:#f4f7f8">'
      + '<h2>النظام محتاج يتفتح مرة واحدة والنت شغال</h2>'
      + '<p>بعد كده بيفتح عادي من غير نت. جرّب تشغّل الشبكة وتعمل تحديث للصفحة.</p></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Firestore والخطوط الخارجية: زي ما هي

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isAsset(url)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

/**
 * تسخين الكاش: الصفحة بتطلب منّا ننزّل كل ملفات البناء مرة واحدة (precache.json
 * بيتولد وقت النشر) عشان كل الشاشات تشتغل أوفلاين مش بس اللي اتفتحت.
 */
async function warmCache() {
  const cache = await caches.open(ASSETS);
  const res = await fetch(new Request(`/precache.json?v=${Date.now()}`, { cache: 'no-store' }));
  if (!res || !res.ok) return 0;
  const data = await res.json();
  const files = Array.isArray(data?.files) ? data.files : [];
  let n = 0;
  const one = async (url) => {
    try {
      if (await cache.match(url)) { n++; return; }
      const r = await fetch(new Request(url, { cache: 'reload' }));
      if (!r || !r.ok) return;
      const type = r.headers.get('content-type') || '';
      // لو السيرفر رجّع صفحة HTML بدل الملف (fallback)، مانخزنهاش كأنها ملف بناء
      if (/\.(js|css)$/.test(url) && !/javascript|css/i.test(type)) return;
      await cache.put(url, r.clone());
      n++;
    } catch { /* skip */ }
  };
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map(one));
  }
  return n;
}

async function cacheStatus() {
  const cache = await caches.open(ASSETS);
  let need = 0, cached = 0;
  try {
    const res = await fetch(new Request(`/precache.json?v=${Date.now()}`, { cache: 'no-store' }));
    if (res && res.ok) {
      const data = await res.json();
      const files = Array.isArray(data?.files) ? data.files : [];
      need = files.length;
      for (const url of files) if (await cache.match(url)) cached++;
    }
  } catch { /* ignore */ }
  return { need, cached };
}

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'WARM') {
    event.waitUntil((async () => {
      const n = await warmCache();
      event.ports?.[0]?.postMessage({ warmed: n });
    })());
  }
  if (event.data === 'STATUS') {
    event.waitUntil((async () => {
      event.ports?.[0]?.postMessage(await cacheStatus());
    })());
  }
});
