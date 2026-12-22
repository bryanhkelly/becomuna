import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, existsSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const statePath = 'docs/development/STATE.json';
const productDir = 'docs/product/';
const workDir = 'docs/development/work/';
const logDir = 'docs/development/log/';
const productSections = [
  'Purpose',
  'Actors',
  'Capabilities',
  'Business rules',
  'Lifecycle',
  'Authorization',
  'Dependencies',
  'Implementation',
  'Acceptance',
  'Limitations',
];
const logSections = [
  'Meaningful changes',
  'Verification',
  'Remaining work',
  'References',
];
const workStatuses = new Set(['queued', 'in_progress', 'blocked']);
const identifier = /^WS-[A-Z0-9-]+$/;

function sections(source) {
  return new Set(
    [...source.matchAll(/^## ([^\r\n]+)$/gm)].map((match) => match[1]),
  );
}

export function relativeLinks(source) {
  const prose = source
    .replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm, '')
    .replace(/^~~~[^\n]*\n[\s\S]*?^~~~[^\n]*$/gm, '')
    .replace(/<!--[^]*?-->/g, '')
    .replace(/`[^`\n]+`/g, '');
  const links = [
    ...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g),
    ...prose.matchAll(/^\[[^\]]+\]:\s+(\S+)/gm),
  ];
  return links
    .map((match) => match[1].replace(/^<|>$/g, '').split('#')[0])
    .filter((link) => link && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(link));
}

const manifestPath = 'packages/database/schema/migrations/manifest.json';
const sequencePath = 'docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md';

function stateStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value))
    for (const item of value) stateStrings(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) stateStrings(item, out);
  return out;
}

/** Migration ids a clause names, expanding "0131 to 0133" and "0107 through 0130". */
function clauseIds(clause) {
  const ids = new Set();
  for (const match of clause.matchAll(
    /\b(\d{4})\b(?:-[a-z0-9-]+)?\s+(?:to|through)\s+\b(\d{4})\b/g,
  )) {
    const from = Number(match[1]);
    const to = Number(match[2]);
    if (to >= from && to - from < 200)
      for (let id = from; id <= to; id++) ids.add(id);
  }
  for (const match of clause.matchAll(/\b(\d{4})\b/g)) {
    const id = Number(match[1]);
    if (id > 0 && id < 9000) ids.add(id);
  }
  return [...ids];
}

/**
 * STATE.json repeats migration facts in prose that several sessions edit.
 * Check them against the manifest (registered) and the primary migration
 * sequence ("Allocated and applied"), which are the authorities.
 */
export function validateStateMigrations(state, read, known) {
  const errors = [];
  if (!known.has(manifestPath) || !known.has(sequencePath)) return errors;
  let registered;
  try {
    registered = JSON.parse(read(manifestPath)).migrations.map((item) =>
      Number(String(item.version).slice(0, 4)),
    );
  } catch {
    return [manifestPath + ': invalid manifest'];
  }
  const lastRegistered = Math.max(...registered);
  const nextId = lastRegistered + 1;
  const sequence = read(sequencePath);
  // An entry counts as applied when its label says so, or when an
  // "Allocated" entry states "Applied to primary" (without "not", and not
  // as a possibility such as "may be applied to primary before ...").
  const appliedIds = [
    ...sequence.matchAll(/^\*\*Allocated( and applied)?:\*\* `(\d{4})-(.*)$/gm),
  ]
    .filter(
      (match) =>
        match[1] || /(?<!(?:not|be) )\bApplied to primary\b/i.test(match[3]),
    )
    .map((match) => Number(match[2]));
  const lastApplied = appliedIds.length ? Math.max(...appliedIds) : 0;
  const sequenceNext = sequence.match(/^\*\*Next manifest id:\*\* `(\d{4})`/m);
  if (sequenceNext && Number(sequenceNext[1]) !== nextId)
    errors.push(
      sequencePath +
        ': next manifest id ' +
        sequenceNext[1] +
        ' but the manifest ends at ' +
        String(lastRegistered).padStart(4, '0'),
    );
  const pad = (id) => String(id).padStart(4, '0');
  for (const text of stateStrings(state)) {
    for (const clause of text.split(/(?<=[.;])\s+/)) {
      const next = clause.match(
        /\bnext(?: manifest)? id(?: to allocate)?(?: is)?\s+(\d{4})\b|\bNext is (\d{4})\b/i,
      );
      if (next && Number(next[1] ?? next[2]) !== nextId)
        errors.push(
          statePath +
            ': says next id ' +
            (next[1] ?? next[2]) +
            '; the manifest ends at ' +
            pad(lastRegistered) +
            ', so it is ' +
            pad(nextId),
        );
      if (/not applied to primary/i.test(clause)) {
        for (const id of clauseIds(clause.split(/not applied/i)[0]))
          if (id <= lastApplied && registered.includes(id))
            errors.push(
              statePath +
                ': says ' +
                pad(id) +
                ' is not applied to primary; the migration sequence records it applied',
            );
      } else if (/applied to primary/i.test(clause)) {
        for (const id of clauseIds(clause.split(/applied to primary/i)[0]))
          if (id > lastApplied && registered.includes(id))
            errors.push(
              statePath +
                ': says ' +
                pad(id) +
                ' is applied to primary; the migration sequence records applications only through ' +
                pad(lastApplied),
            );
      }
    }
  }
  return [...new Set(errors)];
}

