---
"@zipbul/router": minor
---

Fix a broken published build and several match-time correctness defects.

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
