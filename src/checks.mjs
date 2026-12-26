// Deterministic checks on an entry: schema (G1), semantic (G2), coherence (G7), claim-language lint (G5 rules).
// Every check returns problems: { rule, severity: 'error' | 'warn', where, message }.
import { collectCode, fingerprint } from './citations.mjs';

const problem = (rule, where, message, severity = 'error') => ({ rule, severity, where, message });

/* ------------------------------------------------------------------ G2: semantic */

export function semantic(e) {
  const out = [];
  const err = (where, m) => out.push(problem('semantic', where, m));
  const sourceIds = new Set(e.sources.map((s) => s.id));
  if (sourceIds.size !== e.sources.length) err(e.id, 'duplicate source ids');
  const used = new Set();
  const visit = (node, where) => {
    if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${where}[${i}]`));
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'source') {
      if (!sourceIds.has(node.ref)) err(where, `cites unknown source ${node.ref}`);
      used.add(node.ref);
    }
    if (node.kind === 'code' && node.lines[0] > node.lines[1]) err(where, 'reversed line range');
    for (const [k, v] of Object.entries(node)) visit(v, `${where}.${k}`);
  };
  visit(e, e.id);
  for (const s of e.sources) {
    if (s.type === 'repo-file' && !s.path) err(`source ${s.id}`, 'repo-file without a path');
    if (s.type !== 'repo-file' && !s.url) err(`source ${s.id}`, 'needs a url');
    if (!used.has(s.id)) err(`source ${s.id}`, 'listed but never cited');
  }
  const seen = new Set();
  const claim = (x, label) => {
    if (seen.has(x.id)) err(x.id, 'duplicate id');
    seen.add(x.id);
    if (label === 'claim' && x.level > Math.max(...e.review.evidence_levels_applied)) err(x.id, `claims level ${x.level}, deeper than the review applied`);
    if (x.level === 1 && x.evidence && !x.evidence.some((v) => v.kind === 'code')) err(x.id, 'is level 1 but cites no code');
  };
  e.claims.forEach((c) => claim(c, 'claim'));
  [...e.capabilities, ...e.limitations].forEach((c) => claim(c, 'finding'));
  e.risks.forEach((r) => { if (seen.has(r.id)) err(r.id, 'duplicate id'); seen.add(r.id); });
  if (e.review.scope.executed !== e.review.evidence_levels_applied.includes(2)) err(e.id, 'scope.executed and evidence level 2 disagree');
  for (const p of e.hype_gap.sample.posts) {
    if (p.excerpt.split(/\s+/).length > 25) err(p.url, 'post excerpt over 25 words');
  }
  for (const m of JSON.stringify(e).matchAll(/\(([CRKL]\d+)\)|\bsee ([CRKL]\d+)\b/g)) {
    const id = m[1] || m[2];
    if (!seen.has(id)) err(e.id, `text refers to ${id}, which does not exist`);
  }
  return out;
}

/** The entry must carry a verification record that matches its code citations. */
export function verificationRecord(e) {
  const out = [];
  const err = (m) => out.push(problem('verification', e.id, m));
  const code = collectCode(e);
  if (!code.length) return out;
  const v = e.review.verification;
  if (!v) return [problem('verification', e.id, `cites ${code.length} code lines but has no verification record (run: plainlets-gate verify <entry-dir> <clone>)`)];
  if (v.revision !== e.review.subject_revision.ref) err('verification was run against a different revision');
  if (v.code_citations !== code.length || v.fingerprint !== fingerprint(e)) err('code citations changed since they were last verified; re-run verify');
  if (v.code_citations_verified !== v.code_citations) err(`only ${v.code_citations_verified} of ${v.code_citations} code citations verified`);
  return out;
}

/* ------------------------------------------------------------------ G7: coherence */

export function coherence(e) {
  const out = [];
  for (const c of e.claims) {
    const ev = c.evidence ?? [];
    if (c.status !== 'unverifiable' && ev.length === 0) out.push(problem('coherence', c.id, `status ${c.status} needs at least one citation`));
    if (c.level === 1 && (c.status === 'confirmed' || c.status === 'confirmed-with-caveats')) {
      if (!ev.some((x) => x.kind === 'code' && x.expect)) out.push(problem('coherence', c.id, 'confirmed at level 1 needs a code citation with expect text'));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ G5: claim-language lint */

// Each rule: a pattern over our own prose. Quoted third-party text (hype_gap posts, vendor_tagline) and
// citation text (`expect`) are not checked: they are evidence, not our voice.
export const LINT_RULES = [
  { id: 'intent', re: /\b(lied|lying|liar|deceptive|deceiv\w+|dishonest\w*|fraudulent|scam\w*|con ?artist|cheated|cheating)\b/i, why: 'Attributes intent. State what was said and what the source shows.' },
  { id: 'superlative', re: /\b(worst|best ever|greatest|most (terrible|awful|dangerous)|total garbage|useless)\b/i, why: 'Unsupported superlative.' },
  { id: 'prediction', re: /\bwill (soon |likely |probably )?(fail|die|collapse|replace|dominate|win)\b/i, why: 'Predictions are not findings.' },
  { id: 'advice', re: /\b(we (strongly )?(recommend|advise)|you must (buy|avoid)|do not (buy|use)|avoid this)\b/i, why: 'Advice to buy or avoid. Use use_if and skip_if instead.' }
];

const SKIP_KEYS = new Set(['excerpt', 'vendor_tagline', 'expect', 'url', 'path', 'ref', 'locator', 'label', 'name']);

export function lint(e) {
  const out = [];
  const visit = (node, where) => {
    if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${where}[${i}]`));
    if (typeof node === 'string') {
      for (const r of LINT_RULES) {
        const m = node.match(r.re);
        if (m) out.push(problem(`lint/${r.id}`, where, `"${m[0]}": ${r.why}`));
      }
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) if (!SKIP_KEYS.has(k)) visit(v, `${where}.${k}`);
  };
  visit(e, e.id);
  return out;
}
