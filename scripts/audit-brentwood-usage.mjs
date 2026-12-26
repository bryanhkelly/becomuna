import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const packageRoot = join(root, 'node_modules/@becomuna/brentwood');

function filesIn(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

function increment(counts, name) {
  counts[name] = (counts[name] ?? 0) + 1;
}

function sorted(counts) {
  return Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** Report authored composition and enforce actual package registry names. */
export function auditUsage(files, catalog) {
  const registry = new Map(catalog.exports.map((entry) => [entry.name, entry]));
  const components = {};
  const imports = {};
  const localLayouts = {};
  const rawFeedback = [];
  const violations = [];
  let auditedFiles = 0;
  for (const [path, content] of files) {
    auditedFiles += 1;
    const source = ts.createSourceFile(
      path,
      content,
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const names = new Map();
    function check(name) {
      const entry = registry.get(name);
      if (!entry)
        violations.push(path + ': unknown Brentwood public export ' + name);
      else if (entry.deprecated)
        violations.push(
          path +
            ': deprecated Brentwood export ' +
            name +
            '; use ' +
            entry.canonicalName,
        );
      increment(imports, name);
    }
    for (const statement of source.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        ![
          '@becomuna/brentwood',
          '@becomuna/brentwood/core',
          '@becomuna/brentwood/patterns',
          '@becomuna/brentwood/pages',
          '@becomuna/brentwood/domain',
          '@becomuna/brentwood/analytics',
        ].includes(statement.moduleSpecifier.text)
      )
        continue;
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const entry of bindings.elements) {
          const name = (entry.propertyName ?? entry.name).text;
          check(name);
          if (!entry.isTypeOnly && !statement.importClause.isTypeOnly)
            names.set(entry.name.text, name);
        }
      } else if (statement.importClause) {
        violations.push(path + ': use explicit named Brentwood imports');
      }
    }
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(source);
        const name = names.get(tag);
        if (name) increment(components, name);
        for (const prop of node.attributes.properties) {
          if (!ts.isJsxAttribute(prop) || !prop.initializer) continue;
          const attr = prop.name.getText(source);
          if (attr === 'className' && ts.isStringLiteral(prop.initializer))
            for (const css of prop.initializer.text
              .split(/\s+/)
              .filter(Boolean))
              increment(localLayouts, css);
          if (
            !name &&
            /^[a-z]/.test(tag) &&
            attr === 'role' &&
            ts.isStringLiteral(prop.initializer) &&
            ['alert', 'status', 'progressbar'].includes(prop.initializer.text)
          )
            rawFeedback.push({
              path,
              line:
                source.getLineAndCharacterOfPosition(node.getStart(source))
                  .line + 1,
              role: prop.initializer.text,
            });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return {
    auditedFiles,
    catalogVersion: catalog.version,
    distinctComponents: Object.keys(components).length,
    imports: sorted(imports),
    components: sorted(components),
    localLayouts: sorted(localLayouts),
    rawFeedback,
    violations: [
      ...violations,
      ...rawFeedback.map(
        ({ path, line, role }) =>
          `${path}:${line}: use canonical Brentwood feedback for role=${role}`,
      ),
    ],
  };
}

function main() {
  const catalog = JSON.parse(
    readFileSync(join(packageRoot, 'dist/catalog.json')),
  );
  const installed = JSON.parse(readFileSync(join(packageRoot, 'package.json')));
  const provenance = JSON.parse(
    readFileSync(join(root, 'apps/web/vendor/provenance.json')),
  );
  if (
    installed.version !== provenance.version ||
    catalog.version !== installed.version
  )
    throw new Error('Installed Brentwood package version mismatch');
  const files = new Map(
    ['apps/web/src', 'apps/web/tests']
      .flatMap((directory) => filesIn(join(root, directory)))
      .filter((path) => /\.tsx?$/.test(path))
      .map((path) => [relative(root, path), readFileSync(path, 'utf8')]),
  );
  const report = {
    sourceRevision: provenance.sourceRevision,
    sha256: provenance.sha256,
    ...auditUsage(files, catalog),
  };
  const output = process.argv[2];
  if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (report.violations.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main();
