import { describe, it, expect } from 'bun:test';
import * as fc from 'fast-check';

import type { MatchOutput } from '../../index';

import { Router, RouterError } from '../../index';

const URL_SAFE_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789-'.split('');
const ALPHA_CHARS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const ALPHANUM_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');

const segmentArb = fc
  .array(fc.constantFrom(...URL_SAFE_CHARS), { minLength: 1, maxLength: 20 })
  .map(chars => chars.join(''))
  .filter(s => /^[a-z]/.test(s));

const staticPathArb = fc.array(segmentArb, { minLength: 1, maxLength: 5 }).map(segments => '/' + segments.join('/'));

const methodArb = fc.constantFrom(
  'GET' as const,
  'POST' as const,
  'PUT' as const,
  'DELETE' as const,
  'PATCH' as const,
  'HEAD' as const,
  'OPTIONS' as const,
);

const paramNameArb = fc.array(fc.constantFrom(...ALPHA_CHARS), { minLength: 2, maxLength: 10 }).map(chars => chars.join(''));

const paramValueArb = fc.array(fc.constantFrom(...ALPHANUM_CHARS), { minLength: 1, maxLength: 20 }).map(chars => chars.join(''));

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS';

function dedupeRoutes(
  routes: ReadonlyArray<readonly [HttpMethod, string]>,
): Array<{ method: HttpMethod; path: string; value: number }> {
  const seen = new Set<string>();
  const uniqueRoutes: Array<{ method: HttpMethod; path: string; value: number }> = [];
  for (const [method, path] of routes) {
    const key = `${method}:${path}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueRoutes.push({ method, path, value: uniqueRoutes.length });
    }
  }
  return uniqueRoutes;
}

function expectMatchValue<T>(result: MatchOutput<T> | null, value: T): void {
  expect(result).not.toBeNull();
  const m = result!;
  expect(m.value).toBe(value);
}

function expectMatchParams(result: MatchOutput<string> | null, paramNames: string[], paramValues: string[]): void {
  expect(result).not.toBeNull();
  const m = result!;
  expect(m.value).toBe('handler');
  for (let i = 0; i < paramNames.length; i++) {
    expect(m.params[paramNames[i]!]).toBe(paramValues[i]);
  }
}

function expectIdenticalMatches(results: Array<MatchOutput<string> | null>): void {
  const first = results[0];
  expect(first).not.toBeNull();
  for (let i = 1; i < results.length; i++) {
    const current = results[i];
    expect(current).not.toBeNull();
    expect(current!.value).toBe(first!.value);
    expect(current!.params).toEqual(first!.params);
  }
}

function expectFuzzMatchShape(result: MatchOutput<string> | null): void {
  const checks = result === null ? [] : [result];
  for (const m of checks) {
    expect(m.value).toBeDefined();
    expect(m.params).toBeDefined();
    expect(m.meta).toBeDefined();
  }
}

describe('Router — property-based tests', () => {
  describe('round-trip invariant', () => {
    it('any route added via add() -> build() -> match() returns the registered value', () => {
      fc.assert(
        fc.property(fc.array(fc.tuple(methodArb, staticPathArb), { minLength: 1, maxLength: 20 }), routes => {
          const uniqueRoutes = dedupeRoutes(routes);

          const router = new Router<number>();

          for (const { method, path, value } of uniqueRoutes) {
            router.add(method, path, value);
          }

          router.build();

          for (const { method, path, value } of uniqueRoutes) {
            expectMatchValue(router.match(method, path), value);
          }
        }),
        { numRuns: 100 },
      );
    });
  });

  describe('params accuracy invariant', () => {
    it('match() result params contain the correct extracted values for parametric routes', () => {
      fc.assert(
        fc.property(
          fc
            .uniqueArray(paramNameArb, { minLength: 1, maxLength: 3, comparator: 'SameValue' })
            .chain(paramNames =>
              fc.tuple(
                fc.constant(paramNames),
                fc.tuple(...paramNames.map(() => paramValueArb)),
                fc.array(segmentArb, { minLength: 0, maxLength: 2 }),
              ),
            ),
          ([paramNames, paramValues, prefixSegments]) => {
            const templateParts = [...prefixSegments, ...paramNames.map(n => `:${n}`)];
            const template = '/' + templateParts.join('/');

            const concreteParts = [...prefixSegments, ...paramValues];
            const concretePath = '/' + concreteParts.join('/');

            const router = new Router<string>();
            router.add('GET', template, 'handler');
            router.build();

            const result = router.match('GET', concretePath);
            expectMatchParams(result, paramNames, paramValues);
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe('idempotency invariant', () => {
    it('matching the same path N times returns identical results', () => {
      fc.assert(
        fc.property(methodArb, staticPathArb, (method, path) => {
          const router = new Router<string>();
          router.add(method, path, 'stable-handler');
          router.build();

          const results: Array<MatchOutput<string> | null> = [];

          for (let i = 0; i < 5; i++) {
            const result = router.match(method, path);
            results.push(result);
          }

          expectIdenticalMatches(results);
        }),
        { numRuns: 100 },
      );
    });

    it('matching the same parametric path N times returns identical results', () => {
      fc.assert(
        fc.property(paramValueArb, paramValue => {
          const router = new Router<string>();
          router.add('GET', '/users/:id', 'user-handler');
          router.build();

          const concretePath = `/users/${paramValue}`;
          const results: Array<MatchOutput<string> | null> = [];

          for (let i = 0; i < 5; i++) {
            const result = router.match('GET', concretePath);
            results.push(result);
          }

          expectIdenticalMatches(results);
        }),
        { numRuns: 100 },
      );
    });
  });

  describe('no-crash fuzz invariant', () => {
    it('any arbitrary string passed to match() does not crash', () => {
      const router = new Router<string>();
      router.add('GET', '/users', 'users');
      router.add('GET', '/users/:id', 'user');
      router.add('GET', '/files/*path', 'files');
      router.add('POST', '/data', 'data');
      router.build();

      fc.assert(
        fc.property(fc.string({ unit: 'grapheme', minLength: 0, maxLength: 500 }), arbitraryPath => {
          try {
            expectFuzzMatchShape(router.match('GET', arbitraryPath));
          } catch (e) {
            expect(e).toBeInstanceOf(RouterError);
            const err = e as RouterError;
            expect(typeof err.data.kind).toBe('string');
            expect(typeof err.data.message).toBe('string');
          }
        }),
        { numRuns: 100 },
      );
    });

    it('arbitrary strings with special characters never cause unhandled exceptions', () => {
      const router = new Router<string>();
      router.add('GET', '/api/:version/resource', 'resource');
      router.add('GET', '/static/file', 'static');
      router.build();

      fc.assert(
        fc.property(
          fc.oneof(
            fc.string({ unit: 'grapheme', maxLength: 200 }).map(s => '/' + encodeURIComponent(s)),
            fc
              .array(fc.string({ unit: 'grapheme', minLength: 0, maxLength: 50 }), { minLength: 1, maxLength: 10 })
              .map(parts => '/' + parts.join('/')),
            fc
              .array(fc.constantFrom('a', '/', ':', '*', '.', '-', '%', '2', 'F'), {
                minLength: 100,
                maxLength: 500,
              })
              .map(chars => chars.join('')),
            fc.string({ minLength: 1, maxLength: 200 }),
          ),
          fuzzPath => {
            try {
              router.match('GET', fuzzPath);
            } catch (e) {
              expect(e).toBeInstanceOf(RouterError);
            }
          },
        ),
        { numRuns: 100 },
      );
    });
  });
});