export function validateDocs(files, read) {
  const errors = [];
  const warnings = [];
  const known = new Set(files);
  const directories = new Set();
  for (const file of known) {
    let parent = posix.dirname(file);
    while (parent !== '.') {
      directories.add(parent);
      parent = posix.dirname(parent);
    }
  }
  const markdown = files.filter((file) => file.endsWith('.md'));
  const graph = new Map();
  for (const file of markdown) {
    const source = read(file);
    const targets = [];
    for (const link of relativeLinks(source)) {
      let target;
      try {
        const decoded = decodeURIComponent(link);
        target = decoded.startsWith('/')
          ? posix.normalize(decoded.slice(1))
          : posix.normalize(posix.join(posix.dirname(file), decoded));
      } catch {
        errors.push(file + ': invalid encoded link ' + link);
        continue;
      }
      target = target.replace(/\/+$/, '');
      if (!known.has(target) && !directories.has(target)) {
        errors.push(file + ': broken local link ' + link);
      } else {
        targets.push(target);
      }
    }
    graph.set(file, targets);
    if (file.startsWith(productDir) && file !== productDir + 'README.md') {
      const headings = sections(source);
      for (const required of productSections) {
        if (!headings.has(required))
          errors.push(file + ': missing ' + required);
      }
    }
    if (file.startsWith(logDir)) {
      if (
        !/^docs\/development\/log\/\d{4}-\d{2}\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.test(
          file,
        )
      ) {
        errors.push(file + ': invalid development log path');
      } else if (
        posix.basename(file).slice(0, 7) !== posix.basename(posix.dirname(file))
      ) {
        errors.push(file + ': development log month mismatch');
      }
      const headings = sections(source);
      for (const required of logSections) {
        if (!headings.has(required))
          errors.push(file + ': missing ' + required);
      }
    }
  }

  let state;
  try {
    state = JSON.parse(read(statePath));
  } catch {
    errors.push(statePath + ': missing or invalid JSON');
    return { errors, warnings };
  }
  if (
    state?.schemaVersion !== 1 ||
    typeof state.initiative !== 'string' ||
    typeof state.integrationBranch !== 'string' ||
    !state.initiative.trim() ||
    !state.integrationBranch.trim() ||
    !Array.isArray(state.work) ||
    !Array.isArray(state.deferred)
  ) {
    errors.push(statePath + ': invalid schema or integration target');
    return { errors, warnings };
  }
  const ids = new Set();
  const active = new Map();
  const specs = new Set();
  for (const item of [...state.work, ...state.deferred]) {
    if (!item || typeof item.id !== 'string' || !identifier.test(item.id)) {
      errors.push(statePath + ': invalid work identifier');
      continue;
    }
    if (ids.has(item.id)) errors.push(statePath + ': duplicate ' + item.id);
    ids.add(item.id);
    if (
      !Array.isArray(item.pullRequests) ||
      item.pullRequests.some((pr) => !Number.isInteger(pr) || pr < 1)
    ) {
      errors.push(item.id + ': invalid pull request references');
    }
  }
  for (const item of state.deferred) {
    if (!item || typeof item.reason !== 'string' || !item.reason.trim()) {
      errors.push(statePath + ': deferred work requires reason');
    }
  }
  for (const item of state.work) {
    if (!item || typeof item.id !== 'string') continue;
    if (!workStatuses.has(item.status))
      errors.push(item.id + ': invalid active status');
    if (typeof item.title !== 'string' || !item.title.trim())
      errors.push(item.id + ': missing title');
    if (
      item.status === 'in_progress' &&
      (typeof item.owner !== 'string' || !item.owner.trim())
    ) {
      errors.push(item.id + ': in-progress work requires assigned owner');
    }
    if (
      item.status === 'blocked' &&
      (typeof item.blocker !== 'string' || !item.blocker.trim())
    ) {
      errors.push(item.id + ': blocked work requires blocker');
    }
    if (
      !Array.isArray(item.dependsOn) ||
      item.dependsOn.some((id) => typeof id !== 'string')
    ) {
      errors.push(item.id + ': invalid dependencies');
    } else {
      active.set(item.id, item.dependsOn);
    }
    if (
      typeof item.spec !== 'string' ||
      !/^work\/[A-Z0-9-]+\.md$/.test(item.spec)
    ) {
      errors.push(item.id + ': invalid specification path');
      continue;
    }
    const spec = posix.join('docs/development', item.spec);
    if (specs.has(spec)) errors.push(item.id + ': duplicate specification');
    specs.add(spec);
    if (!known.has(spec)) {
      errors.push(item.id + ': missing specification ' + spec);
    } else {
      const source = read(spec);
      if (!source.startsWith('# ' + item.id + ':'))
        errors.push(spec + ': work identifier mismatch');
      for (const required of ['Outcome', 'Acceptance']) {
        if (!sections(source).has(required))
          errors.push(spec + ': missing ' + required);
      }
    }
  }
  for (const file of markdown.filter((file) => file.startsWith(workDir))) {
    if (!specs.has(file)) errors.push(file + ': unregistered active work');
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) {
      errors.push(id + ': dependency cycle');
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of active.get(id) ?? []) {
      if (!active.has(dependency))
        errors.push(id + ': missing active dependency ' + dependency);
      else visit(dependency);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of active.keys()) visit(id);

  const reachable = new Set();
  const queue = ['README.md', 'AGENTS.md', 'docs/README.md', ...specs];
  while (queue.length) {
    const file = queue.pop();
    if (reachable.has(file)) continue;
    reachable.add(file);
    queue.push(...(graph.get(file) ?? []));
  }
  for (const file of markdown) {
    if (
      file.startsWith('docs/') &&
      !file.startsWith(logDir) &&
      !reachable.has(file)
    ) {
      const coveredByDirectory = [...reachable].some(
        (entry) => directories.has(entry) && file.startsWith(entry + '/'),
      );
      if (!coveredByDirectory)
        warnings.push(file + ': not reachable from documentation index');
    }
  }
  errors.push(...validateStateMigrations(state, read, known));
  if (read('AGENTS.md').length > 12000)
    warnings.push('AGENTS.md exceeds the 12,000-character context budget');
  return { errors, warnings };
}

