import { describe, expect, it } from 'bun:test';

import { Router } from '../../src/router';
import { expectMatch } from '../test-utils';

type InterleaveProbe = { path: string; value: string; paramKey: string; param: string };

const interleaveBuilders: ReadonlyArray<(i: number) => InterleaveProbe> = [
  i => ({ path: `/users/${i}`, value: 'user', paramKey: 'id', param: String(i) }),
  i => ({ path: `/posts/slug-${i}`, value: 'post', paramKey: 'slug', param: `slug-${i}` }),
  i => ({ path: `/files/${i}/tail`, value: 'file', paramKey: 'path', param: `${i}/tail` }),
];

function interleaveProbe(i: number): InterleaveProbe {
  return interleaveBuilders[i % interleaveBuilders.length]!(i);
}

async function interleavedMatch(r: Router<string>, probe: InterleaveProbe): Promise<{ value: string; param: string }> {
  await Promise.resolve();
  const m = expectMatch(r.match('GET', probe.path));
  return { value: m.value, param: m.params[probe.paramKey]! };
}

const staticDynamicBuilders: ReadonlyArray<{ path: (i: number) => string; value: string }> = [
  { path: () => '/health', value: 'static' },
  { path: i => `/users/${i}`, value: 'dynamic' },
];

function staticDynamicProbe(i: number): { path: (i: number) => string; value: string } {
  return staticDynamicBuilders[i % staticDynamicBuilders.length]!;
}

async function staticDynamicMatch(r: Router<string>, i: number): Promise<string> {
  await Promise.resolve();
  return expectMatch(r.match('GET', staticDynamicProbe(i).path(i))).value;
}

describe('router is safe under concurrent async match() calls (cooperative)', () => {
  it('handles 1000 interleaved Promise-wrapped match() calls without losing results', async () => {
    const r = new Router<string>();
    r.add('GET', '/users/:id', 'user');
    r.add('GET', '/posts/:slug', 'post');
    r.add('GET', '/files/*path', 'file');
    r.build();

    const probes = Array.from({ length: 1000 }, (_, i) => interleaveProbe(i));
    const results = await Promise.all(probes.map(probe => interleavedMatch(r, probe)));

    for (let i = 0; i < results.length; i++) {
      expect(results[i]!.value).toBe(probes[i]!.value);
      expect(results[i]!.param).toBe(probes[i]!.param);
    }
  });

  it('static and dynamic match() interleaved keep returning correct outputs', async () => {
    const r = new Router<string>();
    r.add('GET', '/health', 'static');
    r.add('GET', '/users/:id', 'dynamic');
    r.build();

    const N = 500;
    const out = await Promise.all(Array.from({ length: N }, (_, i) => staticDynamicMatch(r, i)));

    for (let i = 0; i < N; i++) {
      expect(out[i]).toBe(staticDynamicProbe(i).value);
    }
  });
});

describe('built router exposes a read-only contract', () => {
  it('rejects further add()/addAll() after build() with router-sealed', () => {
    const r = new Router<string>();
    r.add('GET', '/x', 'x');
    r.build();
    expect(() => r.add('GET', '/y', 'y')).toThrow();
    expect(() => r.addAll([['POST', '/z', 'z']])).toThrow();
  });

  it('a second build() returns the same router instance (idempotent)', () => {
    const r = new Router<string>();
    r.add('GET', '/x', 'x');
    const ret1 = r.build();
    const ret2 = r.build();
    expect(ret1).toBe(ret2);
  });

  it('static MatchOutput is the same frozen reference across repeat matches', () => {
    const r = new Router<string>();
    r.add('GET', '/health', 'h');
    r.build();
    const a = expectMatch(r.match('GET', '/health'));
    const b = expectMatch(r.match('GET', '/health'));
    expect(a).toBe(b);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it('dynamic MatchOutput.params is frozen — caller mutation throws', () => {
    const r = new Router<string>();
    r.add('GET', '/users/:id', 'u');
    r.build();
    const m = expectMatch(r.match('GET', '/users/42'));
    expect(Object.isFrozen(m.params)).toBe(true);
    expect(() => {
      (m.params as Record<string, unknown>)['injected'] = 'evil';
    }).toThrow();
  });

  it('Router instance is frozen after build() — no field rewrites possible', () => {
    const r = new Router<string>();
    expect(Object.isFrozen(r)).toBe(false);
    r.add('GET', '/x', 'x');
    r.build();
    expect(Object.isFrozen(r)).toBe(true);
  });
});

describe('non-contract: cross-isolate safety', () => {
  it('documents that a single Router is single-isolate by design (no shared-state guarantee across workers)', () => {
    const r = new Router<string>();
    r.add('GET', '/x', 'x');
    r.build();
    expect(r.match('GET', '/x')?.value).toBe('x');
  });
});
