# @zipbul/router

## 1.0.0

### Major Changes

- f938797: BREAKING: collapse two 2-state public enums into booleans on `RouterOptions`.

  The `TrailingSlash` and `OptionalParamBehavior` enums each had only two
  members. They were boolean choices dressed up as enums — the internal
  pipeline already converted both to booleans before consuming them
  (`router.ts:95`, `build.ts:106`). Replacing the enums with booleans
  removes ceremony from every call site without changing runtime behavior.

  ### Migration

  ```ts
  // Before
  import { Router, TrailingSlash, OptionalParamBehavior } from "@zipbul/router";
  new Router({
    trailingSlash: TrailingSlash.Strict,
    optionalParamBehavior: OptionalParamBehavior.SetUndefined,
  });

  // After
  import { Router } from "@zipbul/router";
  new Router({
    ignoreTrailingSlash: false,
    omitMissingOptional: false,
  });
  ```

  | Old                                                               | New                                       |
  | :---------------------------------------------------------------- | :---------------------------------------- |
  | `{ trailingSlash: TrailingSlash.Strict }`                         | `{ ignoreTrailingSlash: false }`          |
  | `{ trailingSlash: TrailingSlash.Ignore }` (default)               | `{ ignoreTrailingSlash: true }` (or omit) |
  | `{ optionalParamBehavior: OptionalParamBehavior.Omit }` (default) | `{ omitMissingOptional: true }` (or omit) |
  | `{ optionalParamBehavior: OptionalParamBehavior.SetUndefined }`   | `{ omitMissingOptional: false }`          |

  Defaults are unchanged: trailing slash is ignored by default; missing
  optional parameters are omitted from `params` by default.

  ### Public export surface

  The two enum names are removed from the public exports. Remaining
  exports: `Router`, `RouterError`, `MatchSource`, `RouterErrorKind`.
  `MatchSource` (3 members) and `RouterErrorKind` (21 members) remain
  enums — both have enough cardinality that the enum form carries
  meaningful information.

### Minor Changes

