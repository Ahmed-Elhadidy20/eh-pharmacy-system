// Pure rehearsal only. No caller writes product, batch, invoice, or return records.
export type SaleUnit = 'box'|'strip'|'tablet';
export interface TabletPack {
  stripsPerBox:number;
  tabletsPerStrip:number;
}
export interface ExactStock {
  /** Legacy inventory basis, unchanged: whole strips. */
  strips:number;
  /** Canonical remainder. Never encoded as an approximate fraction of a strip. */
  tabletRemainder:number;
}
export type AtomAllocation = { batchId:string; tablets:number };
export interface FrozenTabletLine {
  lineId:string;
  itemId:string;
  unit:SaleUnit;
  qty:number;
  unitPriceCents:number;
  netCents:number;
  tabletsPerStrip:number;
  tabletsPerSoldUnit:number;
  allocations:AtomAllocation[];
}
function integer(n:number, minimum=0):number {
  if(!Number.isSafeInteger(n)||n<minimum) throw new Error('العدد مش صالح للتحويل الدقيق.');
  return n;
}
function validPack(p:TabletPack):void {
  integer(p.stripsPerBox,1);
  integer(p.tabletsPerStrip,1);
}
const labels:Record<SaleUnit,string>={box:'علبة',strip:'شريط',tablet:'قرص'};

/** Definite physical stock under an explicitly entered packaging basis. */
export function stockTablets(balance:ExactStock,p:TabletPack):number {
  validPack(p);
  const rem=integer(balance.tabletRemainder);
  if(rem>=p.tabletsPerStrip) throw new Error('باقي الأقراص لازم يكون أقل من الشريط.');
  return integer(integer(balance.strips)*p.tabletsPerStrip+rem);
}
export function splitTablets(atoms:number,p:TabletPack):ExactStock {
  validPack(p);
  integer(atoms);
  return {strips:Math.floor(atoms/p.tabletsPerStrip),tabletRemainder:atoms%p.tabletsPerStrip};
}

/** Existing balances are only interpreted for this rehearsal. No approximate conversion. */
export function readLegacyStripBalance(qty:number,p:TabletPack):ExactStock {
  validPack(p);
  const atoms=qty*p.tabletsPerStrip;
  if(!Number.isSafeInteger(atoms) || atoms<0) throw new Error('الرصيد القديم لا يطابق عدد أقراص صحيح. راجع العبوة والرصيد؛ مفيش تقريب.');
  return splitTablets(atoms,p);
}

export function tabletsPerUnit(p:TabletPack,unit:SaleUnit):number {
  validPack(p);
  return unit==='tablet'?1:unit==='strip'?p.tabletsPerStrip:integer(p.stripsPerBox*p.tabletsPerStrip,1);
}
function knownUnitLabel(unit:SaleUnit):string { return labels[unit]; }

/** Strip price as the customer sees it today: box price divided by strips per box. */
export function stripPriceCents(p:TabletPack,boxCents:number):number {
  validPack(p);
  integer(boxCents);
  return proratedCents(boxCents,p.stripsPerBox,1);
}

/**
 * Tablet price is derived, never entered: the strip price divided by tablets per strip.
 * Rounding is half-up to the nearest piaster, applied to the strip price the customer
 * already pays, so a strip and its tablets stay consistent. A tablet never costs 0.
 */
export function tabletPriceCents(p:TabletPack,boxCents:number):number {
  return Math.max(1,proratedCents(stripPriceCents(p,boxCents),p.tabletsPerStrip,1));
}

export function unitPriceCents(p:TabletPack,boxCents:number,unit:SaleUnit):number {
  validPack(p);
  integer(boxCents);
  if(unit==='box') return boxCents;
  if(unit==='strip') return stripPriceCents(p,boxCents);
  return tabletPriceCents(p,boxCents);
}

export function displayCount(balance:ExactStock,p:TabletPack):string {
  const atoms=stockTablets(balance,p), box=tabletsPerUnit(p,'box');
  const segments:Array<[number,SaleUnit]>=[[Math.floor(atoms/box),'box'],[Math.floor((atoms%box)/p.tabletsPerStrip),'strip'],[atoms%p.tabletsPerStrip,'tablet']];
  return segments.filter(([qty])=>qty>0).map(([qty,unit])=>`${qty} ${knownUnitLabel(unit)}`).join(' + ')||'0 قرص';
}

