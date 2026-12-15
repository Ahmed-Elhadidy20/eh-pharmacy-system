import { collection, doc, getDocFromServer, getDocsFromServer, query, where, type Firestore } from 'firebase/firestore';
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

  async readHistoricalInvoice(invoiceId: string): Promise<PrivateInvoiceCosts | undefined> {
    if (!invoiceId || invoiceId.includes('/')) throw new Error('Invalid invoice ID');
    const snapshot = await getDocFromServer(doc(this.collectionRef(), `invoices:${invoiceId}`));
    if (!snapshot.exists()) return undefined;
    const data = snapshot.data();
    const raw: unknown = data['unitCosts'];
    if (data['source'] !== 'invoices' || data['id'] !== invoiceId || !Array.isArray(raw) ||
      !raw.every(value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0))) {
      throw new Error('Invalid private invoice cost record');
    }
    return { invoiceId, unitCosts: raw };
  }
}
