#!/usr/bin/env node
// plainlets-gate check [registry-dir]            run schema, semantic, coherence and lint checks
// plainlets-gate verify <entry-dir> <clone-dir>  verify code citations and write verification.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRegistry } from './registry.mjs';
import { verifyCitations, verificationRecord } from './citations.mjs';

const version = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).version;
const [cmd, ...args] = process.argv.slice(2);

function check(rootArg) {
  const root = resolve(rootArg ?? '.');
  const { entries, problems } = checkRegistry(root);
  for (const p of problems) console.log(`${p.severity === 'warn' ? 'warn ' : 'FAIL '} ${p.entry}  [${p.rule}] ${p.where}: ${p.message}`);
  const errors = problems.filter((p) => p.severity === 'error').length;
  console.log(`\n${entries.length} entries checked, ${errors} errors, ${problems.length - errors} warnings`);
  return errors ? 1 : 0;
}

function verify(entryDir, clone) {
  if (!entryDir || !clone) { console.error('usage: plainlets-gate verify <entry-dir> <clone-dir>'); return 2; }
  const dir = resolve(entryDir);
  const entry = JSON.parse(readFileSync(join(dir, 'entry.json'), 'utf8'));
  let out;
  try { out = verifyCitations(entry, resolve(clone)); } catch (e) { console.error('FAIL ' + e.message); return 1; }
  for (const r of out.results) console.log(`${r.ok ? 'ok   ' : 'FAIL '} ${r.tag}  ${r.detail}  (${r.where})`);
  console.log(`\n${out.verified}/${out.total} code citations verified at ${out.revision.slice(0, 7)}`);
  if (out.verified !== out.total) return 1;
  writeFileSync(join(dir, 'verification.json'), JSON.stringify(verificationRecord(entry, out, version), null, 2) + '\n');
  console.log('wrote ' + join(dir, 'verification.json'));
  return 0;
}

switch (cmd) {
  case 'check': process.exit(check(args[0])); break;
  case 'verify': process.exit(verify(args[0], args[1])); break;
  case '--version': console.log(version); break;
  default:
    console.error('usage: plainlets-gate check [registry-dir] | verify <entry-dir> <clone-dir>');
    process.exit(2);
}