type BatchStock = { id:string; balance:ExactStock };

/** Input order is the already-approved allocation order. This does not adjudicate expiry. */
export function allocateTabletSale(p:TabletPack,quantity:number,unit:SaleUnit,batches:readonly BatchStock[]):{balances:BatchStock[];allocations:AtomAllocation[]} {
  let need=integer(integer(quantity,1)*tabletsPerUnit(p,unit),1);
  const allocations:AtomAllocation[]=[];
  const balances=batches.map(b=>{
    const stock=stockTablets(b.balance,p),take=Math.min(stock,need);
    if(take>0) allocations.push({batchId:b.id,tablets:take});
    need-=take;
    return {id:b.id,balance:splitTablets(stock-take,p)};
  });
  if(need) throw new Error('المخزون المسموح للبيع لا يكفي.');
  return {balances,allocations};
}

export function freezeTabletLine(
  p:TabletPack,attrs:{lineId:string;itemId:string;unit:SaleUnit;qty:number;boxPriceCents:number;netCents:number},
  allocations:readonly AtomAllocation[],
):FrozenTabletLine {
  const pack=tabletsPerUnit(p,attrs.unit);
  const qty=integer(attrs.qty,1), net=integer(attrs.netCents);
  const unitPrice=unitPriceCents(p,attrs.boxPriceCents,attrs.unit);
  if(!attrs.lineId||!attrs.itemId||net>integer(unitPrice*qty)||
    allocations.reduce((sum,a)=>integer(sum+integer(a.tablets,1)),0)!==integer(pack*qty) || allocations.some(x=>!x.batchId)) {
    throw new Error('سطر البيع غير متطابق مع توزيعه.');
  }
  return {lineId:attrs.lineId,itemId:attrs.itemId,unit:attrs.unit,qty,unitPriceCents:unitPrice,netCents:net,
    tabletsPerStrip:p.tabletsPerStrip,tabletsPerSoldUnit:pack,allocations:allocations.map(a=>({...a}))};
}
function proratedCents(net:number,qty:number,count:number):number {
  integer(net);integer(qty,1);integer(count);
  const q=BigInt(qty), a=BigInt(net)*BigInt(count);
  return integer(Number((a*2n+q)/(q*2n)));
}

/** Restore only originally allocated stock. Missing batch handling remains outside this unit adapter. */
export function planTabletReturn(line:FrozenTabletLine,alreadyReturned:number,quantity:number):{refundCents:number;allocations:AtomAllocation[]} {
  const returned=integer(alreadyReturned), count=integer(quantity,1);
  if(returned+count>line.qty) throw new Error('كمية المرتجع أكبر من السطر الأصلي.');
  let skip=integer(returned*line.tabletsPerSoldUnit),left=integer(count*line.tabletsPerSoldUnit,1);
  const allocations:AtomAllocation[]=[];
  for(const a of line.allocations){
    const ignored=Math.min(skip,a.tablets);skip-=ignored;
    const take=Math.min(a.tablets-ignored,left);left-=take;
    if(take>0) allocations.push({batchId:a.batchId,tablets:take});
  }
  if(skip||left) throw new Error('توزيع السطر الأصلي غير كامل. محتاج مراجعة.');
  return {refundCents:proratedCents(line.netCents,line.qty,returned+count)-proratedCents(line.netCents,line.qty,returned),allocations};
}

export function applyTabletReturn(p:TabletPack,sale:FrozenTabletLine,alreadyReturned:number,quantity:number,batches:readonly BatchStock[]):BatchStock[] {
  if(p.tabletsPerStrip!==sale.tabletsPerStrip) throw new Error('وحدة الدفعة اتغيرت بعد البيع. محتاج مراجعة.');
  const { allocations }=planTabletReturn(sale,alreadyReturned,quantity);
  const map=new Map<string,number>();
  for(const a of allocations) map.set(a.batchId,integer((map.get(a.batchId)??0)+integer(a.tablets,1)));
  if([...map.keys()].some(id=>!batches.some(b=>b.id===id))) throw new Error('لا يمكن حساب الرصيد: دفعة من التوزيع الأصلي غير موجودة.');
  return batches.map(b=>({id:b.id,balance:splitTablets(integer(stockTablets(b.balance,p)+(map.get(b.id)??0)),p)}));
}

