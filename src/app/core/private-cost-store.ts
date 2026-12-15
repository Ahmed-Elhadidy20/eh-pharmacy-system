import { collection, documentId, getDocsFromServer, query, where, type DocumentData, type Firestore } from 'firebase/firestore';
import type { PrivateInvoiceCosts } from './private-costs';

/** Only used from a cost-authorized session. Firestore rules, not this class, enforce access. */
export class PrivateCostStore {
  constructor(private readonly firestore: Firestore, private readonly storeId: string) {}

  private collectionRef() {
    if (!this.storeId || this.storeId.includes('/')) throw new Error('Invalid store ID');
    return collection(this.firestore, 'stores', this.storeId, 'privateCosts');
  }

  async readStockCosts(): Promise<{ items: Map<string, number>; batches: Map<string, number> }> {
    const costs = { items: new Map<string, number>(), batches: new Map<string, number>() };
    const snapshot = await getDocsFromServer(query(this.collectionRef(), where('source', 'in', ['items', 'batches'])));
    for (const entry of snapshot.docs) {
      const data = entry.data();
      const source: unknown = data['source'];
      const id: unknown = data['id'];
      const value: unknown = data['buyPrice'];
      if ((source !== 'items' && source !== 'batches') || typeof id !== 'string' ||
          entry.id !== `${source}:${id}` || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue;
      costs[source].set(id, value);
    }
    return costs;
  }

  /** Fetch only the archive rows needed by the current invoice window. */
  async readHistoricalInvoices(invoiceIds: readonly string[]): Promise<Map<string, PrivateInvoiceCosts>> {
    const ids = [...new Set(invoiceIds)];
    if (ids.some(id => !id || id.includes('/'))) throw new Error('Invalid invoice ID');
    const result = new Map<string, PrivateInvoiceCosts>();
    for (let from = 0; from < ids.length; from += 30) {
      const selection = ids.slice(from, from + 30).map(id => `invoices:${id}`);
      const snapshot = await getDocsFromServer(query(this.collectionRef(), where(documentId(), 'in', selection)));
      for (const entry of snapshot.docs) {
        const cost = this.decodeHistorical(entry.id, entry.data());
        result.set(cost.invoiceId, cost);
      }
    }
    return result;
  }

  private decodeHistorical(key: string, data: DocumentData): PrivateInvoiceCosts {
    const invoiceId: unknown = data['id'];
    const raw: unknown = data['unitCosts'];
    if (data['source'] !== 'invoices' || typeof invoiceId !== 'string' || key !== `invoices:${invoiceId}` ||
        !Array.isArray(raw) || !raw.every(value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0))) {
      throw new Error('Invalid private invoice cost record');
    }
    return { invoiceId, unitCosts: raw };
  }
}
