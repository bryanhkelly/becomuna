/**
 * Joins every canonical operation to the web pages that can call it. An
 * operation no page reaches is listed, with who else uses it, in
 * operation-screen-gaps.json, which may only shrink: a new operation arrives
 * with its screen, or says who calls it instead.
 *
 *   node scripts/feature-tracing.mjs [--json]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';
import { contractOperations } from './operation-evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const gapsFile = join(root, 'scripts/operation-screen-gaps.json');
const web = 'apps/web/src/';
const sdk = 'packages/sdk/src/';
const verbs = new Set(['GET', 'PUT', 'POST', 'PATCH', 'DELETE']);
/** Why an operation may have no page that calls it. */
export const reasons = [
  'public site',
  'machine',
  'webhook',
  'internal',
  'another operation', // a screen does the same work through another one
  'not built yet',
];

const unwrapped = (node) => {
  while (
    node &&
    (ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isParenthesizedExpression(node))
  )
    node = node.expression;
  return node;
};

/** The file an import names, or undefined for a package other than the SDK. */
function importedFile(from, specifier, files) {
  if (specifier === '@becomuna/sdk') return `${sdk}index.ts`;
  if (!specifier.startsWith('.')) return undefined;
  const base = posix
    .join(posix.dirname(from), specifier)
    .replace(/\.(?:js|jsx|ts|tsx)$/, '');
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((name) =>
    files.has(name),
  );
}

const isScope = (node) =>
  ts.isSourceFile(node) ||
  ts.isBlock(node) ||
  ts.isFunctionLike(node) ||
  ts.isForStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isCaseBlock(node) ||
  ts.isCatchClause(node);

function scopeOf(node) {
  let scope = node.parent;
  while (!isScope(scope)) scope = scope.parent;
  return scope;
}

/** One file: what it imports, exports and declares. */
function readModule(path, content, files) {
  const ast = ts.createSourceFile(
    path,
    content,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const module = {
    path,
    ast,
    imports: new Map(), // local name -> { file, name }
    exports: new Map(), // exported name -> { file, name }
    stars: [],
    owners: new Map(), // top-level name -> statement
    bindings: new Map(), // any declared name -> declarations
    sideEffects: [],
  };
  for (const statement of ast.statements) {
    const from =
      (ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier
        ? importedFile(path, statement.moduleSpecifier.text, files)
        : undefined;
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (!from) continue;
      module.sideEffects.push(from);
      if (!clause || clause.isTypeOnly) continue;
      if (clause.name)
        module.imports.set(clause.name.text, { file: from, name: 'default' });
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named))
        module.imports.set(named.name.text, { file: from, name: '*' });
      else
        for (const item of named?.elements ?? [])
          if (!item.isTypeOnly)
            module.imports.set(item.name.text, {
              file: from,
              name: (item.propertyName ?? item.name).text,
            });
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (!clause && from) module.stars.push(from);
      else if (clause && ts.isNamedExports(clause))
        for (const item of clause.elements)
          module.exports.set(item.name.text, {
            file: from ?? path,
            name: (item.propertyName ?? item.name).text,
          });
    } else if (ts.isVariableStatement(statement)) {
      const names = [];
      const collect = (name) => {
        if (ts.isIdentifier(name)) names.push(name.text);
        else
          for (const item of name.elements) if (item.name) collect(item.name);
      };
      for (const item of statement.declarationList.declarations)
        collect(item.name);
      for (const name of names) module.owners.set(name, statement);
    } else if (statement.name) {
      module.owners.set(statement.name.text, statement);
    }
    if (
      statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
      )
    )
      module.exports.set('default', {
        file: path,
        name: statement.name?.text ?? 'default',
      });
  }
  const visit = (node) => {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      ts.isIdentifier(node.name)
    ) {
      const list = module.bindings.get(node.name.text) ?? [];
      list.push({ node, scope: scopeOf(node) });
      module.bindings.set(node.name.text, list);
    } else if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) {
      const list = module.bindings.get(node.name.text) ?? [];
      list.push({ node, scope: scopeOf(node) });
      module.bindings.set(node.name.text, list);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return module;
}

/**
 * @param {Map<string, string>} files repository path -> source
 * @returns calls by top-level declaration, what each declaration uses, and the
 *   client calls whose path the source does not state
 */
