import {parseGs1, type Gs1Code} from './datamatrix';
import type {Item} from './models';

type Searchable = Pick<Item,'id'|'tradeName'|'scientificName'|'barcode'|'active'>;

function latinDigits(value:string):string {
  return value.replace(/[٠-٩۰-۹]/g,d=>String((d.charCodeAt(0)-(d.charCodeAt(0)>=0x6f0?0x6f0:0x660))));
}
function nameKey(text:unknown):string {
  return latinDigits(String(text??'')).trim().toLowerCase().replace(/[\u064b-\u065f\u0670ـ]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/\s+/g,' ');
}
function gtinKey(value:string):string|null {
  const digits=latinDigits(value.trim());
  return /^\d{8}$|^\d{12,14}$/.test(digits)?digits.replace(/^0+/,''):null;
}

export function findReceivingItems<T extends Searchable>(source:readonly T[],value:string,camera=false):{
  items:T[]; exactBarcode:boolean; gs1:Gs1Code|null;
} {
  const q=latinDigits(value.trim()).replace(/^\]d2/i,'');
  if(!q) return {items:[],exactBarcode:false,gs1:null};
  const active=source.filter(i=>i.active);
  const exact=(i:T)=> {const barcode=latinDigits(String(i.barcode??'').trim());const expected=gtinKey(q);return barcode===q||!!expected&&gtinKey(barcode)===expected;};
  const exactHits=active.filter(exact);
  if(exactHits.length) return {items:exactHits,exactBarcode:true,gs1:null};
  // For this screen, do not treat an arbitrary suffix as the same package.
  const gs1=/^(?:\(01\)|01)\d{14}/.test(q)?parseGs1(q):null;
  if(gs1?.gtin) {
    const wanted=gtinKey(gs1.gtin);
    return {items:wanted?active.filter(i=>gtinKey(String(i.barcode??''))===wanted):[],exactBarcode:true,gs1};
  }
  if(camera) return {items:[],exactBarcode:true,gs1:null};
  const search=nameKey(q);
  if(!search) return {items:[],exactBarcode:false,gs1:null};
  const candidates=active.map(item=>{
    const name=nameKey(item.tradeName), scientific=nameKey(item.scientificName);
    const score=name===search?0:name.startsWith(search)?1:name.includes(search)?2:scientific.includes(search)||
      latinDigits(String(item.barcode??'')).includes(q)?3:4;
    return {item,score};
  }).filter(x=>x.score<4).sort((a,b)=>a.score-b.score||a.item.tradeName.localeCompare(b.item.tradeName,'ar'));
  return {items:candidates.map(x=>x.item),exactBarcode:false,gs1:null};
}
