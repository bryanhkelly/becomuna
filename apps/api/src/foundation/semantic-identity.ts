import { createHash } from 'node:crypto';

export type Json =
  null | boolean | number | string | Json[] | { [key: string]: Json };

export function canonicalJson(value: Json): string {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string'
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Nonfinite semantic number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const entries: string[] = [];
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(value, index))
        throw new Error('Sparse semantic array');
      entries.push(canonicalJson(value[index]!));
    }
    return '[' + entries.join(',') + ']';
  }
  if (
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error('Invalid semantic JSON');
  }
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key]!))
      .join(',') +
    '}'
  );
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function semanticDigest(
  schema: string,
  parents: readonly string[],
  content: Json,
): string {
  return sha256(canonicalJson({ schema, parents: [...parents], content }));
}
