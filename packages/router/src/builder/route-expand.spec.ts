import { describe, it, expect } from 'bun:test';

import type { PathPart } from '../tree';

import { expectDefined } from '../../test/test-utils';
import { PathPartType } from '../tree';
import { expandOptional, MAX_OPTIONAL_SEGMENTS_PER_ROUTE } from './route-expand';

type ParamPart = Extract<PathPart, { type: PathPartType.Param }>;

function isNamedParam(p: PathPart, name: string): p is ParamPart {
  return p.type === PathPartType.Param && p.name === name;
}

const param = (name: string, optional = false): PathPart => ({
  type: PathPartType.Param,
  name,
  pattern: null,
  optional,
});

const staticPart = (value: string): PathPart => {
  const body = value.length > 1 ? value.slice(1) : '';
  const rawSegments = body === '' ? [] : body.split('/');
  const segments = rawSegments.length > 0 && rawSegments[rawSegments.length - 1] === '' ? rawSegments.slice(0, -1) : rawSegments;
  return { type: PathPartType.Static, value, segments };
};

describe('expandOptional — no optionals', () => {
  it('should pass parts through unchanged', () => {
    const parts: PathPart[] = [staticPart('/users/'), param('id')];

    const result = expandOptional(parts);

    expect(result).toEqual([{ parts, isOptionalExpansion: false }]);
  });
});

describe('expandOptional — 2^N expansion', () => {
  it('should produce 2^N variants for N optionals', () => {
    const parts: PathPart[] = [staticPart('/'), param('a', true), staticPart('/'), param('b', true)];

    const result = expandOptional(parts);

    expect(result.length).toBe(4);
  });

  it('should keep the mid-position N=1 i18n shape to exactly 2 variants', () => {
    const parts: PathPart[] = [staticPart('/'), param('lang', true), staticPart('/posts')];

    const result = expandOptional(parts);

    expect(result.length).toBe(2);
    expect(result[0]!.parts).toEqual([staticPart('/'), param('lang'), staticPart('/posts')]);
    expect(result[1]!.parts).toEqual([staticPart('/posts')]);
  });

  it('should honor MAX_OPTIONAL_SEGMENTS_PER_ROUTE at the boundary (exactly 2^N variants)', () => {
    const parts: PathPart[] = [
      staticPart('/'),
      ...Array.from({ length: MAX_OPTIONAL_SEGMENTS_PER_ROUTE }, (_, i) => param(`p${i}`, true)),
    ];
    const result = expandOptional(parts);
    expect(result.length).toBe(1 << MAX_OPTIONAL_SEGMENTS_PER_ROUTE);
  });

  it('should mark optionals as required (optional=false) inside each variant for insertion', () => {
    const parts: PathPart[] = [staticPart('/'), param('id', true)];

    const result = expandOptional(parts);

    const fullVariant = result[0]!;
    const idPart = expectDefined(fullVariant.parts.find(p => isNamedParam(p, 'id')));
    expect(idPart.optional).toBe(false);
  });
});

describe('expandOptional — drop-time slash trim', () => {
  it('should trim trailing slash of preceding static when optional is dropped', () => {
    const parts: PathPart[] = [staticPart('/users/'), param('id', true)];

    const result = expandOptional(parts);

    const dropped = result[1]!.parts;
    expect(dropped).toEqual([{ type: PathPartType.Static, value: '/users', segments: ['users'] }]);
  });

  it('should pop the static entirely when trim leaves an empty value', () => {
    const parts: PathPart[] = [staticPart('/'), param('id', true)];

    const result = expandOptional(parts);

    expect(result[1]!.parts).toEqual([{ type: PathPartType.Static, value: '/', segments: [] }]);
  });
});

describe('expandOptional — post-merge `//` collapse', () => {
  it('should collapse `//` produced by joining two static parts', () => {
    const parts: PathPart[] = [staticPart('/a/'), param('x', true), staticPart('/b')];

    const result = expandOptional(parts);

    const dropped = result[1]!.parts;
    expect(dropped).toEqual([{ type: PathPartType.Static, value: '/a/b', segments: ['a', 'b'] }]);
  });

  it('should not leave a trailing empty segment when a kept param follows a merged static', () => {
    const parts: PathPart[] = [staticPart('/a/'), param('v', true), staticPart('/users/'), param('id', true)];

    const result = expandOptional(parts);

    // result[1] drops the first optional (v) and keeps id: merged static + kept param.
    expect(result[1]!.parts).toEqual([{ type: PathPartType.Static, value: '/a/users/', segments: ['a', 'users'] }, param('id')]);
  });

  it('should preserve a non-trailing-slash static when an adjacent optional is dropped', () => {
    const parts: PathPart[] = [staticPart('/users'), param('id', true)];

    const result = expandOptional(parts);

    expect(result[1]!.parts).toEqual([staticPart('/users')]);
  });
});