export function readCalls(files) {
  const modules = new Map(
    [...files].map(([path, content]) => [
      path,
      readModule(path, content, files),
    ]),
  );

  /** Where an exported name is really declared. */
  function declared(file, name, seen = new Set()) {
    const module = modules.get(file);
    const key = `${file}#${name}`;
    if (!module || seen.has(key)) return undefined;
    seen.add(key);
    const renamed = module.exports.get(name);
    if (renamed && (renamed.file !== file || renamed.name !== name))
      return declared(renamed.file, renamed.name, seen);
    if (module.owners.has(name)) return { module, name };
    const imported = module.imports.get(name);
    if (imported) return declared(imported.file, imported.name, seen);
    for (const star of module.stars) {
      const found = declared(star, name, seen);
      if (found) return found;
    }
    return undefined;
  }

  function binding(module, identifier) {
    let best;
    for (const item of module.bindings.get(identifier.text) ?? []) {
      const { scope } = item;
      if (scope.pos <= identifier.pos && scope.end >= identifier.end)
        if (!best || scope.end - scope.pos < best.scope.end - best.scope.pos)
          best = item;
    }
    return best?.node;
  }

  const combine = (lists) =>
    lists.every(Boolean) ? [...new Set(lists.flat())] : null;

  /** Every text an expression can be, or null when the source does not say. */
  function texts(module, expression, depth = 0) {
    const node = unwrapped(expression);
    if (!node || depth > 12) return null;
    const next = (inner) => texts(module, inner, depth + 1);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isConditionalExpression(node))
      return combine([next(node.whenTrue), next(node.whenFalse)]);
    if (ts.isTemplateExpression(node)) {
      let results = [node.head.text];
      for (const span of node.templateSpans) {
        // A value known only at run time stands for one path segment.
        const values = next(span.expression) ?? ['{}'];
        results = results.flatMap((start) =>
          values.map((value) => start + value + span.literal.text),
        );
      }
      return results;
    }
    if (ts.isIdentifier(node)) {
      const found = binding(module, node);
      if (found)
        return ts.isVariableDeclaration(found) ? next(found.initializer) : null;
      const imported = module.imports.get(node.text);
      const target = imported && declared(imported.file, imported.name);
      const statement = target?.module.owners.get(target.name);
      if (!statement || !ts.isVariableStatement(statement)) return null;
      const declaration = statement.declarationList.declarations.find(
        (item) => ts.isIdentifier(item.name) && item.name.text === target.name,
      );
      return texts(target.module, declaration?.initializer, depth + 1);
    }
    if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const held = unwrapped(node.expression);
      const found = ts.isIdentifier(held) && binding(module, held);
      const object =
        found &&
        ts.isVariableDeclaration(found) &&
        unwrapped(found.initializer);
      if (!object || !ts.isObjectLiteralExpression(object)) return null;
      const name = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : texts(module, node.argumentExpression, depth + 1)?.[0];
      const values = object.properties.filter(
        (item) =>
          ts.isPropertyAssignment(item) &&
          (name === undefined || item.name.text === name),
      );
      return values.length
        ? combine(values.map((item) => next(item.initializer)))
        : null;
    }
    return null;
  }

  const nodes = new Map(); // file#name -> { calls, uses }
  const unread = [];
  const key = (file, name) => `${file}#${name}`;
  for (const module of modules.values()) {
    const names = new Map();
    for (const [name, statement] of module.owners)
      names.set(statement, [...(names.get(statement) ?? []), name]);
    const top = { calls: [], uses: new Set() };
    nodes.set(key(module.path, ''), top);
    for (const file of module.sideEffects) top.uses.add(key(file, ''));
    for (const file of module.stars) top.uses.add(key(file, ''));
    for (const statement of module.ast.statements) {
      if (
        ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)
      )
        continue;
      const owned = names.get(statement);
      const entry = owned ? { calls: [], uses: new Set() } : top;
      // Reaching a declaration also loads its file.
      if (owned) entry.uses.add(key(module.path, ''));
      for (const name of owned ?? []) nodes.set(key(module.path, name), entry);
      const use = (file, name) => {
        const target = declared(file, name);
        if (target) entry.uses.add(key(target.module.path, target.name));
      };
      const useAll = (file) => {
        const target = modules.get(file);
        for (const name of [
          ...(target?.owners.keys() ?? []),
          ...(target?.exports.keys() ?? []),
        ])
          use(file, name);
      };
      const visit = (node) => {
        // `typeof x` and other types call nothing.
        if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
          return;
        if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
          return;
        if (ts.isIdentifier(node)) {
          const { parent } = node;
          const label =
            (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
            (ts.isPropertyAssignment(parent) && parent.name === node) ||
            ts.isJsxAttribute(parent) ||
            (ts.isBindingElement(parent) && parent.propertyName === node);
          if (!label) {
            const imported = module.imports.get(node.text);
            if (imported?.name === '*') useAll(imported.file);
            else if (imported) use(imported.file, imported.name);
            else if (module.owners.has(node.text))
              entry.uses.add(key(module.path, node.text));
          }
        }
        if (ts.isCallExpression(node)) {
          const callee = node.expression;
          if (callee.kind === ts.SyntaxKind.ImportKeyword) {
            const from =
              ts.isStringLiteralLike(node.arguments[0]) &&
              importedFile(module.path, node.arguments[0].text, files);
            if (from) {
              // `import('./x.js').then((module) => module.X)` reaches only X.
              const then = node.parent.parent;
              const picked =
                then && ts.isCallExpression(then)
                  ? [...then.getText().matchAll(/\bmodule\.(\w+)/g)].map(
                      (match) => match[1],
                    )
                  : [];
              entry.uses.add(key(from, ''));
              if (picked.length) for (const name of picked) use(from, name);
              else useAll(from);
            }
          } else if (
            ts.isPropertyAccessExpression(callee) &&
            verbs.has(callee.name.text)
          ) {
            const line =
              module.ast.getLineAndCharacterOfPosition(node.getStart()).line +
              1;
            const paths = texts(module, node.arguments[0]);
            const at = `${module.path}:${line}`;
            if (paths)
              for (const path of paths)
                entry.calls.push({ method: callee.name.text, path, at });
            else unread.push(at);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(statement);
    }
  }
  return { nodes, unread };
}

/** Everything a declaration reaches, itself included. */
function reached(nodes, start) {
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name) || !nodes.has(name)) continue;
    seen.add(name);
    queue.push(...nodes.get(name).uses);
  }
  return seen;
}