- 8f77a9f: Fix a broken published build and several match-time correctness defects.

  ## Build

  - **Fixed a broken build configuration.** The `bun build --packages external` + `sideEffects: false` combination triggered a Bun bundler bug (oven-sh/bun#18008) that emitted an 84-byte stub re-exporting undeclared identifiers — the produced `dist` could not be imported. The build now uses `bunup` (Bun-native library bundler), emitting a working ESM bundle, a `.d.ts`, and a linked source map. `sideEffects: false` was removed (it provides no benefit for a server-side library and was the bug trigger).

  ## Match-time correctness

  - **`:param` immediately followed by a `*name` star wildcard now matches an empty tail.** `/:p/*rest` against `/x` now returns `{ p: 'x', rest: '' }` (previously `null`). The compiled match function diverged from the reference walkers on this shape.
  - **Case-insensitive matching (`pathCaseSensitive: false`) no longer mutates captured values.** Case-folding now applies to route selection only; captured `:param` and `*wildcard` values keep their original case (e.g. `/Users/:id` + `/USERS/AbC` → `{ id: 'AbC' }`, previously `'abc'`). Folding is now ASCII-only (length-preserving) instead of `String.toLowerCase()`: a captured value containing a length-changing non-ASCII char (e.g. `İ`, whose `toLowerCase()` is two code units) no longer corrupts the capture offsets (`/:id/x` + `/İ/x` → `{ id: 'İ' }`, previously `{ id: 'İ/' }`). Since URL paths are ASCII (RFC 3986; non-ASCII arrives percent-encoded), ASCII folding is complete.
  - **Case-insensitive hit cache no longer serves stale captures.** The dynamic-match cache was keyed on the case-folded path, so two case-variant inputs (`/u/AbC`, `/u/aBc`) collapsed to one entry and the second returned the first's captured value. The cache is now keyed on the non-folded (but still trailing-slash-trimmed) path, so each case-variant keeps its own capture while same-path and trailing-slash-variant inputs still cache-hit.
  - **Regex param fast-path no longer over-matches.** `:id(\w+)` (and `\w{1,}`) now correctly rejects hyphens, matching the actual `\w` semantics.
  - **Optional + regex params are now supported.** `:id(\d+)?` builds and matches (`/x/42` → `{ id: '42' }`, `/x` absent, `/x/abc` no match); previously rejected with a misleading `path-query` error.
  - **Non-ASCII HTTP method tokens are now rejected** with `method-invalid-token` (RFC 7230/9110 token grammar is ASCII-only); previously accepted.
  - **A raw `?` in a non-param segment is now rejected** (`/a?` → `path-query`); the `?` optional decorator is accepted only on param segments.

  ## Internal

  - Removed dead code: the unused `OptionalParamDefaults` class, `MethodRegistry.get()`/`size`, and the unreachable nullable-value path in the hit cache.
  - Per-route build rollback now restores `maxParamsObserved`.

### Patch Changes

- 49e9511: Bench audit, lint/format tooling setup, router lint compliance, circular-dep removal. **No published API change** — `dist/` is unaffected; consumers see no behavioral difference.

  ## Part 1 — Bench audit & harness fixes (line-by-line + Codex/Explore second-opinion)

  ### Measurement correctness (output was lying)

  - `router.bench.ts`: removed non-existent `enableCache`, `ignoreTrailingSlash`, `caseSensitive` options (silently ignored by `RouterOptions`). The cache-hit vs no-cache and case-insensitive benches were measuring nothing of the kind; sections deleted. `fullOptionsRouter` now uses the real options (`trailingSlash: 'ignore'`, `pathCaseSensitive: false`). Static-match 10/100/500/1000 collapsed to a single hash-bucket bench (all four are O(1) static-bucket lookups; the four-row scaling was misleading).
  - `100k-verification.ts`: `100k churn` scenario removed — hit/miss paths were fixed strings, defeating the advertised "unique-path churn" intent. Real churn measurement already lives in `cacheTraversalFeasibility()`. `100k-gate-runner.ts` scenarios list updated.
  - `complex-shapes.bench.ts`: `regex` shape now skips memoirist with `regex: null` (was registering a tester-less variant under the "regex (testers)" label — apples-to-oranges vs zipbul). Label corrected from "2 testers" to "3 testers".
  - `comparison.bench.ts`: `miss` scenario's `wrongMethod` axis now hits a registered path; the previous unregistered path collapsed wrong-method into the plain miss axis.
  - `regression-snapshot.ts`: `p99NsPerOp` JSON field renamed to `maxNsPerOp`. With TRIALS=11 the nearest-rank p99 index lands on the max sample.

  ### Statistical honesty

  - `helpers.ts` `percentile()`: docstring warns small-N inputs collapse p75/p99 to max. `100k-gate-runner.ts`, `100k-external-baselines.ts`: `buildP75/P99` collapsed to `buildMax`. `100k-bun-serve-baseline.ts`: `warmedP99` removed.
  - `first-call-latency.ts`: replaced local `Math.floor(n*0.99)` with shared `percentile()`.

  ### Methodology consistency

  - `100k-external-baselines.ts`: `find-my-way` adapter uses `{ ignoreTrailingSlash: true }` matching `100k-external-correctness.ts`. `settleScavenger()` called before `mem()` baseline.
  - `100k-verification.ts`: removed `candidateMicrobench()` and `tryUrlPatternBaseline()` (didn't measure zipbul Router).

  ### Cross-router fairness — full pair isolation

  - `comparison.bench.ts`: 7 adapters × 7 scenarios = **49 fresh-process pairs**. Worker takes `argv = [adapter, scenarioLabel]`. Sanity-gate failures print structured reasons.
  - `complex-shapes.bench.ts`: 3 routers × 11 shapes = **33 fresh-process pairs** with per-shape build functions (no JIT pollution from sibling shapes). Unsupported pairs print `skip=true reason=unsupported`.

  ### Dead-code purge

  - Deleted `bench/comparison-solo.bench.ts`, `bench/baseline/percent-gate.bench.txt`.
  - Removed unused `supports` field, `skipFor` parameter in `100k-external-correctness.ts`.
  - Removed unused devDependencies `@hattip/router` and `itty-router` (referenced only by since-deleted benches).

  ### Walker-fallback bench note

  `walker-fallbacks.bench.ts`: header note that the three benches measure each walker on the workload that triggers its selection — route counts and match paths differ, so the timings are per-walker sanity numbers, not cross-walker comparisons.

  ## Part 2 — Lint/format/dead-code tooling (toolkit-wide)

  Copied from `zipbul/` sibling repo for consistency with the broader Zipbul ecosystem standards. All configs at toolkit root (`.oxlintrc.jsonc`, `.oxfmtrc.jsonc`, `knip.json`). Root `package.json` scripts: `typecheck`, `lint`, `format`, `format:check`, `knip`, `dpdm`. devDependencies pinned to versions matching the sibling repo (`oxlint@^1.41.0`, `oxlint-tsgolint@^0.11.1`, `oxfmt@^0.26.0`, `knip@^5.63.1`, `dpdm@^4.2.0`).

  ### tsconfig stricter (`toolkit/tsconfig.json`)

  `noUnusedLocals`, `noUnusedParameters`, `noPropertyAccessFromIndexSignature` all enabled (was `false`). Router passes cleanly.

  ### Sensible overrides (`.oxlintrc.jsonc`)

  - `packages/router/bench/**/*.ts`: `no-explicit-any`, `no-loop-func`, `import/no-dynamic-require`, `default-case` off. Adapter testing against 7 external routers with disparate return shapes requires loose typing; per-shape `Shape` union switches use exhaustive type-narrowing that TypeScript verifies.
  - `**/*.spec.ts`/`**/*.test.ts`: `no-explicit-any` off (intentional `any` for type-error coverage); `jest/no-conditional-in-test` off (Result-type narrowing `if (err.data.kind === 'X')` is legitimate TypeScript narrowing, not a test antipattern).

  ### Router exports-last refactor (12 files)

  All `export function`/`export interface`/`export class` declarations moved to a single bottom `export { ... }` / `export type { ... }` block per file. Files touched: `pattern-tester.ts`, `path-policy.ts`, `wildcard-method-expand.ts`, `emitter.ts`, `prefix-factor.ts`, `factor-detect.ts`, `path-parser.ts`, `route-expand.ts`, `wildcard-prefix-index.ts`, `router.ts`, `pipeline/registration.ts`, `codegen/segment-compile.ts`, `tree/segment-tree.ts`.

  ### Circular dependency removal

  Extracted `SegmentNode` + `ParamSegment` interfaces from `src/tree/segment-tree.ts` into a new `src/tree/node-types.ts`. `segment-tree.ts` now imports the types from `./node-types` and re-exports them; `undo.ts` also imports from `./node-types`. Eliminates the type-only `segment-tree → undo → segment-tree` cycle that `dpdm` flagged.

  ### Test/spec import dedup

  - `src/builder/path-parser.spec.ts`, `src/builder/route-expand.spec.ts`, `src/router.spec.ts`: merged duplicate inline imports (one at top, one mid-file) into single top imports — fixes `import/no-duplicates` and `import/first`.

  ### Format pass

  `oxfmt` applied to every `.ts`, `.md`, `.json` in the monorepo. 204 files reformatted (printWidth 130, trailingComma all, sorted package.json scripts, sorted imports per group).

  ## Verification

  - `bunx tsc --noEmit -p packages/router/tsconfig.json` — 0 errors.
  - `bun test` (router-scoped) — 999 pass / 0 fail / 9533 expects.
  - `bunx oxlint packages/router` — 0 warnings / 0 errors.
  - `bunx dpdm packages/router/src/**/*.ts packages/router/index.ts` — no circular dependencies.
  - Bench worker smoke runs confirmed for `comparison.bench.ts`, `complex-shapes.bench.ts`, `cache-cardinality.bench.ts`, `walker-fallbacks.bench.ts`, `first-call-latency.ts`, `regression-snapshot.ts`, `router.bench.ts`, `100k-verification.ts`, `100k-external-correctness.ts`. `100k-gate-runner.ts` regex parser still matches `100k-verification.ts` output format.

  ## Known follow-ups (out of router scope)

  - `cors`, `multipart`, `rate-limiter`, `result`, `query-parser` still have lint violations (53 errors total across those packages). Pre-existing; not addressed in this PR. Tracking separately.
  - `knip` reports ~11 router exports + 9 router types as unused outside their own file. Most are internal helpers (`flushStaticBuffer`, `emitParamBranch`, etc.) — safe to delete or keep as internal-API surface. Decided not to remove now to avoid scope creep.
  - Pre-existing stale `dist/` artifacts in `packages/result` and `packages/shared` cause 26 cross-package test failures when running `bun test` from monorepo root. Unrelated; tracked separately.

## 0.2.3

### Patch Changes

- 5744dc2: Remove `stack` property from `Err` type. Result pattern represents expected failures where stack traces are unnecessary — error data alone should describe the cause and origin. This aligns with how Rust's `Result` and Go's `error` handle expected failures.

  BREAKING CHANGE: `Err` no longer has a `stack` property. Access `err().stack` will be `undefined`.

- Updated dependencies [5744dc2]
  - @zipbul/result@1.0.0

## 0.2.2

### Patch Changes

- 2ebbfa4: chore: remove sourcemap generation from build scripts
- Updated dependencies [2ebbfa4]
  - @zipbul/shared@0.0.11
  - @zipbul/result@0.1.7

## 0.2.1

### Patch Changes

- b6c0f72: docs: remove redundant Exports sections from READMEs
- Updated dependencies [b6c0f72]
  - @zipbul/shared@0.0.10
  - @zipbul/result@0.1.6

## 0.2.0

### Minor Changes

- cf5f313: Rewrite router internals from segment-based binary trie to character-level radix trie.
  - Character-level LCP-split radix nodes with per-method tree isolation
  - Iterative radix walker with monomorphic property access (no closure tree)
  - Inline path normalization (preNormalize + needsDeepNorm fast path)
  - PathParser replaces Processor pipeline for add-time normalization
  - MatchState pre-allocated with reuse across match() calls
  - Public API: value-or-throw with RouterError class (internal: Result<T,E>)
  - Cache: bitwise AND masking, hit/miss separation, freeze removal
  - Static routes: O(1) Map lookup
  - Tiered child dispatch and label comparison specialization at build time

### Patch Changes

- 665e37c: chore: quality audit across all public packages

  - Add `sideEffects: false` and `publishConfig.provenance` to all packages
  - Add `.npmignore` to all packages
  - Expand npm keywords for better discoverability
  - Use explicit named exports in barrel files (shared, cors)
  - Improve README descriptions, add Exports sections, fix inaccuracies
  - Add root `.editorconfig`
  - Add router to CI/CD pipeline

- Updated dependencies [665e37c]
  - @zipbul/shared@0.0.9
  - @zipbul/result@0.1.5