/** Interpret archived stock from recorded quantities, not today's boxes-per-strip setting. */
export function historicalAllocation(
  source:{ readonly qty:number; readonly stockUnits?:number; readonly allocs?:ReadonlyArray<{readonly batchId:string;readonly qty:number}> },
  verifiedOriginalTabletsPerStrip:number,
):{tabletsPerSoldUnit:number;allocations:AtomAllocation[]} {
  const qty=integer(source.qty,1), basis=integer(verifiedOriginalTabletsPerStrip,1);
  if(!source.allocs?.length) throw new Error('الفاتورة القديمة ما فيهاش توزيع مؤكد على الدفعات.');
  const allocations=source.allocs.map(a=>({batchId:a.batchId,tablets:integer(a.qty*basis,1)}));
  const total=allocations.reduce((n,a)=>integer(n+a.tablets),0);
  if(allocations.some(a=>!a.batchId) || (source.stockUnits!==undefined && source.stockUnits*basis!==total) || total%qty!==0) {
    throw new Error('تحويل الفاتورة القديمة غير متطابق مع الرصيد المسجل.');
  }
  return {tabletsPerSoldUnit:integer(total/qty,1),allocations};
}

export function unambiguousOldReturnLine(matches:readonly {lineId:string;itemId:string}[],itemId:string):string {
  const candidates=matches.filter(line=>line.itemId===itemId);
  if(candidates.length!==1) throw new Error('المرتجع القديم لا يحدد سطرًا واحدًا. محتاج مراجعة من غير تخمين الوحدة.');
  return candidates[0].lineId;
}

export function availableUnitQuantities(balance:ExactStock,pack:TabletPack):Record<SaleUnit,number> {
  const exact=stockTablets(balance,pack);
  return {box:Math.floor(exact/tabletsPerUnit(pack,'box')),strip:Math.floor(exact/pack.tabletsPerStrip),tablet:exact};
}

type LegacyBasisInput = {
  legacyBasis:'strip'|'unverified';
  existingStripsPerBox:number;
  unsettledSales:'none'|'present'|'unverified';
  batches:ReadonlyArray<{readonly id:string;readonly qty:number}>;
};

/** Read-only preview. A successful count calculation never enables tablet sales or sets a price. */
export function previewLegacyTabletCounts(input:LegacyBasisInput,pack:TabletPack):{
  countReady:boolean; reasons:string[]; batches:Array<{id:string;legacyQty:number;balance:ExactStock;tablets:number}>;
  totalTablets:number|null;
} {
  validPack(pack);
  const reasons:string[]=[];
  if(input.legacyBasis!=='strip') reasons.push('وحدة الرصيد القديمة غير مؤكدة على إنها شريط.');
  if(input.existingStripsPerBox!==pack.stripsPerBox) reasons.push('عدد الشرائط في العلبة مختلف عن العدد المسجل.');
  if(input.unsettledSales!=='none') reasons.push('لازم نطابق كل الفواتير المعلقة قبل التحويل.');
  if(reasons.length) return {countReady:false,reasons,batches:[],totalTablets:null};
  const batches:Array<{id:string;legacyQty:number;balance:ExactStock;tablets:number}>=[];
  const ids=new Set<string>();
  for(const b of input.batches){
    if(!b.id||ids.has(b.id)) {reasons.push('فيه دفعة ناقصة أو مكررة.');continue;}
    ids.add(b.id);
    try {const balance=readLegacyStripBalance(b.qty,pack);batches.push({id:b.id,legacyQty:b.qty,balance,tablets:stockTablets(balance,pack)});}
    catch {reasons.push(`رصيد الدفعة ${b.id} لا يطابق عدد أقراص صحيح.`);}
  }
  return {countReady:!reasons.length,reasons,batches,totalTablets:reasons.length?null:batches.reduce((n,b)=>integer(n+b.tablets),0)};
}
