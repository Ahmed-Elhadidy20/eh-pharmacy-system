# Pharmacy cost separation rehearsal

This branch is a draft. Do not publish the rules, script, or frontend against production until all readers, all writers (including offline writes and backup/restore), and the migration match the private schema.

For a local rehearsal, provision Firebase CLI, `firebase` and `@firebase/rules-unit-testing` in a separate test directory. Compile `private-costs.ts` and `cost-migration-runner.ts` to ES modules beside `check-cost-rules.mjs`; the script imports their `.mjs` equivalents. Start Firestore Emulator on localhost port 8089 with project ID `demo-pharmacy-permissions` and run the test script there alongside the draft `firestore.rules`. Never target an actual project. The script uses synthetic identities, stock, costs and invoices.

The dry-run planner reads a private stock export and emits counts. It never connects to Firestore. Do not put store backups or migration plans in the repository. Migration rehearsals must archive and remove the public cost in a single transaction, compare the current data with the dry-run plan, and safely skip records already migrated. A production run will need an authorized maintenance window and a private backup; the emulator-only runner does not support a real project.

At release, confirm cashiers cannot read private stock and historical invoice costs, supplier finance, stocktakes, audit values, or backup parts even with a valid session; they can record a permitted receipt and sell it. Verify sale totals and old profits against a pre-migration snapshot, plus new mixed-batch invoices and unknown-cost reporting. Check the shared collections for lingering cost fields and check stale clients and restore paths cannot put those fields back.