const shape = (path) => path.replace(/\{[^}]*\}/g, '{}');

/** Operations with the route, SDK path and tag the contract gives them. */
export function contractRoutes(openapi) {
  const module = new Map(
    contractOperations(openapi).map((item) => [item.id, item.module]),
  );
  return Object.entries(openapi.paths).flatMap(([path, methods]) =>
    Object.entries(methods)
      .filter(([, operation]) => operation?.operationId)
      .map(([method, { operationId }]) => ({
        id: operationId,
        module: module.get(operationId),
        method: method.toUpperCase(),
        path,
      })),
  );
}

/**
 * Adds to each operation the places that call it and the pages that reach
 * them. `unknown` are calls to a route the contract does not have.
 */
export function traceOperations(operations, files, entryFile) {
  const { nodes, unread } = readCalls(files);
  const live = new Set();
  for (const name of nodes.keys())
    if (name.startsWith(`${entryFile}#`))
      for (const item of reached(nodes, name)) live.add(item);
  const pages = new Map(); // declaration -> pages that reach it
  for (const name of live) {
    const [file, declaration] = name.split('#');
    if (!file.startsWith(`${web}pages/`) || !declaration) continue;
    for (const item of reached(nodes, name)) {
      if (!pages.has(item)) pages.set(item, new Set());
      pages.get(item).add(file.slice(`${web}pages/`.length));
    }
  }
  const byRoute = new Map(
    operations.map((item) => [`${item.method} ${shape(item.path)}`, item.id]),
  );
  const traced = new Map(
    operations.map(({ id }) => [
      id,
      { calls: new Set(), unused: new Set(), pages: new Set() },
    ]),
  );
  const unknown = new Set();
  for (const [name, { calls }] of nodes)
    for (const call of calls) {
      const id = byRoute.get(`${call.method} ${shape(call.path)}`);
      if (!id) {
        unknown.add(`${call.at}: ${call.method} ${call.path}`);
        continue;
      }
      const found = traced.get(id);
      if (!live.has(name)) {
        found.unused.add(call.at);
        continue;
      }
      found.calls.add(call.at);
      for (const page of pages.get(name) ?? []) found.pages.add(page);
    }
  return {
    operations: operations.map((item) => {
      const { calls, unused, pages: reachedBy } = traced.get(item.id);
      return {
        ...item,
        calls: [...calls].sort(),
        unusedCalls: [...unused].sort(),
        pages: [...reachedBy].sort(),
      };
    }),
    unread: unread.sort(),
    unknown: [...unknown].sort(),
  };
}

/** Operation id -> capability ids, from the columns of registry.csv. */
export function capabilityIds(csv) {
  const [header, ...rows] = csv.trim().split('\n').map(csvCells);
  const id = header.indexOf('capability_id');
  const reference = header.indexOf('api_operation_reference');
  const found = new Map();
  for (const row of rows)
    for (const operation of (row[reference] ?? '').match(/\w+/g) ?? [])
      found.set(operation, [...(found.get(operation) ?? []), row[id]]);
  return found;
}

