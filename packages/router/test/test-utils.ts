import { isErr, type Err, type Result } from '@zipbul/result';
import { expect } from 'bun:test';

import type { Router } from '../src/router';
import type { MatchOutput, RouterErrorData } from '../src/types';

import { getRouterInternals } from '../internal';
import { RouterError } from '../src/error';
import { RouterErrorKind } from '../src/types';

export function expectOk<T>(result: Result<T, unknown>): T {
  if (isErr(result)) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(result.data)}`);
  }
  return result;
}

export function expectErrData<T, E>(result: T | Err<E>): E {
  if (!isErr<E>(result)) {
    throw new Error('Expected Err, got Ok value');
  }
  return result.data;
}

export function expectErrorKind<K extends RouterErrorKind>(
  data: RouterErrorData,
  kind: K,
): Extract<RouterErrorData, { kind: K }> {
  expect(data.kind).toBe(kind);
  if (data.kind !== kind) {
    throw new Error(`Expected error kind ${kind}, got ${data.kind}`);
  }
  return data as Extract<RouterErrorData, { kind: K }>;
}

export function expectMatch<T>(output: MatchOutput<T> | null): MatchOutput<T> {
  if (output === null) {
    throw new Error('Expected a match, got null');
  }
  return output;
}

export function expectErrorData(value: unknown): RouterErrorData {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    throw new Error('Expected RouterErrorData, got a non-error value');
  }
  return value as RouterErrorData;
}

export function expectNotErrorData<T extends object>(value: T | RouterErrorData): T {
  expect(value).not.toHaveProperty('kind');
  if ('kind' in value) {
    throw new Error(`Expected a non-error value, got RouterErrorData: ${JSON.stringify(value)}`);
  }
  return value as T;
}

export function expectNotAlias<T>(value: T | 'alias'): T {
  expect(value).not.toBe('alias');
  if (value === 'alias') {
    throw new Error("Expected a non-'alias' value, got 'alias'");
  }
  return value;
}

export function expectDefined<T>(value: T | undefined): T {
  expect(value).toBeDefined();
  if (value === undefined) {
    throw new Error('Expected a defined value, got undefined');
  }
  return value;
}

export function catchRouterError(fn: () => void): RouterError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(RouterError);
    return e as RouterError;
  }
  throw new Error('Expected RouterError to be thrown');
}

export function firstBuildIssue<T>(router: Router<T>): RouterErrorData {
  const err = catchRouterError(() => router.build());
  expect(err.data.kind).toBe(RouterErrorKind.RouteValidation);
  if (err.data.kind !== RouterErrorKind.RouteValidation) {
    throw err;
  }
  return err.data.errors[0]!.error;
}

export function expectObject<T>(value: string | T): T {
  if (typeof value === 'string') {
    throw new Error(`Expected object, got string: ${value}`);
  }
  return value;
}

export function getRegistrationSnapshot<T>(router: Router<T>): {
  handlers: T[];
  terminalSlab: Int32Array;
  segmentTrees: ReadonlyArray<unknown>;
  staticByMethod: ReadonlyArray<unknown>;
} {
  const internals = getRouterInternals(router);
  const snap = (
    internals.registration as unknown as {
      snapshot: {
        handlers: T[];
        terminalSlab: Int32Array;
        segmentTrees: ReadonlyArray<unknown>;
        staticByMethod: ReadonlyArray<unknown>;
      } | null;
    }
  ).snapshot;
  if (snap === null) {
    throw new Error('Router not built — snapshot unavailable');
  }
  return snap;
}
