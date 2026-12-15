import { describe, expect, it } from 'vitest';
import { allocateTabletSale, applyTabletReturn, displayCount, freezeTabletLine, historicalAllocation,
  planTabletReturn, readLegacyStripBalance, splitTablets, stockTablets, unambiguousOldReturnLine,
  stripPriceCents, tabletPriceCents, unitPriceCents, previewLegacyTabletCounts, availableUnitQuantities, type TabletPack } from './tablet-rehearsal';

const config:TabletPack={stripsPerBox:3,tabletsPerStrip:7};
const original=[{id:'a',balance:{strips:1,tabletRemainder:1}},{id:'b',balance:{strips:4,tabletRemainder:0}}];
const freeze=(qty:number,netCents:number,allocations:{batchId:string;tablets:number}[])=>freezeTabletLine(config,
  {lineId:'pos-1',itemId:'fixture',unit:'tablet',qty,boxPriceCents:10000,netCents},allocations);
const total=(rows:typeof original)=>rows.reduce((n,x)=>n+stockTablets(x.balance,config),0);

describe('isolated tablet unit rehearsal',()=>{
  it('leaves legacy strip quantity and box/strip price untouched and derives the tablet price from the strip',()=>{
    const old=Object.freeze({qty:5,unit:'شريط',sellPriceCents:10000});
    const props=readLegacyStripBalance(old.qty,config);
    expect(props).toEqual({strips:5,tabletRemainder:0});
    expect(displayCount(props,config)).toBe('1 علبة + 2 شريط');
    expect(stockTablets(props,config)).toBe(35);
    expect(unitPriceCents(config,old.sellPriceCents,'box')).toBe(10000);
    expect(unitPriceCents(config,old.sellPriceCents,'strip')).toBe(3333);
    expect(stripPriceCents(config,old.sellPriceCents)).toBe(3333);
    expect(tabletPriceCents(config,old.sellPriceCents)).toBe(476);
    expect(unitPriceCents(config,old.sellPriceCents,'tablet')).toBe(476);
    expect(old).toEqual({qty:5,unit:'شريط',sellPriceCents:10000});
  });
  it('requires exact pack sizes and refuses fractional legacy stock which cannot be represented',()=>{
    expect(()=>readLegacyStripBalance(0.2,config)).toThrow();
    expect(()=>unitPriceCents({...config,tabletsPerStrip:7.5},10000,'tablet')).toThrow();
    expect(()=>tabletPriceCents({...config,stripsPerBox:0},10000)).toThrow();
    expect(splitTablets(36,config)).toEqual({strips:5,tabletRemainder:1});
  });
  it('deducts exact integer tablets while selling a whole box or strip with the same prior meanings',()=>{
    const box=allocateTabletSale(config,1,'box',original);
    expect(total(box.balances)).toBe(15);
    const strip=allocateTabletSale(config,1,'strip',box.balances);
    expect(total(strip.balances)).toBe(8);
    const tablets=allocateTabletSale(config,2,'tablet',strip.balances);
    expect(total(tablets.balances)).toBe(6);
    expect(displayCount(tablets.balances[1].balance,config)).toBe('6 قرص');
    expect(total(original)).toBe(36);
  });
  it('returns part of a mixed-batch tablet sale to its original batches without rounding stock',()=>{
    const s=allocateTabletSale(config,10,'tablet',original), line=freeze(10,4760,s.allocations);
    expect(s.allocations).toEqual([{batchId:'a',tablets:8},{batchId:'b',tablets:2}]);
    const r1=planTabletReturn(line,0,6), r2=planTabletReturn(line,6,4);
    expect(r1.allocations).toEqual([{batchId:'a',tablets:6}]);
    expect(r2.allocations).toEqual([{batchId:'a',tablets:2},{batchId:'b',tablets:2}]);
    expect(r1.refundCents+r2.refundCents).toBe(4760);
    const part=applyTabletReturn(config,line,0,6,s.balances);
    expect(total(part)).toBe(32);
    expect(applyTabletReturn(config,line,6,4,part)).toEqual(original);
    expect(()=>planTabletReturn(line,9,2)).toThrow();
    expect(()=>applyTabletReturn(config,line,0,6,[part[1]])).toThrow();
  });
  it('does not recompute a historical pack from the current pack size, or alter history',()=>{
    const old=Object.freeze({qty:2,stockUnits:8,price:91,unitLabel:'علبة',allocs:Object.freeze([Object.freeze({batchId:'old',qty:8})])});
    expect(historicalAllocation(old,7)).toEqual({tabletsPerSoldUnit:28,allocations:[{batchId:'old',tablets:56}]});
    expect(old).toEqual({qty:2,stockUnits:8,price:91,unitLabel:'علبة',allocs:[{batchId:'old',qty:8}]});
    expect(()=>historicalAllocation({qty:2,stockUnits:8},7)).toThrow();
    expect(()=>historicalAllocation({...old,stockUnits:6},7)).toThrow();
  });
  it('does not treat an older item-level return as one particular mixed-unit sale line',()=>{
    const lines=[{itemId:'i',lineId:'line-box'},{itemId:'i',lineId:'line-strip'},{itemId:'j',lineId:'line-tablet'}];
    expect(unambiguousOldReturnLine(lines,'j')).toBe('line-tablet');
    expect(()=>unambiguousOldReturnLine(lines,'i')).toThrow();
  });
  it('rejects returning after the stock basis has changed until it is reconciled',()=>{
    const s=allocateTabletSale(config,1,'tablet',original), line=freeze(1,476,s.allocations);
    expect(()=>applyTabletReturn({...config,tabletsPerStrip:10},line,0,1,s.balances)).toThrow();
  });
});