function main() {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(file));
  const read = (file) => readFileSync(file, 'utf8');
  const mode = process.argv[2];
  if (mode === '--status') {
    console.log(JSON.stringify(JSON.parse(read(statePath)), null, 2));
    return;
  }
  if (mode === '--log') {
    for (const file of files
      .filter((file) => file.startsWith(logDir) && file.endsWith('.md'))
      .sort()
      .reverse()) {
      const source = read(file);
      console.log(file + ': ' + source.split('\n')[0].replace(/^# /, ''));
      if (process.argv.includes('--full')) console.log(source);
    }
    return;
  }
  if (mode === '--references') {
    for (const path of process.argv.slice(3)) {
      const result = spawnSync(
        'git',
        ['grep', '-I', '-l', '-F', '-e', posix.basename(path), '--'],
        { encoding: 'utf8' },
      );
      if (result.status !== 0 && result.status !== 1)
        throw new Error(result.stderr);
      console.log(path + '\n' + result.stdout.trim());
    }
    return;
  }
  const result = validateDocs(files, read);
  for (const warning of result.warnings) console.warn('WARN ' + warning);
  for (const error of result.errors) console.error('ERROR ' + error);
  console.log(
    'Documentation check: ' +
      files.filter((file) => file.endsWith('.md')).length +
      ' Markdown files, ' +
      result.errors.length +
      ' errors, ' +
      result.warnings.length +
      ' warnings.',
  );
  process.exitCode = result.errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main();
}
