import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import process from 'node:process';
import ts from 'typescript';

const baseline = 'efd98773fa902b1a3e51d624f57da92a2ee56336';
const prefix = 'apps/web/src/';
const infrastructure = new Set([
  `${prefix}lib/api.ts`,
  `${prefix}lib/api-context.tsx`,
  `${prefix}lib/session.tsx`,
]);

function sourceFile(path, content) {
  return ts.createSourceFile(
    path,
    content,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function localTarget(path, specifier, files) {
  if (!specifier.startsWith('.')) return undefined;
  const base = posix
    .normalize(posix.join(posix.dirname(path), specifier))
    .replace(/\.(?:js|jsx|ts|tsx)$/, '');
  return [base + '.ts', base + '.tsx', base + '/index.ts'].find((name) =>
    files.has(name),
  );
}

export function inspectWeb(files) {
  const violations = new Map();
  const graph = new Map();
  const add = (path, rule, detail) => {
    const key = `${path}: ${rule}: ${detail}`;
    violations.set(key, (violations.get(key) ?? 0) + 1);
  };

  for (const [path, content] of files) {
    const edges = new Set();
    graph.set(path, edges);
    const visit = (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const specifier = node.moduleSpecifier.text;
        const target = localTarget(path, specifier, files);
        if (target) {
          const typeOnly = ts.isImportDeclaration(node)
            ? node.importClause?.isTypeOnly
            : node.isTypeOnly;
          if (!typeOnly) edges.add(target);
          if (
            path.startsWith(prefix + 'pages/') &&
            target.startsWith(prefix + 'pages/')
          )
            add(path, 'page imports page', target);
          const owner = path.match(/\/features\/([^/]+)\//)?.[1];
          const dependency = target.match(/\/features\/([^/]+)\//)?.[1];
          if (
            dependency &&
            owner !== dependency &&
            !target.endsWith('/index.ts')
          )
            add(path, 'feature private import', target);
          if (
            path.startsWith(prefix + 'shared/') &&
            target.startsWith(prefix + 'features/')
          )
            add(path, 'shared imports feature', target);
        }
        if (specifier.includes('use-api-query'))
          add(path, 'retired query hook', specifier);
        if (/^(?:axios|@tanstack\/react-query|swr)(?:\/|$)/.test(specifier))
          add(path, 'competing transport or query library', specifier);
      }
      if (ts.isCallExpression(node)) {
        const expression = node.expression;
        const name = ts.isIdentifier(expression)
          ? expression.text
          : ts.isPropertyAccessExpression(expression)
            ? expression.name.text
            : '';
        if (
          !infrastructure.has(path) &&
          (name === 'createApi' || name === 'createBecomunaClient')
        )
          add(path, 'SDK construction outside infrastructure', name);
        if (name === 'fetch' && path !== prefix + 'lib/api.ts')
          add(path, 'direct HTTP outside SDK', name);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile(path, content));
  }

  function reaches(start, target, seen) {
    if (start === target) return true;
    if (seen.has(start)) return false;
    seen.add(start);
    return [...(graph.get(start) ?? [])].some((next) =>
      reaches(next, target, seen),
    );
  }

  for (const [path, edges] of graph) {
    for (const target of edges) {
      if (reaches(target, path, new Set()))
        add(path, 'circular dependency', target);
    }
  }
  return violations;
}

/** Report substantial identical function bodies across files for review. */
export function duplicateBodies(files) {
  const groups = new Map();
  for (const [path, content] of files) {
    const source = sourceFile(path, content);
    const visit = (node) => {
      if (ts.isFunctionLike(node) && node.body && ts.isBlock(node.body)) {
        const body = node.body.getText(source);
        if (body.split('\n').length >= 12 && body.length >= 250) {
          const normalized = body.replace(/\s+/g, ' ').trim();
          const locations = groups.get(normalized) ?? new Set();
          locations.add(path);
          groups.set(normalized, locations);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...groups.values()]
    .filter((locations) => locations.size > 1)
    .map((locations) => [...locations].sort());
}

export function newViolations(current, previous) {
  return [...current].flatMap(([key, count]) =>
    count > (previous.get(key) ?? 0)
      ? [`${key} (${count} occurrences; baseline ${previous.get(key) ?? 0})`]
      : [],
  );
}

function git(root, ...args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

function currentFiles(root, directory, files = new Map()) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) currentFiles(root, path, files);
    else if (/\.tsx?$/.test(entry.name))
      files.set(
        relative(root, path).replaceAll('\\', '/'),
        readFileSync(path, 'utf8'),
      );
  }
  return files;
}

export function checkWebArchitecture(root) {
  let previous;
  try {
    const paths = git(root, 'ls-tree', '-r', '--name-only', baseline, prefix)
      .trim()
      .split('\n')
      .filter((path) => /\.tsx?$/.test(path));
    if (!paths.length) throw new Error('Frontend baseline is empty.');
    previous = inspectWeb(
      new Map(
        paths.map((path) => [path, git(root, 'show', `${baseline}:${path}`)]),
      ),
    );
  } catch {
    return [
      `Frontend architecture baseline ${baseline} is unavailable; fetch the full Git history.`,
    ];
  }
  const files = currentFiles(root, join(root, prefix));
  const current = inspectWeb(files);
  for (const locations of duplicateBodies(files))
    process.stdout.write(
      `Architecture reuse review: matching function bodies in ${locations.join(', ')}\n`,
    );
  for (const [path, content] of files) {
    const limit = path.startsWith(prefix + 'pages/')
      ? 250
      : path.startsWith(prefix + 'components/')
        ? 300
        : undefined;
    const lines = content.split('\n').length;
    if (limit && lines > limit)
      process.stdout.write(
        `Architecture review: ${path} (${lines} lines; threshold ${limit})\n`,
      );
  }
  process.stdout.write(
    `Web architecture: ${files.size} files, ${current.size} distinct debt entries (initial baseline ${previous.size}).\n`,
  );
  return newViolations(current, previous);
}
