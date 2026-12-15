import { deleteField, doc, runTransaction, type Firestore } from 'firebase/firestore';
import { planCostMigration, type CostMigrationInput, type CostMigrationStep } from './private-costs';

function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => JSON.stringify(key) + ':' + stable(item)).join(',') + '}';
  return JSON.stringify(value) ?? 'undefined';
}

/** For isolated-emulator rehearsal only. Production needs a separately reviewed maintenance workflow. */
export async function rehearseCostMigration(
  database: Firestore, localEmulatorHost: string, storeId: string, plan: readonly CostMigrationStep[],
): Promise<{ migrated: number; alreadyClean: number }> {
  if (!['127.0.0.1', 'localhost'].includes(localEmulatorHost) ||
      !database.app.options.projectId?.startsWith('demo-') || !storeId || storeId.includes('/')) {
    throw new Error('Migration rehearsal is limited to a local demo project');
  }
  let migrated = 0;
  let alreadyClean = 0;
  for (const expected of plan) {
    const applied = await runTransaction(database, async tx => {
      const publicRef = doc(database, 'stores', storeId, expected.source, expected.id);
      const costRef = doc(database, 'stores', storeId, 'privateCosts', expected.privateId);
      const [current, archived] = await Promise.all([tx.get(publicRef), tx.get(costRef)]);
      if (!current.exists()) throw new Error('Source document no longer exists');
      const data = { ...current.data(), id: expected.id };
      const freshInput = { items: [], batches: [], invoices: [], [expected.source]: [data] } as unknown as CostMigrationInput;
      const fresh = planCostMigration(freshInput)[0];
      if (archived.exists() && stable(archived.data()['archive']) === stable(expected.archive) && !fresh) return false;
      if (!fresh || stable(fresh.archive) !== stable(expected.archive) ||
          stable(fresh.publicPatch) !== stable(expected.publicPatch)) {
        throw new Error('The source has changed since planning; rerun the dry-run');
      }
      if (archived.exists() && stable(archived.data()['archive']) !== stable(expected.archive)) {
        throw new Error('A distinct private archive already exists');
      }
      tx.set(costRef, { ...fresh.archive, archive: fresh.archive });
      if ('remove' in fresh.publicPatch) tx.update(publicRef, { buyPrice: deleteField() });
      else tx.update(publicRef, { lines: fresh.publicPatch.lines, costSchema:2 });
      return true;
    });
    if (applied) migrated++;
    else alreadyClean++;
  }
  return { migrated, alreadyClean };
}
