/** Reads an authorized private export locally, never connects to Firestore or writes production. */
import { readFileSync, writeFileSync } from 'node:fs';
import { planCostMigration } from '../src/app/core/private-costs.ts';
import type { CostMigrationInput } from '../src/app/core/private-costs.ts';

function main() {
  const [input, flag, output, ...extra] = process.argv.slice(2);
  if (!input || extra.length || (flag && (flag !== '--private-plan' || !output))) {
    throw new Error('Usage: node --experimental-strip-types scripts/cost-migration-plan.ts EXPORT.json [--private-plan PRIVATE.json]');
  }
  const raw: unknown = JSON.parse(readFileSync(input, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Export must be an object');
  const data = raw as Record<string, unknown>;
  const groups = { items: data.items, batches: data.batches, invoices: data.invoices ?? data.sales };
  if (!Object.values(groups).every(Array.isArray)) throw new Error('Export must contain items, batches, and invoices or sales arrays');
  const plan = planCostMigration(groups as CostMigrationInput);
  const counts = { items: 0, batches: 0, invoices: 0 };
  for (const record of plan) counts[record.source]++;
  if (output) writeFileSync(output, JSON.stringify(plan, null, 2) + '\n', { encoding:'utf8', flag:'wx', mode:0o600 });
  console.log(JSON.stringify({ mode:'dry-run', sourceCounts:{items:(groups.items as unknown[]).length,batches:(groups.batches as unknown[]).length,invoices:(groups.invoices as unknown[]).length}, planned:counts }));
}
try { main(); }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid export');
  process.exitCode = 1;
}
