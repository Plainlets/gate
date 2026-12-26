// Code-citation handling: collect, fingerprint, and verify against a local clone.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/** Every `kind: "code"` evidence object in an entry, in document order, with its JSON path. */
export function collectCode(entry) {
  const found = [];
  const walk = (node, where) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${where}[${i}]`));
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'code') found.push({ where, evidence: node });
    for (const [k, v] of Object.entries(node)) walk(v, `${where}.${k}`);
  };
  walk(entry, entry.id);
  return found;
}

/** A hash of every code citation (path, lines, expected text) plus the pinned SHA. */
export function fingerprint(entry) {
  const body = collectCode(entry).map(({ evidence: e }) => [e.path, e.lines[0], e.lines[1], e.expect ?? ''].join('|')).join('\n');
  return createHash('sha256').update(entry.review.subject_revision.ref + '\n' + body).digest('hex');
}

/**
 * Check every code citation against a clone checked out at the pinned commit.
 * Returns { revision, results: [{ tag, where, ok, detail }], verified, total }.
 * A citation passes when the file exists, the range exists, and `expect` (if given) appears in the range.
 * This proves the citation points at real text. It does not prove the reading of it is right.
 */
export function verifyCitations(entry, cloneDir) {
  const pinned = entry.review.subject_revision.ref;
  const head = execFileSync('git', ['-C', cloneDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (head !== pinned) throw new Error(`clone is at ${head}, entry pins ${pinned}`);
  const cache = new Map();
  const results = [];
  for (const { where, evidence: ev } of collectCode(entry)) {
    const tag = `${ev.path}:${ev.lines[0]}${ev.lines[1] !== ev.lines[0] ? '-' + ev.lines[1] : ''}`;
    const file = join(cloneDir, ev.path);
    const bad = (detail) => results.push({ tag, where, ok: false, detail });
    if (!existsSync(file)) { bad('file not found'); continue; }
    if (!cache.has(file)) cache.set(file, readFileSync(file, 'utf8').split('\n'));
    const lines = cache.get(file);
    const [a, b] = ev.lines;
    if (a > b || b > lines.length) { bad(`file has ${lines.length} lines`); continue; }
    if (ev.expect && !lines.slice(a - 1, b).join('\n').includes(ev.expect)) { bad(`expected text not in range: "${ev.expect}"`); continue; }
    results.push({ tag, where, ok: true, detail: ev.expect ? `"${ev.expect}"` : 'range exists, no text check' });
  }
  const verified = results.filter((r) => r.ok).length;
  return { revision: pinned, results, verified, total: results.length };
}

/** The record stored next to an entry as verification.json. Only written after a fully green run. */
export function verificationRecord(entry, outcome, version, today = new Date()) {
  return {
    tool: `@plainlets/gate@${version}`,
    revision: outcome.revision,
    verified_at: today.toISOString().slice(0, 10),
    code_citations: outcome.total,
    code_citations_verified: outcome.verified,
    fingerprint: fingerprint(entry)
  };
}
