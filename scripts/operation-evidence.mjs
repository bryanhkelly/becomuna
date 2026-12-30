/**
 * Compares what the API integration run really exercised with every canonical
 * operation. Each needs one accepted and one refused request. Operations still
 * short of that are listed in operation-evidence-gaps.json, which may only
 * shrink: a new operation arrives with its tests.
 *
 *   node scripts/operation-evidence.mjs <directory> [--write]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const gapsFile = new URL('./operation-evidence-gaps.json', import.meta.url);
const contract = new URL(
  '../packages/contracts/openapi/openapi.json',
  import.meta.url,
);
const methods = ['get', 'put', 'post', 'patch', 'delete'];

export function contractOperations(openapi) {
  const isPublic = (operation) =>
    (operation.security ?? openapi.security ?? []).length === 0;
  return Object.values(openapi.paths).flatMap((path) =>
    methods.flatMap((method) =>
      path[method]
        ? [
            {
              id: path[method].operationId,
              module: path[method].tags?.[0] ?? 'Other',
              // A public read has nobody to refuse.
              open: method === 'get' && isPublic(path[method]),
              // A public command has nobody to refuse either; it refuses what
              // was sent, for a reason the API states.
              publicCommand: method !== 'get' && isPublic(path[method]),
            },
          ]
        : [],
    ),
  );
}

/** Lines are `<operationId> <status>`. */
export function answeredOperations(lines) {
  const answered = {
    accepted: new Set(),
    refused: new Set(),
    unprocessable: new Set(),
  };
  for (const line of lines) {
    const [id, status] = line.split(' ');
    if (/^2\d\d$/.test(status)) answered.accepted.add(id);
    if (/^40[134]$/.test(status)) answered.refused.add(id);
    if (status === '422') answered.unprocessable.add(id);
  }
  return answered;
}

/** Operation ids by module that lack an accepted or a refused request. */
export function evidenceGaps(operations, answered) {
  const gaps = { accepted: {}, refused: {} };
  for (const { id, module, open, publicCommand } of operations) {
    if (!answered.accepted.has(id)) (gaps.accepted[module] ??= []).push(id);
    const refused =
      answered.refused.has(id) ||
      (publicCommand && answered.unprocessable.has(id));
    if (!open && !refused) (gaps.refused[module] ??= []).push(id);
  }
  for (const kind of Object.keys(gaps)) {
    gaps[kind] = Object.fromEntries(
      Object.entries(gaps[kind])
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([module, ids]) => [module, ids.sort()]),
    );
  }
  return gaps;
}

export function compareGaps(known, current) {
  const list = (gaps, kind) => new Set(Object.values(gaps[kind]).flat());
  const missing = [];
  const closed = [];
  for (const kind of ['accepted', 'refused']) {
    const before = list(known, kind);
    const now = list(current, kind);
    for (const id of now) if (!before.has(id)) missing.push(`${id}: ${kind}`);
    for (const id of before) if (!now.has(id)) closed.push(`${id}: ${kind}`);
  }
  return { missing, closed };
}

function main() {
  const [directory, write] = process.argv.slice(2);
  if (!directory) throw new Error('Name the recorded evidence directory.');
  const lines = readdirSync(directory).flatMap((file) =>
    readFileSync(join(directory, file), 'utf8').split('\n').filter(Boolean),
  );
  const operations = contractOperations(
    JSON.parse(readFileSync(contract, 'utf8')),
  );
  const gaps = evidenceGaps(operations, answeredOperations(lines));
  const count = (kind) => Object.values(gaps[kind]).flat().length;
  process.stdout.write(
    `${operations.length} operations; ${count('accepted')} without an accepted request, ${count('refused')} without a refused one.\n`,
  );
  if (write === '--write') {
    writeFileSync(gapsFile, JSON.stringify(gaps, null, 2) + '\n');
    return;
  }
  const { missing, closed } = compareGaps(
    JSON.parse(readFileSync(gapsFile, 'utf8')),
    gaps,
  );
  if (closed.length)
    process.stdout.write(
      `Now covered; remove from operation-evidence-gaps.json:\n  ${closed.join('\n  ')}\n`,
    );
  if (missing.length) {
    process.stderr.write(
      `No integration test sent this kind of request:\n  ${missing.join('\n  ')}\n`,
    );
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