it('previews pack quantities and remaining sellable units without needing a tablet price',()=>{
  const fixture={legacyBasis:'strip' as const,existingStripsPerBox:3,unsettledSales:'none' as const,
    batches:Object.freeze([Object.freeze({id:'original-a',qty:5}),Object.freeze({id:'original-b',qty:2})])};
  const preview=previewLegacyTabletCounts(fixture,config);
  expect(preview.countReady).toBe(true);
  expect(preview.totalTablets).toBe(49);
  expect(preview.batches.map(b=>[b.legacyQty,b.balance.strips,b.balance.tabletRemainder])).toEqual([[5,5,0],[2,2,0]]);
  expect(availableUnitQuantities({strips:4,tabletRemainder:3},config)).toEqual({box:1,strip:4,tablet:31});
  expect(unitPriceCents(config,10000,'tablet')).toBe(476);
  expect(fixture.batches.map(b=>b.qty)).toEqual([5,2]);
});
it('fails the conversion preview without confirmed scope, nonconflicting packing and settled sales',()=>{
  expect(previewLegacyTabletCounts({legacyBasis:'unverified',existingStripsPerBox:2,unsettledSales:'unverified',batches:[{id:'a',qty:5}]},config)).toMatchObject({countReady:false,totalTablets:null,batches:[]});
  const invalid=previewLegacyTabletCounts({legacyBasis:'strip',existingStripsPerBox:3,unsettledSales:'none',batches:[{id:'a',qty:5},{id:'b',qty:0.2}]},config);
  expect(invalid.countReady).toBe(false);
  expect(invalid.totalTablets).toBeNull();
  expect(invalid.reasons[0]).toContain('b');
});

describe('tablet price derived from the strip price',()=>{
  it('gives the manager example: a 100 pound strip of 10 tablets costs 10 pounds a tablet',()=>{
    const pack:TabletPack={stripsPerBox:3,tabletsPerStrip:10};
    expect(stripPriceCents(pack,30000)).toBe(10000);
    expect(tabletPriceCents(pack,30000)).toBe(1000);
    expect(unitPriceCents(pack,30000,'box')).toBe(30000);
  });
  it('rounds a repeating division half-up to the nearest piaster, keeping the strip the reference',()=>{
    const pack:TabletPack={stripsPerBox:3,tabletsPerStrip:7};
    expect(stripPriceCents(pack,10000)).toBe(3333);
    expect(tabletPriceCents(pack,10000)).toBe(476);
    expect(tabletPriceCents({stripsPerBox:3,tabletsPerStrip:3},1000)).toBe(111);
    expect(tabletPriceCents({stripsPerBox:1,tabletsPerStrip:2},5)).toBe(3);
  });
  it('never derives a free tablet when the strip price is a single piaster',()=>{
    expect(tabletPriceCents({stripsPerBox:1,tabletsPerStrip:10},1)).toBe(1);
    expect(tabletPriceCents({stripsPerBox:4,tabletsPerStrip:10},1)).toBe(1);
  });
  it('prices a tablet line from the derived price and refuses a net above it',()=>{
    const pack:TabletPack={stripsPerBox:3,tabletsPerStrip:10};
    const s=allocateTabletSale(pack,3,'tablet',[{id:'a',balance:{strips:2,tabletRemainder:0}}]);
    const line=freezeTabletLine(pack,{lineId:'l1',itemId:'i',unit:'tablet',qty:3,boxPriceCents:30000,netCents:3000},s.allocations);
    expect(line.unitPriceCents).toBe(1000);
    expect(line.netCents).toBe(3000);
    expect(()=>freezeTabletLine(pack,{lineId:'l2',itemId:'i',unit:'tablet',qty:3,boxPriceCents:30000,netCents:3001},s.allocations)).toThrow();
  });
});
