import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

export const rendererVersion = '0.1.0';
export const sha256 = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');

/** Exact bytes, rather than a mutable version name, identify the renderer. */
export function rendererIdentity() {
  return {
    version: rendererVersion,
    schemaSha256: sha256(
      readFileSync(new URL('./schema.json', import.meta.url)),
    ),
    rendererSha256: sha256(
      readFileSync(new URL('./renderer.mjs', import.meta.url)),
    ),
    bindingSha256: sha256(
      readFileSync(new URL('./snapshot.mjs', import.meta.url)),
    ),
    identitySha256: sha256(
      readFileSync(new URL('./identity.mjs', import.meta.url)),
    ),
  };
}

export function canonicalJson(value) {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const entries = [];
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) throw new Error('Sparse JSON array');
      entries.push(canonicalJson(value[i]));
    }
    return '[' + entries.join(',') + ']';
  }
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('Expected plain JSON');
  }
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key]))
      .join(',') +
    '}'
  );
}

export function exactRecord(value, keys, label) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  ) {
    throw new Error('Invalid ' + label);
  }
}

export const isDigest = (value) =>
  typeof value === 'string' && value.length === 64 && /^[a-f0-9]+$/.test(value);
export const isIdentifier = (value) =>
  typeof value === 'string' &&
  value.length <= 64 &&
  /^[a-z][a-z0-9-]*$/.exec(value)?.[0] === value;
export const isSourceRevision = (value) =>
  typeof value === 'string' && value.length === 40 && /^[a-f0-9]+$/.test(value);
export const isVersion = (value) =>
  typeof value === 'string' &&
  value.length <= 40 &&
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(value)?.[0] ===
    value;
