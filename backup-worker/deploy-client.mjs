#!/usr/bin/env node
/**
 * ينشر Worker نسخة ليلية لمشروع عميل واحد بأمر واحد.
 *
 *   node backup-worker/deploy-client.mjs \
 *     --project eh-nour --store eh-nour --sa /path/sa.json --name eh-nour-nightly-backup
 *
 * كل عميل بياخد Worker مستقل + secret خاص بمفتاحه، فالصلاحيات معزولة ومفيش Worker
 * بيمسك أكتر من مشروع. الحساب المجاني بيسمح بـ100 Worker.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d = null) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const project = arg('project');
const store = arg('store', project);
const saPath = arg('sa');
const name = arg('name', `${project}-nightly-backup`);
const keep = arg('keep', '14');
if (!project || !saPath) { console.error('لازم --project و --sa'); process.exit(1); }

const dir = mkdtempSync(join(tmpdir(), 'eh-backup-'));
writeFileSync(join(dir, 'wrangler.toml'), `name = "${name}"
main = "${process.cwd()}/backup-worker/src/worker.js"
compatibility_date = "2026-12-01"

[triggers]
crons = ["0 1 * * *"]

[vars]
BACKUP_STORES = "${store}"
KEEP = "${keep}"
`);
const sa = readFileSync(saPath, 'utf8');
writeFileSync(join(dir, 'sa.json'), sa);

execFileSync('npx', ['wrangler', 'deploy', '--config', join(dir, 'wrangler.toml')], { stdio: 'inherit' });
execFileSync('npx', ['wrangler', 'secret', 'put', 'FIREBASE_SA_JSON', '--config', join(dir, 'wrangler.toml')],
  { stdio: ['pipe', 'inherit', 'inherit'], input: sa });
console.log(`تم: ${name} (cron 0 1 * * *, store=${store})`);
