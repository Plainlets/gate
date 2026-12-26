// Loading a registry checkout and running every offline check over it.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { semantic, verificationRecord, coherence, lint } from './checks.mjs';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

export function loadSchema(root) {
  return readJson(join(root, 'schema/entry.schema.json'));
}

export function compileSchema(schema) {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv.compile(schema);
}

/** Entry directories: entries/<id>/entry.json. Returns ids, sorted. */
export function entryIds(root) {
  const dir = join(root, 'entries');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((d) => statSync(join(dir, d)).isDirectory() && existsSync(join(dir, d, 'entry.json'))).sort();
}

/** Load one entry with its verification sidecar merged into review.verification. */
export function loadEntry(root, id) {
  const dir = join(root, 'entries', id);
  const entry = readJson(join(dir, 'entry.json'));
  const vf = join(dir, 'verification.json');
  if (existsSync(vf)) entry.review.verification = readJson(vf);
  return entry;
}

/**
 * Run G1, G2, G3 (record only), G5 rules, G7 over every entry.
 * Returns { entries, problems } where problems carry the entry directory name in `entry`.
 */
export function checkRegistry(root, { lintLevel = 'error' } = {}) {
  const validate = compileSchema(loadSchema(root));
  const entries = [];
  const problems = [];
  for (const id of entryIds(root)) {
    const add = (list) => list.forEach((p) => problems.push({ entry: id, ...p }));
    let e;
    try { e = loadEntry(root, id); } catch (err) { problems.push({ entry: id, rule: 'parse', severity: 'error', where: id, message: err.message }); continue; }
    if (e.id !== id) add([{ rule: 'layout', severity: 'error', where: id, message: `directory ${id} holds entry id ${e.id}` }]);
    if (!validate(e)) {
      add(validate.errors.map((x) => ({ rule: 'schema', severity: 'error', where: x.instancePath || '/', message: x.message })));
      continue;
    }
    add(semantic(e)); add(verificationRecord(e)); add(coherence(e));
    add(lint(e).map((p) => (lintLevel === 'warn' ? { ...p, severity: 'warn' } : p)));
    entries.push(e);
  }
  const ids = entries.map((x) => x.id);
  if (new Set(ids).size !== ids.length) problems.push({ entry: '*', rule: 'layout', severity: 'error', where: 'entries', message: 'duplicate entry ids' });
  return { entries, problems };
}
