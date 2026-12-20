import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// A page size above an endpoint's maximum fails validation before the read
// runs, so the whole screen shows "The request could not be validated."
// (the calendar asked organization events for 100 against a maximum of 99).

type Parameter = {
  $ref?: string;
  name?: string;
  in?: string;
  schema?: { maximum?: number };
};
type OpenApi = {
  paths: Record<string, Record<string, { parameters?: Parameter[] }>>;
  components: { parameters?: Record<string, Parameter> };
};

const root = new URL('../../../', import.meta.url);
const contract = JSON.parse(
  readFileSync(
    new URL('packages/contracts/openapi/openapi.json', root),
    'utf8',
  ),
) as OpenApi;

function limitMaximum(path: string, method: string): number | undefined {
  const operation = contract.paths[path]?.[method];
  for (const parameter of operation?.parameters ?? []) {
    const resolved = parameter.$ref
      ? contract.components.parameters?.[parameter.$ref.split('/').pop() ?? '']
      : parameter;
    if (resolved?.name === 'limit' && resolved.in === 'query') {
      return resolved.schema?.maximum;
    }
  }
  return undefined;
}

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

void test('every literal page size is within its endpoint maximum', () => {
  const call = /\.(GET|POST)\(\s*'(\/api\/v1\/[^']+)'/g;
  const over: string[] = [];
  let checked = 0;
  for (const file of sources(fileURLToPath(new URL('apps/web/src', root)))) {
    const text = readFileSync(file, 'utf8');
    const calls = [...text.matchAll(call)];
    calls.forEach((match, index) => {
      const start = match.index + match[0].length;
      const end = calls[index + 1]?.index ?? text.length;
      const limit = /\blimit:\s*(\d+)\b/.exec(text.slice(start, end));
      const maximum = limitMaximum(
        match[2] ?? '',
        (match[1] ?? '').toLowerCase(),
      );
      if (!limit || maximum === undefined) return;
      checked += 1;
      if (Number(limit[1]) > maximum) {
        over.push(`${file}: ${match[2]} limit ${limit[1]} > ${maximum}`);
      }
    });
  }
  assert.ok(checked > 10, `only ${checked} page sizes were found`);
  assert.deepEqual(over, []);
});
