import { describe,expect,it } from 'vitest';
import {findReceivingItems} from './receive-search';
const items=[
  {id:'a',tradeName:'دواء إكسترا 500',scientificName:'خامة أولى',barcode:'5901234123457',active:true},
  {id:'b',tradeName:'دواء اكسترا 250',scientificName:'خامة ثانية',barcode:'5901234123464',active:true},
  {id:'c',tradeName:'دواء اكسترا 750',scientificName:'خامة أولى',barcode:'5901234123471',active:false},
];
describe('receiving lookup only',()=>{
  it('returns similar active names without treating text as a unique barcode',()=>{
    const result=findReceivingItems(items,'دَوَاء اكسترا');
    expect(result.items.map(x=>x.id).sort()).toEqual(['a','b']);
    expect(result.exactBarcode).toBe(false);
    expect(findReceivingItems(items,'خامة أولى').items.map(x=>x.id)).toEqual(['a']);
  });
  it('recognizes exact Arabic-digit barcode but keeps duplicate exact codes ambiguous',()=>{
    const result=findReceivingItems(items,'٥٩٠١٢٣٤١٢٣٤٥٧');
    expect(result.items.map(x=>x.id)).toEqual(['a']);
    expect(result.exactBarcode).toBe(true);
    expect(findReceivingItems([...items,{...items[1],id:'d',barcode:items[0].barcode}],items[0].barcode,true).items.length).toBe(2);
  });
  it('matches the full GTIN without choosing a different package that shares a suffix',()=>{
    const result=findReceivingItems(items,'(01)05901234123457(17)281130(10)LOT-7',true);
    expect(result.items.map(x=>x.id)).toEqual(['a']);
    expect(result.gs1?.expiryAi17).toBe('2028-11-30');
    expect(findReceivingItems(items,'(01)15901234123457(17)281130',true).items).toEqual([]);
  });
  it('never treats best-before as expiry and never uses a camera name as an item',()=>{
    const result=findReceivingItems(items,']d2(01)05901234123457(15)281130',true);
    expect(result.items.map(x=>x.id)).toEqual(['a']);
    expect(result.gs1?.expiryAi17).toBe('');
    expect(findReceivingItems(items,'دواء',true).items).toEqual([]);
  });
});
