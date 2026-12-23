import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, query, runTransaction, where, writeBatch, type Firestore } from 'firebase/firestore';
import type { AuditEntry, BackupMeta } from './models';

export const FIRESTORE_BACKUP_COLLECTIONS = ['items','batches','invoices','returns','purchases','suppliers',
  'supplierPayments','supplierReturns','customers','customerPayments','shifts','stocktakes','privateCosts','audit'] as const;
type Collection = typeof FIRESTORE_BACKUP_COLLECTIONS[number];
type RecordData = Record<string, unknown>;
type Row = { id:string; data:RecordData };
export type FirestoreBackup = { schema:'eh-firestore-private-v2'; storeId:string; settings:RecordData; collections: Record<Collection, Row[]> };
const COST_KEYS = new Set(['buyPrice','cost','unitCost','purchasePrice','unitCosts']);
function record(value: unknown): value is RecordData { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function containsCost(value:unknown): boolean {
  if (Array.isArray(value)) return value.some(containsCost);
  return record(value) && Object.entries(value).some(([key,data]) => COST_KEYS.has(key) || containsCost(data));
}
function safeId(id:unknown): id is string { return typeof id === 'string' && !!id && !id.includes('/') && id !== '.' && id !== '..'; }
function canonical(value:unknown):string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (record(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
function privateCostIsValid({id,data}: Row): boolean {
  const cost = (value:unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (data['source'] === 'items' || data['source'] === 'batches') return safeId(data['id']) && id === `${data['source']}:${data['id']}` && cost(data['buyPrice']);
  return data['source'] === 'invoices' && safeId(data['id']) && id === `invoices:${data['id']}` &&
    Array.isArray(data['unitCosts']) && data['unitCosts'].every(x => x === null || cost(x));
}
const LEGACY_COST_FIELDS = ['buyPrice','cost','unitCost','purchasePrice'];

/** بيطلّع حقول التكلفة القديمة من مستند ويحتفظ بقيمتها */
function takeCost(data:RecordData):{ clean:RecordData; found:Record<string, number> } {
  const clean:RecordData = { ...data };
  const found:Record<string, number> = {};
  for (const key of LEGACY_COST_FIELDS) {
    const value = clean[key];
    if (typeof value === 'number' && Number.isFinite(value)) { found[key] = value; delete clean[key]; }
  }
  return { clean, found };
}

/**
 * المستندات الحيّة لسه شايلة حقول التكلفة القديمة (buyPrice وغيره). بدل ما نرفض النسخة،
 * بننقل القيم لأرشيف التكلفة (privateCosts) ونشيلها من المستند المشترك — فمفيش قيمة بتضيع.
 */
export function separateLegacyCosts(collections:Record<string, Row[]>):void {
  const archive = collections['privateCosts'] as Row[];
  const byId = new Map(archive.map(row => [row.id, row]));
  const archiveOne = (source:'items'|'batches', row:Row) => {
    const { clean, found } = takeCost(row.data);
    row.data = clean;
    if (typeof found['buyPrice'] !== 'number') return;
    const id = `${source}:${row.id}`;
    if (!byId.has(id)) {
      const created:Row = { id, data:{ source, id:row.id, buyPrice:found['buyPrice'] } };
      archive.push(created); byId.set(id, created);
    }
  };
  for (const row of collections['items'] as Row[]) archiveOne('items', row);
  for (const row of collections['batches'] as Row[]) archiveOne('batches', row);
  for (const row of collections['invoices'] as Row[]) {
    const lines = row.data['lines'];
    if (!Array.isArray(lines)) continue;
    const id = `invoices:${row.id}`;
    const existing = byId.get(id);
    if (existing && Array.isArray(existing.data['unitCosts'])) {
      row.data['lines'] = lines.map(line => record(line) ? takeCost(line).clean : line);
      continue;
    }
    const unitCosts:Array<number|null> = [];
    row.data['lines'] = lines.map(line => {
      if (!record(line)) { unitCosts.push(null); return line; }
      const { clean, found } = takeCost(line);
      const unit = found['unitCost'] ?? found['cost'] ?? found['buyPrice'];
      unitCosts.push(typeof unit === 'number' ? unit : null);
      return clean;
    });
    if (unitCosts.some(value => value !== null)) {
      const data = { source:'invoices', id:row.id, unitCosts };
      if (existing) existing.data = data;
      else { const created:Row = { id, data }; archive.push(created); byId.set(id, created); }
    }
  }
}

export function parseFirestoreBackup(raw:string, storeId:string):FirestoreBackup {
  let p:unknown;
  try { p=JSON.parse(raw); } catch { throw new Error('النسخة الاحتياطية غير صالحة. الأصل محفوظ زي ما هو.'); }
  if (!record(p) || p['schema'] !== 'eh-firestore-private-v2') {
    throw new Error('النسخة أقدم من فصل التكلفة أو تنسيقها غير مدعوم. النسخة الأصلية محفوظة، والاستعادة متوقفة من غير كتابة.');
  }
  const collections=p['collections']; const settings=p['settings'];
  if (p['storeId'] !== storeId || !record(collections) || !record(settings) || containsCost(settings) || !record(settings['settings']) ||
      !Number.isSafeInteger(settings['invoiceSeq']) || (settings['invoiceSeq'] as number) < 1 ||
      Object.keys(collections).length !== FIRESTORE_BACKUP_COLLECTIONS.length) throw new Error('النسخة ناقصة أو تخص صيدلية تانية.');
  for (const name of FIRESTORE_BACKUP_COLLECTIONS) {
    const rows=collections[name]; const seen=new Set<string>();
    if (!Array.isArray(rows)) throw new Error('فيه مجموعة ناقصة في النسخة.');
    for(const row of rows) {
      if (!record(row) || !safeId(row['id']) || !record(row['data']) || seen.has(row['id'])) throw new Error('فيه مستند ناقص أو متكرر في النسخة.');
      seen.add(row['id']);
      if (name === 'privateCosts' && !privateCostIsValid(row as Row)) throw new Error('أرشيف التكلفة في النسخة غير صالح.');
      if ((name === 'items' || name === 'batches' || name === 'invoices') && containsCost(row['data'])) {
        throw new Error('فيه تكلفة داخل مستند مشترك. الاستعادة متوقفة من غير كتابة.');
      }
    }
  }
  const backup = p as unknown as FirestoreBackup;
  const invoiceLines = new Map(backup.collections.invoices.map(r=>[r.id,r.data['lines']]));
  for (const cost of backup.collections.privateCosts) {
    if (cost.data['source'] !== 'invoices') continue;
    const lines = invoiceLines.get(cost.data['id'] as string);
    if (!Array.isArray(lines) || lines.length !== (cost.data['unitCosts'] as unknown[]).length) throw new Error('أرشيف تكلفة فاتورة مش مطابق للفاتورة.');
  }
  return backup;
}

/** المستند بشكل "المشترك" اللي بيتقارن بيه: من غير حقول التكلفة القديمة، زي ما بيتقرأ */
function sharedShape(path:string, data:RecordData):string {
  const parts = path.split('/');
  const name = parts[parts.length - 2] ?? '';
  const id = parts[parts.length - 1] ?? '';
  if (name === 'items' || name === 'batches') return canonical(takeCost(data).clean);
  if (name === 'invoices') {
    const row:Row = { id, data: { ...data } };
    separateLegacyCosts({ invoices: [row], items: [], batches: [], privateCosts: [] });
    return canonical(row.data);
  }
  return canonical(data);
}

function restorableState(backup:FirestoreBackup):string {
  const { audit, ...collections } = backup.collections;
  // الترتيب مش مهم — بنقارن نفس المستندات بغض النظر عن ترتيب قراءتها
  const sorted = Object.fromEntries(Object.entries(collections).map(([name, rows]) =>
    [name, [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)]));
  return canonical({ ...backup, collections: sorted });
}

/** بيقول إيه اللي اختلف بالظبط — للتشخيص ورسالة واضحة للمستخدم */
function restorableDiff(a:FirestoreBackup, b:FirestoreBackup):string {
  if (canonical(a.settings) !== canonical(b.settings)) return 'settings';
  for (const name of FIRESTORE_BACKUP_COLLECTIONS) {
    if (name === 'audit') continue;
    if (canonical(a.collections[name]) === canonical(b.collections[name])) continue;
    const aIds = new Set(a.collections[name].map(r => r.id));
    const bIds = new Set(b.collections[name].map(r => r.id));
    const onlyNow = [...aIds].filter(id => !bIds.has(id)).slice(0, 3);
    const onlyBefore = [...bIds].filter(id => !aIds.has(id)).slice(0, 3);
    return `${name} (الآن ${a.collections[name].length} / قبل ${b.collections[name].length}${onlyNow.length ? ', جديد: ' + onlyNow.join(',') : ''}${onlyBefore.length ? ', اختفى: ' + onlyBefore.join(',') : ''})`;
  }
  return 'ترتيب المستندات';
}

/** آخر عدد نسخ بنحتفظ بيه على السيرفر */
export const KEEP_BACKUPS = 14;

/** ضغط gzip → base64 (المتصفح فيه CompressionStream، مفيش مكتبات) */
async function gzipBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function gunzipBase64(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

export class FirestoreBackupStore {
  constructor(private readonly db:Firestore, private readonly storeId:string) {}
  async read():Promise<FirestoreBackup> {
    const store=doc(this.db,'stores',this.storeId);
    const [settings,...snaps]=await Promise.all([getDocFromServer(doc(store,'settings','main')),
      ...FIRESTORE_BACKUP_COLLECTIONS.map(name=>getDocsFromServer(collection(store,name)))]);
    if (!settings.exists()) throw new Error('إعدادات الصيدلية مش موجودة على السيرفر.');
    const collections=Object.fromEntries(snaps.map((snap,index)=>[FIRESTORE_BACKUP_COLLECTIONS[index],snap.docs.map(x=>({id:x.id,data:x.data()}))]));
    // المستندات المشتركة لسه فيها تكلفة قديمة؟ بننقلها للأرشيف قبل التحقق — النسخة تتحفظ كاملة مش تترفض
    separateLegacyCosts(collections as Record<string, Row[]>);
    return parseFirestoreBackup(JSON.stringify({schema:'eh-firestore-private-v2',storeId:this.storeId,settings:settings.data(),collections}),this.storeId);
  }
  async readPayload(id:string):Promise<string> {
    if (!safeId(id)) throw new Error('رقم النسخة غير صالح.');
    const store=doc(this.db,'stores',this.storeId);
    const meta=(await getDocFromServer(doc(store,'settings',id))).data();
    if (meta?.['kind'] !== 'backup' || !Number.isSafeInteger(meta['parts']) || meta['parts'] < 1 || meta['parts'] > 400) {
      throw new Error('بيانات النسخة مش موجودة أو ناقصة.');
    }
    const parts=await Promise.all(Array.from({length:meta['parts']},(_,seq)=>getDocFromServer(doc(store,'settings',`${id}-p${seq}`))));
    const raw=parts.map((p,seq)=>{
      const row=p.data();
      if (row?.['kind'] !== 'backupPart' || row['backupId'] !== id || row['seq'] !== seq || typeof row['data'] !== 'string') {
        throw new Error('جزء من النسخة ناقص أو غير صالح.');
      }
      return row['data'];
    }).join('');
    const raw2 = meta['compressed'] === true ? await gunzipBase64(raw) : raw;
    if (typeof meta['sizeBytes'] === 'number' && raw2.length !== meta['sizeBytes']) throw new Error('حجم النسخة مش مطابق للأجزاء المحفوظة.');
    return raw2;
  }
  async save(backup:FirestoreBackup,userName:string,userId:string,reason:string):Promise<BackupMeta> {
    const raw=JSON.stringify(backup); const store=doc(this.db,'stores',this.storeId);
    const at=new Date().toISOString(); const id='bk-' + crypto.randomUUID();
    // مضغوطة: نفس البيانات بنسبة أصغر، والاستعادة بتفك الضغط الأول
    const packed=await gzipBase64(raw);
    const parts=packed.match(/[\s\S]{1,150000}/gu) ?? [];
    if (new TextEncoder().encode(raw).length > 6_000_000 || parts.length > 50) throw new Error('النسخة أكبر من حد الكتابة الآمنة مرة واحدة. محتاجة إجراء صيانة منفصل.');
    const counts=Object.fromEntries(FIRESTORE_BACKUP_COLLECTIONS.map(name=>[name==='invoices'?'sales':name,backup.collections[name].length]));
    const meta:BackupMeta={id,at,by:userName,userId,reason,parts:parts.length,sizeBytes:raw.length,compressed:true,storedBytes:packed.length,counts};
    const batch=writeBatch(this.db);
    for(const [seq,data] of parts.entries()) batch.set(doc(store,'settings',`${id}-p${seq}`),{kind:'backupPart',backupId:id,seq,data});
    batch.set(doc(store,'settings',id),{...meta,kind:'backup'});
    await batch.commit();
    if (await this.readPayload(id)!==raw) throw new Error('مقدرتش أأكد محتوى النسخة بعد الحفظ.');
    await this.prune(KEEP_BACKUPS);
    return meta;
  }
  /** بيسيب آخر keep نسخة على السيرفر ويمسح الأقدم (الميتا + الأجزاء) */
  async prune(keep = KEEP_BACKUPS): Promise<number> {
    const store = doc(this.db, 'stores', this.storeId);
    const snap = await getDocsFromServer(query(collection(store, 'settings'), where('kind', '==', 'backup')));
    const metas = snap.docs
      .map(d => ({ id: d.id, at: String((d.data() as { at?: string }).at ?? ''), parts: Number((d.data() as { parts?: number }).parts ?? 0) }))
      .sort((a, b) => b.at.localeCompare(a.at));
    const doomed = metas.slice(keep);
    for (const meta of doomed) {
      for (let seq = 0; seq < Math.min(meta.parts, 400); seq++) {
        await deleteDoc(doc(store, 'settings', `${meta.id}-p${seq}`));
      }
      await deleteDoc(doc(store, 'settings', meta.id));
    }
    return doomed.length;
  }

  preview(target:FirestoreBackup,current:FirestoreBackup):number {
    let changed=canonical(target.settings)===canonical(current.settings)?0:1;
    for(const name of FIRESTORE_BACKUP_COLLECTIONS) {
      if (name === 'audit') continue; // Carried for backup, never rewound or erased.
      const atTarget=new Map(target.collections[name].map(r=>[r.id,r.data]));
      const now=new Map(current.collections[name].map(r=>[r.id,r.data]));
      const newer=Array.from(now.keys()).filter(id=>!atTarget.has(id));
      if(newer.length) {
        throw new Error(`فيه ${newer.length} سجل جديد في «${name}» مش موجود في النسخة. الاستعادة المباشرة مش هتمسحها؛ محتاجة مراجعة منفصلة.`);
      }
      for(const [id,data] of atTarget) if(!now.has(id) || canonical(data)!==canonical(now.get(id))) changed++;
    }
    if(changed>399 || new TextEncoder().encode(JSON.stringify(target)).length>6_000_000) {
      throw new Error('الاستعادة أكبر من حد الكتابة الآمنة مرة واحدة. محتاجة إجراء صيانة منفصل.');
    }
    return changed;
  }
  async apply(target:FirestoreBackup,before:FirestoreBackup,audit:AuditEntry):Promise<void> {
    this.preview(target,before);
    const store=doc(this.db,'stores',this.storeId);
    const nowState = await this.read();
    if (restorableState(nowState)!==restorableState(before)) {
      throw new Error('بيانات الصيدلية اتغيرت بعد المراجعة (' + restorableDiff(nowState, before) + '). ابدأ الاستعادة من جديد.');
    }
    const changes: Array<{ref: ReturnType<typeof doc>; data:RecordData; prior:RecordData|undefined}> = [];
    for(const name of FIRESTORE_BACKUP_COLLECTIONS) {
      if (name === 'audit') continue;
      const now=new Map(before.collections[name].map(r=>[r.id,r.data]));
      for (const row of target.collections[name]) {
        const prior=now.get(row.id);
        if (!prior || canonical(row.data)!==canonical(prior)) changes.push({ref:doc(store,name,row.id),data:row.data,prior});
      }
    }
    if(canonical(target.settings)!==canonical(before.settings)) changes.push({ref:doc(store,'settings','main'),data:target.settings,prior:before.settings});
    await runTransaction(this.db, async tx=>{
      const reads = await Promise.all(changes.map(c=>tx.get(c.ref)));
      const mismatch = reads.findIndex((snapshot,i)=>
        sharedShape(changes[i].ref.path, (snapshot.data() ?? {}) as RecordData) !== sharedShape(changes[i].ref.path, changes[i].prior ?? {}));
      if (mismatch >= 0) {
        throw new Error('بيانات الصيدلية اتغيرت بعد المراجعة (' + changes[mismatch].ref.path + '). ابدأ الاستعادة من جديد.');
      }
      for (const {ref,data} of changes) tx.set(ref,data);
      tx.set(doc(store,'audit',audit.id),JSON.parse(JSON.stringify(audit)));
    });
    if(restorableState(await this.read())!==restorableState(target)) throw new Error('الكتابة تمت، لكن مطابقة الأرصدة والفواتير بعد الاستعادة ما اتأكدتش. راجع نسخة ما قبل الاستعادة.');
  }
}
