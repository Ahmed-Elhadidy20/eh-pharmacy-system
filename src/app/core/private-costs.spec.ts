import { describe, expect, it } from 'vitest';
import { planCostMigration, invoiceCost, splitInvoiceCosts, splitStockCost } from './private-costs';

describe('private pharmacy costs', () => {
  it('moves stock cost without changing shared stock or the selling price', () => {
    const data = { id: 'i', qty: 2, sellPrice: 50, buyPrice: 22 };
    expect(splitStockCost(data)).toEqual({ shared: { id:'i', qty:2, sellPrice:50 }, cost:22 });
    expect(() => splitStockCost({ buyPrice: -1 })).toThrow();
  });
  it('moves historical per-selling-unit costs and preserves the original total', () => {
    const { shared, unitCosts } = splitInvoiceCosts({ lines: [{ qty: 2, cost: 12 }, { qty: 3, cost: 7 }] });
    expect(shared).toEqual({ lines: [{ qty:2 }, { qty:3 }] });
    expect(invoiceCost(shared.lines, { invoiceId:'old', unitCosts }, new Map())).toBe(45);
  });
  it('uses exact dispensing allocations rather than current product cost', () => {
    const lines = [{ qty:1, stockUnits:4, allocs:[{ batchId:'b1', qty:1 }, { batchId:'b2', qty:3 }] }];
    expect(invoiceCost(lines, undefined, new Map([['b1',8], ['b2',5]]))).toBe(23);
    expect(invoiceCost(lines, undefined, new Map([['b1',8]]))).toBeNull();
    expect(invoiceCost([{ ...lines[0], stockUnits:5 }], undefined, new Map([['b1',8], ['b2',5]]))).toBeNull();
  });
  it('distinguishes a known zero cost from a missing cost', () => {
    expect(invoiceCost([{ qty:1 }], { invoiceId:'old', unitCosts:[0] }, new Map())).toBe(0);
    expect(invoiceCost([{ qty:1 }], { invoiceId:'old', unitCosts:[null] }, new Map())).toBeNull();
  });
});


describe('cost migration plan', () => {
  it('pairs every private archive with a surgical removal and leaves already clean docs alone', () => {
    const plan = planCostMigration({
      items:[{ id:'i', buyPrice:0, sellPrice:3 }, { id:'already-clear', sellPrice:4 }],
      batches:[{ id:'b', buyPrice:22, qty:4 }],
      invoices:[{ id:'s', lines:[{ qty:2, cost:12, netTotal:50 }, { qty:1, netTotal:7 }] }],
    });
    expect(plan.map(r => r.privateId)).toEqual(['items:i','batches:b','invoices:s']);
    expect(plan[0]).toMatchObject({ archive:{ buyPrice:0 }, publicPatch:{ remove:['buyPrice'] } });
    expect(plan[2]).toMatchObject({ archive:{ unitCosts:[12,null] }, publicPatch:{ lines:[{ qty:2, netTotal:50 },{qty:1,netTotal:7}] } });
    expect(plan[2].publicPatch).not.toHaveProperty('lines.0.cost');
  });
  it('rejects malformed costs and duplicate IDs before any migration', () => {
    expect(() => planCostMigration({ items:[{ id:'i', buyPrice:'5' }], batches:[], invoices:[] })).toThrow();
    expect(() => planCostMigration({ items:[{ id:'i' },{ id:'i' }], batches:[], invoices:[] })).toThrow();
  });
});