function csvCells(line) {
  return [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(
    ([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain,
  );
}

/** Compares the operations no page calls with the checked-in list. */
export function screenProblems(traced, gaps) {
  const problems = [];
  const listed = new Map();
  for (const [reason, modules] of Object.entries(gaps)) {
    if (!reasons.includes(reason))
      problems.push(`${reason}: not a reason; use ${reasons.join(', ')}`);
    for (const id of Object.values(modules).flat()) {
      if (listed.has(id)) problems.push(`${id}: listed twice`);
      listed.set(id, reason);
    }
  }
  const uncalled = new Set(
    traced.operations.filter((item) => !item.calls.length).map(({ id }) => id),
  );
  const known = new Set(traced.operations.map(({ id }) => id));
  for (const id of uncalled)
    if (!listed.has(id))
      problems.push(
        `${id}: no page calls it; add its screen, or list who does in scripts/operation-screen-gaps.json`,
      );
  for (const id of listed.keys())
    if (!known.has(id)) problems.push(`${id}: no such operation; remove it`);
    else if (!uncalled.has(id))
      problems.push(`${id}: a page calls it now; remove it from the list`);
  for (const at of traced.unread)
    problems.push(`${at}: state the path so the caller can be traced`);
  for (const call of traced.unknown)
    problems.push(`${call}: the contract has no such operation`);
  return problems;
}

function sourceFiles(directory) {
  return readdirSync(join(root, directory), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((item) => item.isFile() && /(?<!\.d)\.tsx?$/.test(item.name))
    .map((item) =>
      join(item.parentPath, item.name).slice(root.length).replaceAll('\\', '/'),
    )
    .filter((path) => !path.startsWith(`${sdk}generated/`))
    .sort();
}

/** The whole register, joined from the repository's own sources. */
function readFeatures() {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const files = new Map(
    [web, sdk].flatMap(sourceFiles).map((path) => [path, read(path)]),
  );
  const evidence = JSON.parse(read('scripts/operation-evidence-gaps.json'));
  const without = (kind) => new Set(Object.values(evidence[kind]).flat());
  const accepted = without('accepted');
  const refused = without('refused');
  const capabilities = capabilityIds(read('docs/capabilities/registry.csv'));
  const gaps = JSON.parse(readFileSync(gapsFile, 'utf8'));
  const reasonOf = new Map(
    Object.entries(gaps).flatMap(([reason, modules]) =>
      Object.values(modules)
        .flat()
        .map((id) => [id, reason]),
    ),
  );
  const traced = traceOperations(
    contractRoutes(JSON.parse(read('packages/contracts/openapi/openapi.json'))),
    files,
    `${web}main.tsx`,
  );
  const withCalls = new Set(traced.operations.flatMap(({ pages }) => pages));
  return {
    gaps,
    traced,
    operations: traced.operations.map((item) => ({
      ...item,
      withoutPage: reasonOf.get(item.id) ?? null,
      evidence: {
        accepted: !accepted.has(item.id),
        refused: !refused.has(item.id),
      },
      capabilities: capabilities.get(item.id) ?? [],
    })),
    pagesWithoutOperations: [...files.keys()]
      .filter((path) => path.startsWith(`${web}pages/`))
      .map((path) => path.slice(`${web}pages/`.length))
      .filter((page) => !withCalls.has(page)),
  };
}

function summary({ operations, pagesWithoutOperations }) {
  const uncalled = operations.filter((item) => !item.calls.length);
  const lines = [
    `${operations.length} operations; a page or the application shell calls ${operations.length - uncalled.length}.`,
    `${uncalled.length} have no screen:`,
  ];
  for (const reason of reasons) {
    const items = uncalled.filter((item) => item.withoutPage === reason);
    if (!items.length) continue;
    lines.push(`  ${reason}: ${items.length}`);
    if (reason === 'not built yet')
      for (const item of items)
        lines.push(
          `    ${item.module}: ${item.id} (${item.method} ${item.path})`,
        );
  }
  const unmapped = operations.filter((item) => !item.capabilities.length);
  lines.push(
    `${operations.filter(({ evidence }) => !evidence.accepted || !evidence.refused).length} lack an accepted or a refused request in the API tests; ${unmapped.length} are not named in docs/capabilities/registry.csv.`,
    `Pages that call no operation: ${pagesWithoutOperations.join(', ') || 'none'}.`,
  );
  return `${lines.join('\n')}\n`;
}

function main() {
  const { gaps, traced, ...features } = readFeatures();
  process.stdout.write(
    process.argv.includes('--json')
      ? `${JSON.stringify(features, null, 2)}\n`
      : summary(features),
  );
  const problems = screenProblems(traced, gaps);
  if (problems.length) {
    process.stderr.write(`${problems.join('\n')}\n`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
