import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export function declaredRoutePaths(source, registrySource = '') {
  const ast = ts.createSourceFile(
    'app.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const routes = [];
  let dynamicPathCount = 0;
  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(ast) === 'Route'
    ) {
      const path = node.attributes.properties.find(
        (attribute) =>
          ts.isJsxAttribute(attribute) &&
          attribute.name.getText(ast) === 'path',
      );
      if (path) {
        const value = path.initializer;
        if (value && ts.isStringLiteral(value)) routes.push(value.text);
        else if (
          value &&
          ts.isJsxExpression(value) &&
          value.expression &&
          ts.isStringLiteral(value.expression)
        ) {
          routes.push(value.expression.text);
        } else {
          dynamicPathCount += 1;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (registrySource) {
    const registryAst = ts.createSourceFile(
      'workspace-routes.tsx',
      registrySource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    let found = false;
    function visitRegistry(node) {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'workspaceRoutes'
      ) {
        found = true;
        if (
          !node.initializer ||
          !ts.isArrayLiteralExpression(node.initializer)
        ) {
          throw new Error('Workspace routes must be a literal array.');
        }
        for (const item of node.initializer.elements) {
          const path = ts.isObjectLiteralExpression(item)
            ? item.properties.find(
                (property) =>
                  ts.isPropertyAssignment(property) &&
                  property.name.getText(registryAst) === 'path',
              )
            : undefined;
          if (
            path &&
            ts.isPropertyAssignment(path) &&
            ts.isStringLiteral(path.initializer)
          ) {
            routes.push(path.initializer.text);
          } else {
            dynamicPathCount += 1;
          }
        }
      }
      ts.forEachChild(node, visitRegistry);
    }
    visitRegistry(registryAst);
    if (!found) throw new Error('Workspace route registry is missing.');
  }
  return {
    paths: [...new Set(routes)].sort(),
    dynamicPathCount,
  };
}

export function exampleEnvironmentKeys(source) {
  return [
    ...new Set(
      [...source.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map(
        (match) => match[1],
      ),
    ),
  ].sort();
}

function main() {
  const read = (path) => readFileSync(path, 'utf8');
  const json = (path) => JSON.parse(read(path));
  const repository = JSON.parse(
    execFileSync(process.execPath, ['scripts/repository-status.mjs'], {
      encoding: 'utf8',
    }),
  );
  const contract = json('packages/contracts/openapi/openapi.json');
  const operations = Object.entries(contract.paths).flatMap(([path, methods]) =>
    Object.entries(methods)
      .filter(([, operation]) => operation?.operationId)
      .map(([method, operation]) => ({
        method: method.toUpperCase(),
        path,
        operationId: operation.operationId,
      })),
  );
  const pin = json('apps/web/vendor/approved-baseline.json');
  const provenance = json('apps/web/vendor/provenance.json');
  process.stdout.write(
    JSON.stringify(
      {
        sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], {
          encoding: 'utf8',
        }).trim(),
        sourceClean: !execFileSync('git', ['status', '--porcelain'], {
          encoding: 'utf8',
        }).trim(),
        repository,
        operations,
        declaredWebRoutePaths: declaredRoutePaths(
          read('apps/web/src/app.tsx'),
          read('apps/web/src/workspace-routes.tsx'),
        ),
        exampleEnvironmentKeys: exampleEnvironmentKeys(read('.env.example')),
        brentwood: {
          name: provenance.name,
          version: provenance.version,
          ...pin,
        },
        note: 'Source inventory only. Route paths are literal declarations, not an access or coverage certificate. Environment keys are examples, not a complete runtime schema; values are never emitted. Verify actual CI and environment separately.',
      },
      null,
      2,
    ) + '\n',
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main();
}
