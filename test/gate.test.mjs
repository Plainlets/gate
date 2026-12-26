import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRegistry, loadEntry, fingerprint, collectCode, semantic, coherence, lint } from '../src/index.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/registry', import.meta.url));
const base = () => structuredClone(loadEntry(FIXTURE, 'agensh'));

/** A throwaway copy of the fixture registry with `mutate` applied to entry.json (or verification.json). */
function withEntry(mutate, file = 'entry.json') {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  cpSync(FIXTURE, dir, { recursive: true });
  const p = join(dir, 'entries/agensh', file);
  const json = JSON.parse(readFileSync(p, 'utf8'));
  mutate(json);
  writeFileSync(p, JSON.stringify(json, null, 2));
  try { return checkRegistry(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const rules = (r) => r.problems.filter((p) => p.severity === 'error').map((p) => p.rule);

test('the unchanged fixture entry is green', () => {
  const r = checkRegistry(FIXTURE);
  assert.deepEqual(r.problems, []);
  assert.equal(r.entries.length, 1);
});

test('G1 schema: a missing required field fails', () => {
  assert.ok(rules(withEntry((e) => { delete e.verdict; })).includes('schema'));
});

test('G1 schema: an unknown field fails', () => {
  assert.ok(rules(withEntry((e) => { e.surprise = true; })).includes('schema'));
});

test('layout: directory name must equal the entry id', () => {
  assert.ok(rules(withEntry((e) => { e.id = 'other'; })).includes('layout'));
});

test('G2 semantic: citing an unknown source fails', () => {
  const e = base();
  e.claims[0].evidence.push({ kind: 'source', ref: 's-nope', locator: 'x' });
  assert.ok(semantic(e).some((p) => /unknown source/.test(p.message)));
});

test('G2 semantic: a reversed line range fails', () => {
  const e = base();
  const { evidence } = collectCode(e)[0];
  evidence.lines = [20, 10];
  assert.ok(semantic(e).some((p) => /reversed/.test(p.message)));
});

test('G2 semantic: a reference to a claim id that does not exist fails', () => {
  const e = base();
  e.verdict.summary += ' (see C999)';
  assert.ok(semantic(e).some((p) => /C999/.test(p.message)));
});

test('G2 semantic: an over-long quoted excerpt fails', () => {
  const e = base();
  e.hype_gap.sample.posts[0].excerpt = Array(30).fill('word').join(' ');
  assert.ok(semantic(e).some((p) => /over 25 words/.test(p.message)));
});

test('G3 record: changing a citation after verification invalidates the record', () => {
  const r = withEntry((e) => { const c = collectCode(e)[0].evidence; c.lines = [c.lines[0], c.lines[1] + 1]; });
  assert.ok(rules(r).includes('verification'));
});

test('G3 record: a code-citing entry without a record fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  cpSync(FIXTURE, dir, { recursive: true });
  rmSync(join(dir, 'entries/agensh/verification.json'));
  const r = checkRegistry(dir);
  rmSync(dir, { recursive: true, force: true });
  assert.ok(rules(r).includes('verification'));
});

test('G3 record: a partly verified record fails', () => {
  assert.ok(rules(withEntry((v) => { v.code_citations_verified -= 1; }, 'verification.json')).includes('verification'));
});

test('fingerprint changes when the expected text changes', () => {
  const e = base();
  const before = fingerprint(e);
  collectCode(e).find((c) => c.evidence.expect).evidence.expect += 'x';
  assert.notEqual(before, fingerprint(e));
});

test('G7 coherence: a non-unverifiable claim without a citation fails', () => {
  const e = base();
  const c = e.claims.find((x) => x.status !== 'unverifiable');
  c.evidence = [];
  assert.ok(coherence(e).some((p) => p.where === c.id));
});

test('G7 coherence: confirmed at level 1 needs a code citation with expect text', () => {
  const e = base();
  const c = e.claims.find((x) => x.level === 1 && x.status.startsWith('confirmed'));
  c.evidence = c.evidence.filter((x) => x.kind !== 'code').concat([{ kind: 'code', path: 'a.py', lines: [1, 2] }]);
  assert.ok(coherence(e).some((p) => p.where === c.id && /expect/.test(p.message)));
});

for (const [id, text] of [
  ['intent', 'The authors lied about the results.'],
  ['superlative', 'This is the worst harness available.'],
  ['prediction', 'It will soon replace every other harness.'],
  ['advice', 'We strongly recommend you avoid it.']
]) {
  test(`G5 lint/${id}: banned language fails`, () => {
    const e = base();
    e.verdict.summary = text;
    assert.ok(lint(e).some((p) => p.rule === `lint/${id}`));
  });
}

test('G5 lint: quoted third-party text is not our voice and is not linted', () => {
  const e = base();
  e.hype_gap.sample.posts[0].excerpt = 'This is the worst scam ever';
  assert.deepEqual(lint(e), []);
});
