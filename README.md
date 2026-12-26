# @plainlets/gate

The checker behind every Plainlets review. It is deterministic, makes no network or model calls, and has no special
pass for anyone, including us. Run it on the [registry](https://github.com/plainlets/registry) yourself.

```sh
npx @plainlets/gate check path/to/registry            # schema, semantic, coherence, claim-language lint
npx @plainlets/gate verify entries/<id> path/to/clone # check every cited code line, write verification.json
```

## What it checks

| Check | What fails |
|---|---|
| Schema (G1) | an entry that does not match `schema/entry.schema.json` |
| Semantic (G2) | unknown source refs, duplicate ids, reversed line ranges, references to claims that do not exist, quotes over 25 words |
| Citations (G3) | a cited file, line range, or quoted `expect` text that is not present at the pinned commit; a record that no longer matches the citations |
| Coherence (G7) | a status with no citation; "confirmed" at level 1 with no code citation carrying `expect` text |
| Claim language (G5 rules) | intent attribution, unsupported superlatives, predictions, advice to buy or avoid |

## What a pass means

That every code citation points at real text at the pinned commit. It does **not** show that the reading of that
text is right. Reviews say so on their method page.

## Library

```js
import { checkRegistry, verifyCitations, fingerprint } from '@plainlets/gate';
const { entries, problems } = checkRegistry('./registry');
```

Problems are `{ rule, severity, where, message }`. Exit code of `check` is non-zero when any error is present.

## Not in this package

Fetching and snapshotting web sources, process checks (adjudication, budget), and model-based lint live in the private
pipeline. This package is the part anyone can re-run.

## License

Apache-2.0.
