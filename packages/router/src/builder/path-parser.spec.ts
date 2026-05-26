import { describe, it, expect } from 'bun:test';

import type { PathPart } from '../tree';
import type { PathParserConfig } from './path-parser';

import { expectOk, expectErrData } from '../../test/test-utils';
import { PathPartType, WildcardOrigin } from '../tree';
import { RouterErrorKind } from '../types';
import { PathParser } from './path-parser';

function defaultConfig(overrides: Partial<PathParserConfig> = {}): PathParserConfig {
  return {
    caseSensitive: true,
    ignoreTrailingSlash: true,
    ...overrides,
  };
}

function parse(path: string, config?: Partial<PathParserConfig>) {
  const parser = new PathParser(defaultConfig(config));
  return parser.parse(path);
}

describe('PathParser', () => {
  describe('basic validation', () => {
    it('should reject empty path', () => {
      const result = parse('');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.PathMissingLeadingSlash);
    });

    it('should reject path not starting with /', () => {
      const result = parse('users');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.PathMissingLeadingSlash);
    });

    it('should accept root path /', () => {
      const result = parse('/');
      const ok = expectOk(result);
      expect(ok.normalized).toBe('/');
      expect(ok.isDynamic).toBe(false);
      expect(ok.parts).toEqual([{ type: PathPartType.Static, value: '/', segments: [] }]);
    });
  });

  describe('static paths', () => {
    it('should parse simple static path', () => {
      const result = parse('/users');
      const ok = expectOk(result);
      expect(ok.normalized).toBe('/users');
      expect(ok.isDynamic).toBe(false);
      expect(ok.parts).toEqual([{ type: PathPartType.Static, value: '/users', segments: ['users'] }]);
    });

    it('should parse multi-segment static path', () => {
      const result = parse('/api/v1/users');
      const ok = expectOk(result);
      expect(ok.normalized).toBe('/api/v1/users');
      expect(ok.parts).toEqual([{ type: PathPartType.Static, value: '/api/v1/users', segments: ['api', 'v1', 'users'] }]);
    });

    it('should reject repeated slashes that create empty segments', () => {
      for (const path of ['/api//users', '//', '/a///b']) {
        const result = parse(path);
        const data = expectErrData(result);
        expect(data.kind).toBe(RouterErrorKind.PathEmptySegment);
      }
    });
  });

  describe('param paths', () => {
    it('should parse single param', () => {
      const result = parse('/users/:id');
      const ok = expectOk(result);
      expect(ok.isDynamic).toBe(true);
      expect(ok.parts).toEqual([
        { type: PathPartType.Static, value: '/users/', segments: ['users'] },
        { type: PathPartType.Param, name: 'id', pattern: null, optional: false },
      ]);
    });

    it('should parse multiple params', () => {
      const result = parse('/users/:userId/posts/:postId');
      const ok = expectOk(result);
      expect(ok.isDynamic).toBe(true);
      expect(ok.parts.length).toBe(4);
      expect(ok.parts[1]).toEqual({ type: PathPartType.Param, name: 'userId', pattern: null, optional: false });
      expect(ok.parts[3]).toEqual({ type: PathPartType.Param, name: 'postId', pattern: null, optional: false });
    });

    it('should parse param with regex pattern', () => {
      const result = parse('/users/:id(\\d+)');
      const ok = expectOk(result);
      expect(ok.isDynamic).toBe(true);
      const paramPart = ok.parts.find(p => p.type === PathPartType.Param) as Extract<PathPart, { type: PathPartType.Param }>;
      expect(paramPart.name).toBe('id');
      expect(paramPart.pattern).toBe('\\d+');
    });

    it('should reject anchored regex pattern sources at parse time', () => {
      const result = parse('/users/:id(^\\d+$)');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should parse optional param', () => {
      const result = parse('/users/:id?');
      const ok = expectOk(result);
      const paramPart = ok.parts.find(p => p.type === PathPartType.Param) as Extract<PathPart, { type: PathPartType.Param }>;
      expect(paramPart.optional).toBe(true);
    });

    it('should reject duplicate param names', () => {
      const result = parse('/users/:id/posts/:id');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.ParamDuplicate);
    });

    it('should reject empty param name', () => {
      const result = parse('/users/:');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should reject unclosed regex pattern', () => {
      const result = parse('/users/:id(\\d+');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should accept the boundary characters of each valid param-name range (A Z a z 0 9 _)', () => {
      // Non-first chars exercise the letter/digit/underscore range edges:
      // 'A'=65 'Z'=90 'a'=97 'z'=122 '0'=48 '9'=57 '_'=95.
      for (const name of ['idA', 'idZ', 'ida', 'idz', 'id0', 'id9', 'id_']) {
        const ok = expectOk(parse(`/x/:${name}`));
        const paramPart = ok.parts.find(p => p.type === PathPartType.Param) as Extract<PathPart, { type: PathPartType.Param }>;
        expect(paramPart.name).toBe(name);
      }
    });

    it('should reject whitespace-only regex `(   )` as parse error', () => {
      const result = parse('/users/:id(   )');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });
  });

  describe('wildcard paths', () => {
    it('should parse star wildcard', () => {
      const result = parse('/files/*path');
      const ok = expectOk(result);
      expect(ok.isDynamic).toBe(true);
      expect(ok.parts[ok.parts.length - 1]).toEqual({
        type: PathPartType.Wildcard,
        name: 'path',
        origin: WildcardOrigin.Star,
      });
    });

    it('should parse multi wildcard with +', () => {
      const result = parse('/files/*path+');
      const ok = expectOk(result);
      expect(ok.parts[ok.parts.length - 1]).toEqual({
        type: PathPartType.Wildcard,
        name: 'path',
        origin: WildcardOrigin.Multi,
      });
    });

    it('should use * as default wildcard name', () => {
      const result = parse('/files/*');
      const ok = expectOk(result);
      expect(ok.parts[ok.parts.length - 1]).toEqual({
        type: PathPartType.Wildcard,
        name: '*',
        origin: WildcardOrigin.Star,
      });
    });

    it('should reject wildcard not at last segment', () => {
      const result = parse('/files/*path/extra');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should reject :name+ colon-form wildcard sugar (use *name+ instead)', () => {
      const result = parse('/files/:path+');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should reject :name* colon-form wildcard sugar (use *name instead)', () => {
      const result = parse('/files/:path*');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should reject :name+ not at last segment', () => {
      const result = parse('/files/:path+/extra');
      const data = expectErrData(result);
      expect(data.kind).toBe(RouterErrorKind.RouteParse);
    });

    it('should reject mixed optional and wildcard decorators', () => {
      for (const path of ['/:a+?', '/:a*?', '/:a?+', '/:a?*']) {
        const result = parse(path);
        const data = expectErrData(result);
        expect([RouterErrorKind.RouteParse, RouterErrorKind.PathQuery]).toContain(data.kind);
      }
    });
  });

  describe('normalization', () => {
    it('should case-fold static segments when caseSensitive=false', () => {
      const result = parse('/Users/Profile', { caseSensitive: false });
      const ok = expectOk(result);
      expect(ok.normalized).toBe('/users/profile');
    });

    it('should preserve param name case when caseSensitive=false', () => {
      const result = parse('/users/:UserId', { caseSensitive: false });
      const ok = expectOk(result);
      const paramPart = ok.parts.find(p => p.type === PathPartType.Param) as Extract<PathPart, { type: PathPartType.Param }>;
      expect(paramPart.name).toBe('UserId');
    });

    it('should remove trailing slash when ignoreTrailingSlash=true', () => {
      const result = parse('/users/', { ignoreTrailingSlash: true });
      const ok = expectOk(result);
      expect(ok.normalized).toBe('/users');
    });
  });

  describe('regex pattern body — router accepts any syntactically valid regex', () => {
    it('accepts a vulnerable nested-quantifier pattern (user responsibility)', () => {
      const result = parse('/test/:val((?:a+)+)');
      expectOk(result);
    });

    it('accepts a backreference pattern (user responsibility)', () => {
      const result = parse('/test/:val((?:\\w+)\\1)');
      expectOk(result);
    });

    it('accepts a standard digit-only constraint', () => {
      const result = parse('/test/:val(\\d+)');
      expectOk(result);
    });
  });
});
