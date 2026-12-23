/**
 * نسخة احتياطية ليلية على Cloudflare Worker (Cron Trigger) — بديل GitHub Actions.
 *
 * - بتقرا المتجر من Firestore REST بالـ service account (Worker secret: FIREBASE_SA_JSON)
 * - نفس منطق scripts/nightly-backup.mjs: فصل التكلفة، نفس شروط التحقق، gzip، آخر 14 نسخة
 * - بتكتب في نفس مكان نسخ التطبيق: stores/{storeId}/settings/{bk-…} + أجزاء -p0/-p1
 * - تشغيل يدوي: GET /run بهيدر Authorization: Bearer <BACKUP_TRIGGER_TOKEN>
 */

const COLLECTIONS = ['items','batches','invoices','returns','purchases','suppliers','supplierPayments','supplierReturns',
  'customers','customerPayments','shifts','stocktakes','privateCosts','audit'];
const COST_KEYS = new Set(['buyPrice','cost','unitCost','purchasePrice','unitCosts']);
const LEGACY = ['buyPrice','cost','unitCost','purchasePrice'];

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const b64urlStr = (s) => b64url(new TextEncoder().encode(s));

function pemToPkcs8(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const key = await crypto.subtle.importKey('pkcs8', pemToPkcs8(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`));
  const jwt = `${header}.${claim}.${b64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString() });
  const j = await res.json();
  if (!j.access_token) throw new Error('token failed: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

function val(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return doc(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  return null;
}
const doc = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, val(v)]));

function containsCost(value) {
  if (Array.isArray(value)) return value.some(containsCost);
  return value !== null && typeof value === 'object' && Object.entries(value).some(([k, v]) => COST_KEYS.has(k) || containsCost(v));
}
function takeCost(data) {
  const clean = { ...data }; const found = {};
  for (const k of LEGACY) if (typeof clean[k] === 'number' && Number.isFinite(clean[k])) { found[k] = clean[k]; delete clean[k]; }
  return { clean, found };
}
const safeId = (id) => typeof id === 'string' && !!id && !id.includes('/') && id !== '.' && id !== '..';
function costValid(row) {
  const ok = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  const d = row.data;
  if (d.source === 'items' || d.source === 'batches') return safeId(d.id) && row.id === `${d.source}:${d.id}` && ok(d.buyPrice);
  return d.source === 'invoices' && safeId(d.id) && row.id === `invoices:${d.id}` && Array.isArray(d.unitCosts) && d.unitCosts.every(x => x === null || ok(x));
}

function separateLegacyCosts(cols) {
  const archive = cols.privateCosts;
  const byId = new Map(archive.map(r => [r.id, r]));
  const one = (source, row) => {
    const { clean, found } = takeCost(row.data);
    row.data = clean;
    if (typeof found.buyPrice !== 'number') return;
    const id = `${source}:${row.id}`;
    if (!byId.has(id)) { const created = { id, data: { source, id: row.id, buyPrice: found.buyPrice } }; archive.push(created); byId.set(id, created); }
  };
  cols.items.forEach(r => one('items', r));
  cols.batches.forEach(r => one('batches', r));
  for (const row of cols.invoices) {
    const lines = row.data.lines;
    if (!Array.isArray(lines)) continue;
    const id = `invoices:${row.id}`;
    const existing = byId.get(id);
    if (existing && Array.isArray(existing.data.unitCosts)) { row.data.lines = lines.map(l => (l && typeof l === 'object' ? takeCost(l).clean : l)); continue; }
    const unitCosts = [];
    row.data.lines = lines.map(l => {
      if (!l || typeof l !== 'object') { unitCosts.push(null); return l; }
      const { clean, found } = takeCost(l);
      const unit = found.unitCost ?? found.cost ?? found.buyPrice;
      unitCosts.push(typeof unit === 'number' ? unit : null);
      return clean;
    });
    if (unitCosts.some(x => x !== null)) {
      const data = { source: 'invoices', id: row.id, unitCosts };
      if (existing) existing.data = data; else { const created = { id, data }; archive.push(created); byId.set(id, created); }
    }
  }
}

function validate(payload, storeId) {
  if (payload.schema !== 'eh-firestore-private-v2') throw new Error('schema');
  if (payload.storeId !== storeId) throw new Error('storeId');
  const s = payload.settings;
  if (!s || typeof s !== 'object' || !s.settings || typeof s.settings !== 'object') throw new Error('settings ناقصة');
  if (!Number.isSafeInteger(s.invoiceSeq) || s.invoiceSeq < 1) throw new Error('invoiceSeq ناقص أو غير صالح');
  if (containsCost(s)) throw new Error('تكلفة داخل الإعدادات');
  if (Object.keys(payload.collections).length !== COLLECTIONS.length) throw new Error('مجموعة ناقصة');
  for (const name of COLLECTIONS) {
    const rows = payload.collections[name];
    if (!Array.isArray(rows)) throw new Error('مجموعة ناقصة: ' + name);
    const seen = new Set();
    for (const row of rows) {
      if (!row || !safeId(row.id) || !row.data || typeof row.data !== 'object' || seen.has(row.id)) throw new Error('مستند ناقص/مكرر في ' + name);
      seen.add(row.id);
      if (name === 'privateCosts' && !costValid(row)) throw new Error('أرشيف تكلفة غير صالح: ' + row.id);
      if ((name === 'items' || name === 'batches' || name === 'invoices') && containsCost(row.data)) throw new Error('تكلفة داخل مستند مشترك في ' + name);
    }
  }
  const lines = new Map(payload.collections.invoices.map(r => [r.id, r.data.lines]));
  for (const c of payload.collections.privateCosts) {
    if (c.data.source !== 'invoices') continue;
    const l = lines.get(c.data.id);
    if (!Array.isArray(l) || l.length !== c.data.unitCosts.length) throw new Error('أرشيف تكلفة فاتورة مش مطابق: ' + c.data.id);
  }
}

async function gzipBase64(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function gunzipBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

async function backupStore(storeId, env, token) {
  const sa = JSON.parse(env.FIREBASE_SA_JSON);
  const project = sa.project_id;
  const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
  const KEEP = Number(env.KEEP || 14);

  const readAll = async (path) => {
    const rows = []; let pageToken = '';
    do {
      const url = `${base}/${path}?pageSize=300${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
      const j = await (await fetch(url, { headers: H })).json();
      if (j.error) throw new Error(`${path}: ${j.error.message}`);
      for (const d of j.documents || []) rows.push({ id: d.name.split('/').pop(), data: doc(d.fields) });
      pageToken = j.nextPageToken || '';
    } while (pageToken);
    return rows;
  };

  const sj = await (await fetch(`${base}/stores/${storeId}/settings/main`, { headers: H })).json();
  if (sj.error) throw new Error(`${storeId}: settings/main — ${sj.error.message}`);
  const settings = doc(sj.fields);

  const cols = {};
  for (const name of COLLECTIONS) cols[name] = await readAll(`stores/${storeId}/${name}`);
  separateLegacyCosts(cols);

  const payload = { schema: 'eh-firestore-private-v2', storeId, settings, collections: cols };
  validate(payload, storeId);

  const raw = JSON.stringify(payload);
  const packed = await gzipBase64(raw);
  const parts = packed.match(/[\s\S]{1,150000}/gu) || [];
  const at = new Date().toISOString();
  const id = 'bk-' + crypto.randomUUID();
  const counts = Object.fromEntries(COLLECTIONS.map(n => [n === 'invoices' ? 'sales' : n, cols[n].length]));
  const meta = { kind: 'backup', id, at, by: 'السيرفر (نسخة ليلية)', reason: 'نسخة ليلية تلقائية',
    parts: parts.length, sizeBytes: raw.length, compressed: true, storedBytes: packed.length, counts, schema: 'eh-firestore-private-v2' };

  const enc = (v) => typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v }
    : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { integerValue: String(x) }])) } }
      : { stringValue: String(v) };

  for (let seq = 0; seq < parts.length; seq++) {
    const r = await fetch(`${base}/stores/${storeId}/settings/${id}-p${seq}`, { method: 'PATCH', headers: H,
      body: JSON.stringify({ fields: { kind: { stringValue: 'backupPart' }, backupId: { stringValue: id }, seq: { integerValue: String(seq) }, data: { stringValue: parts[seq] } } }) });
    const j = await r.json(); if (j.error) throw new Error(`write part ${seq}: ${j.error.message}`);
  }
  const mr = await fetch(`${base}/stores/${storeId}/settings/${id}`, { method: 'PATCH', headers: H,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, enc(v)])) }) });
  const mj = await mr.json(); if (mj.error) throw new Error('write meta: ' + mj.error.message);

  // تحقق: نقرا ونفك ونقارن
  const back = await (await fetch(`${base}/stores/${storeId}/settings/${id}`, { headers: H })).json();
  if (!back.fields || back.fields.compressed?.booleanValue !== true) throw new Error('النسخة مش مضغوطة زي المتوقع');
  const partData = [];
  for (let seq = 0; seq < parts.length; seq++) {
    const p = await (await fetch(`${base}/stores/${storeId}/settings/${id}-p${seq}`, { headers: H })).json();
    partData.push(p.fields?.data?.stringValue ?? '');
  }
  if (await gunzipBase64(partData.join('')) !== raw) throw new Error('النسخة مش مطابقة بعد القراءة');

  // آخر 14
  const list = await (await fetch(`${base}/stores/${storeId}/settings?pageSize=300`, { headers: H })).json();
  const metas = (list.documents || []).map(d => ({ id: d.name.split('/').pop(), f: d.fields || {} }))
    .filter(d => d.f.kind?.stringValue === 'backup')
    .map(d => ({ id: d.id, at: String(d.f.at?.stringValue ?? ''), parts: Number(d.f.parts?.integerValue ?? 0) }))
    .sort((a, b) => b.at.localeCompare(a.at));
  const doomed = metas.slice(KEEP);
  for (const m of doomed) {
    for (let seq = 0; seq < Math.min(m.parts, 400); seq++) await fetch(`${base}/stores/${storeId}/settings/${m.id}-p${seq}`, { method: 'DELETE', headers: H });
    await fetch(`${base}/stores/${storeId}/settings/${m.id}`, { method: 'DELETE', headers: H });
  }

  return { storeId, id, at, sizeBytes: raw.length, storedBytes: packed.length, parts: parts.length, pruned: doomed.length, kept: Math.min(metas.length, KEEP), counts };
}

async function run(env) {
  const sa = JSON.parse(env.FIREBASE_SA_JSON);
  const token = await accessToken(sa);
  const stores = String(env.BACKUP_STORES || 'eh-nour').split(',').map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const store of stores) out.push(await backupStore(store, env, token));
  return out;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env).then(r => console.log('backup ok', JSON.stringify(r)))
      .catch(e => console.error('backup failed', e.message)));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/run') return new Response('eh nightly backup worker', { status: 200 });
    const auth = request.headers.get('Authorization') || '';
    if (!env.BACKUP_TRIGGER_TOKEN || auth !== `Bearer ${env.BACKUP_TRIGGER_TOKEN}`) return new Response('unauthorized', { status: 401 });
    try {
      const out = await run(env);
      return new Response(JSON.stringify(out, null, 1), { headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  },
};
