/** Private Firestore data. Never serialize these fields into shared stock or invoices. */
export interface PrivateBatchCost {
  batchId: string;
  /** Cost per stock unit, not per point-of-sale display unit. */
  buyPrice: number;
}
export interface PrivateInvoiceCosts {
  invoiceId: string;
  /** Historical costs per selling unit, keyed by original line order. Null means unknown. */
  unitCosts: Array<number | null>;
}

type Allocation = { batchId: string; qty: number };
type CostLine = { qty: number; allocs?: Allocation[]; stockUnits?: number };

function isCost(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Preserve historical invoice amounts. For new invoices, all allocated batch costs must be known. */
export function invoiceCost(
  lines: readonly CostLine[], historical: PrivateInvoiceCosts | undefined,
  batchCosts: ReadonlyMap<string, number>,
): number | null {
  if (historical && historical.unitCosts.length !== lines.length) return null;
  let result = 0;
  for (const [index, line] of lines.entries()) {
    if (!Number.isFinite(line.qty) || line.qty <= 0) return null;
    if (historical) {
      const cost = historical.unitCosts[index];
      if (!isCost(cost)) return null;
      result += cost * line.qty;
      continue;
    }
    if (!line.allocs?.length || !Number.isFinite(line.stockUnits) || line.stockUnits! <= 0) return null;
    let units = 0;
    for (const alloc of line.allocs) {
      const cost = batchCosts.get(alloc.batchId);
      if (!isCost(cost) || !Number.isFinite(alloc.qty) || alloc.qty <= 0) return null;
      result += cost * alloc.qty;
      units += alloc.qty;
    }
    if (Math.abs(units - line.stockUnits!) > 0.00001) return null;
  }
  return Number.isFinite(result) ? result : null;
}

export function splitStockCost<T extends { buyPrice?: unknown }>(data: T) {
  const { buyPrice, ...shared } = data;
  if (buyPrice !== undefined && !isCost(buyPrice)) throw new Error('Invalid stock cost');
  return { shared, cost: buyPrice ?? null };
}

/** Moves only the explicit cost field; all quantities, prices and allocation references are preserved. */
export function splitInvoiceCosts<T extends { lines: ReadonlyArray<{ cost?: unknown }> }>(data: T) {
  const { lines, ...invoice } = data;
  const unitCosts: Array<number | null> = [];
  const saleLines = lines.map(({ cost, ...shared }) => {
    if (cost !== undefined && !isCost(cost)) throw new Error('Invalid historical invoice cost');
    unitCosts.push(cost ?? null);
    return shared as Omit<T['lines'][number], 'cost'>;
  });
  return { shared: { ...invoice, lines: saleLines }, unitCosts };
}

type AnyRecord = Record<string, unknown>;
type StockDocument = AnyRecord & { id: string; buyPrice?: unknown };
type InvoiceDocument = AnyRecord & { id: string; lines: ReadonlyArray<AnyRecord & { cost?: unknown }> };
export interface CostMigrationInput {
  items: readonly StockDocument[];
  batches: readonly StockDocument[];
  invoices: readonly InvoiceDocument[];
}
export interface CostMigrationStep {
  source: 'items' | 'batches' | 'invoices';
  id: string;
  privateId: string;
  archive: AnyRecord;
  publicPatch: { remove: ['buyPrice'] } | { lines: readonly AnyRecord[] };
}

/** Dry-run only. The caller must apply archive and public removal in one conditioned write per source document. */
export function planCostMigration(input: CostMigrationInput): CostMigrationStep[] {
  const planned: CostMigrationStep[] = [];
  const seen = new Set<string>();
  const key = (source: CostMigrationStep['source'], id: string) => {
    if (typeof id !== 'string' || !id || id.includes('/')) throw new Error('Invalid document ID');
    const privateId = `${source}:${id}`;
    if (seen.has(privateId)) throw new Error('Duplicate source document');
    seen.add(privateId);
    return privateId;
  };
  for (const source of ['items', 'batches'] as const) {
    for (const data of input[source]) {
      const privateId = key(source, data.id);
      if (!Object.hasOwn(data, 'buyPrice')) continue;
      const { cost } = splitStockCost(data);
      if (cost === null) throw new Error('Missing stock cost');
      planned.push({ source, id: data.id, privateId, archive: { source, id: data.id, buyPrice: cost }, publicPatch: { remove: ['buyPrice'] } });
    }
  }
  for (const data of input.invoices) {
    const source = 'invoices';
    const privateId = key(source, data.id);
    if (!data.lines.some(line => Object.hasOwn(line, 'cost'))) continue;
    const { shared, unitCosts } = splitInvoiceCosts(data);
    planned.push({ source, id: data.id, privateId, archive: { source, id: data.id, unitCosts }, publicPatch: { lines: shared.lines } });
  }
  return planned;
}
