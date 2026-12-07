// Small type guards for values from outside (JSON bodies, stored jsonb, model output). They narrow
// `unknown` without casting; anything that does not match is treated as missing by the caller.

/** A plain object whose fields can be read as `unknown`. Arrays and null are not records. */
export function isRecord(x: unknown): x is Readonly<Record<string, unknown>> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Field `k` of `x` when `x` is a record, otherwise undefined. */
export function field(x: unknown, k: string): unknown {
  return isRecord(x) ? x[k] : undefined;
}

/** The value as a string when it is one, otherwise undefined. */
export function str(x: unknown): string | undefined {
  return typeof x === 'string' ? x : undefined;
}

/** The value as a finite or non-finite number when it is one, otherwise undefined. */
export function num(x: unknown): number | undefined {
  return typeof x === 'number' ? x : undefined;
}

/** The value when it is an array, otherwise an empty array. */
export function arr(x: unknown): readonly unknown[] {
  return Array.isArray(x) ? x : [];
}

/** `String(x)` for values that have a sensible text form; '' for null, undefined, objects and arrays. */
export function text(x: unknown): string {
  if (typeof x === 'string') return x;
  if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'bigint') return String(x);
  return '';
}

/** The error message of a thrown value. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : text(e);
}

/** JavaScript truthiness for an unchecked value, spelled out. */
export function isTruthy(x: unknown): boolean {
  if (x === undefined || x === null || x === false || x === '' || x === 0 || x === 0n) return false;
  return !(typeof x === 'number' && Number.isNaN(x));
}

/** `String(x || '')` for an unchecked value: every falsy value gives '', objects give ''. */
export function textOr(x: unknown): string {
  return isTruthy(x) ? text(x) : '';
}

/** NaN counts as 0, the way `Number(x) || 0` treats it. */
export function orZero(n: number): number {
  return Number.isNaN(n) ? 0 : n;
}

/** The first comparator result that is not 0 (or NaN): `a || b || c` for sort comparators. */
export function firstNonZero(...results: readonly number[]): number {
  return results.find((r) => r !== 0 && !Number.isNaN(r)) ?? 0;
}
