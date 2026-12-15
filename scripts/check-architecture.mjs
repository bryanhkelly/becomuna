import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';
import { checkWebArchitecture } from './web-architecture.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

function walk(directory, files = []) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      if (name === 'dist' || name === 'node_modules') {
        continue;
      }
      walk(path, files);
      continue;
    }
    if (
      name.endsWith('.ts') ||
      name.endsWith('.tsx') ||
      name.endsWith('.mjs')
    ) {
      files.push(path);
    }
  }
  return files;
}

function specifierText(node) {
  if (!node || !ts.isStringLiteral(node.moduleSpecifier)) {
    return undefined;
  }
  return node.moduleSpecifier.text;
}

function contextImportPath(specifier) {
  return (
    specifier.endsWith('/foundation/context.js') ||
    specifier.endsWith('/foundation/context') ||
    specifier === '../../foundation/context.js' ||
    specifier === '../foundation/context.js' ||
    specifier === '../src/foundation/context.js' ||
    specifier === '../../src/foundation/context.js'
  );
}

function namedImportsFromContext(filePath, text) {
  const source = createSourceFile(filePath, text);
  const names = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause?.namedBindings) {
      const specifier = specifierText(node);
      if (!specifier || !contextImportPath(specifier)) {
        ts.forEachChild(node, visit);
        return;
      }
      if (ts.isNamedImports(node.importClause.namedBindings)) {
        for (const element of node.importClause.namedBindings.elements) {
          names.push(element.name.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function importSpecifiers(filePath, text) {
  const source = createSourceFile(filePath, text);
  const specifiers = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      const value = specifierText(node);
      if (value) {
        specifiers.push(value);
      }
    }
    if (ts.isCallExpression(node)) {
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const argument = node.arguments[0];
      if ((isImport || isRequire) && argument && ts.isStringLiteral(argument)) {
        specifiers.push(argument.text);
      }
    }
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specifiers;
}

function createSourceFile(filePath, text) {
  return ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.mjs')
      ? ts.ScriptKind.JS
      : filePath.endsWith('.tsx')
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS,
  );
}

function resolveSpecifier(filePath, specifier) {
  if (!specifier.startsWith('.')) {
    return specifier;
  }
  return normalize(join(dirname(filePath), specifier)).replaceAll('\\', '/');
}

function moduleName(path) {
  const match = path.match(/\/apps\/api\/src\/modules\/([^/]+)\//);
  return match?.[1];
}

function identifierName(node) {
  return ts.isIdentifier(node) ? node.text : undefined;
}

function callTargetsPrincipal(call) {
  const argument = call.arguments[0];
  return ts.isIdentifier(argument) && argument.text === 'principal';
}

function callsPrincipalHelper(node, helperName) {
  return (
    ts.isCallExpression(node) &&
    identifierName(node.expression) === helperName &&
    callTargetsPrincipal(node)
  );
}

function blockCallsPrincipalHelper(body, helperName) {
  if (!ts.isBlock(body)) {
    return (
      ts.isCallExpression(body) &&
      callsPrincipalHelper(body, helperName)
    );
  }
  let found = false;
  const visit = (node) => {
    if (callsPrincipalHelper(node, helperName)) {
      found = true;
    }
    ts.forEachChild(node, visit);
  };
  for (const statement of body.statements) {
    visit(statement);
  }
  return found;
}

function principalBoundaryCallback(callExpr) {
  const callback = callExpr.arguments[3];
  if (!callback) {
    return undefined;
  }
  if (ts.isArrowFunction(callback)) {
    return callback.body;
  }
  if (ts.isFunctionExpression(callback)) {
    return callback.body;
  }
  return undefined;
}

function hasConsecutivePrincipalChecks(block) {
  if (!ts.isBlock(block)) {
    return false;
  }
  const statements = block.statements.filter((statement) =>
    ts.isExpressionStatement(statement),
  );
  for (let index = 0; index < statements.length - 1; index += 1) {
    const first = statements[index]?.expression;
    const second = statements[index + 1]?.expression;
    if (
      callsPrincipalHelper(first, 'requireCommandAttribution') &&
      callsPrincipalHelper(second, 'requireWorkspaceSelection')
    ) {
      return true;
    }
  }
  return false;
}

function isModuleBoundaryFile(filePath) {
  if (!filePath.includes('/apps/api/src/modules/')) {
    return false;
  }
  if (/\/repository\.ts$/.test(filePath) || /\/contracts\.ts$/.test(filePath)) {
    return false;
  }
  return true;
}

function isModuleServiceFile(filePath) {
  return /\/apps\/api\/src\/modules\/[^/]+\/(?:[^/]+-)?service\.ts$/.test(
    filePath,
  );
}

const SESSION_PRINCIPAL_REDUNDANT = [
  {
    helper: 'requireCommandAttribution',
    message:
      'should use withAttributedPrincipal instead of withSessionPrincipal + requireCommandAttribution',
  },
  {
    helper: 'requireWorkspaceSelection',
    message:
      'should use withWorkspacePrincipal or withAttributedPrincipal instead of withSessionPrincipal + requireWorkspaceSelection',
  },
  {
    helper: 'requireAttributedWorkspace',
    message:
      'should use withAttributedPrincipal instead of withSessionPrincipal + requireAttributedWorkspace',
  },
];

const PRINCIPAL_BOUNDARY_RULES = [
  {
    wrapper: 'withSessionPrincipal',
    redundant: SESSION_PRINCIPAL_REDUNDANT,
  },
  {
    wrapper: 'withAttributedPrincipal',
    redundant: [
      {
        helper: 'requireCommandAttribution',
        message:
          'should not repeat requireCommandAttribution inside withAttributedPrincipal',
      },
      {
        helper: 'requireWorkspaceSelection',
        message:
          'should not repeat requireWorkspaceSelection inside withAttributedPrincipal',
      },
      {
        helper: 'requireAttributedWorkspace',
        message:
          'should not repeat requireAttributedWorkspace inside withAttributedPrincipal',
      },
    ],
  },
  {
    wrapper: 'withWorkspacePrincipal',
    redundant: [
      {
        helper: 'requireWorkspaceSelection',
        message:
          'should not repeat requireWorkspaceSelection inside withWorkspacePrincipal',
      },
      {
        helper: 'requireAttributedWorkspace',
        message:
          'should not repeat requireAttributedWorkspace inside withWorkspacePrincipal',
      },
    ],
  },
];

function moduleBoundaryViolations(filePath, source) {
  const problems = [];
  const moduleBoundary = isModuleBoundaryFile(filePath);
  const moduleService = isModuleServiceFile(filePath);
  const moduleRoutes =
    /\/apps\/api\/src\/modules\/[^/]+\/(?:[^/]+-)?routes\.ts$/.test(filePath);
  if (!moduleBoundary && !moduleRoutes) {
    return problems;
  }

  const visit = (node) => {
    if (moduleService && ts.isFunctionDeclaration(node) && node.name) {
      if (node.name.text === 'pageInput') {
        problems.push(
          `${filePath} defines local pageInput; use foundation pageInput from http.js`,
        );
      }
    }
    if (moduleService && ts.isCallExpression(node)) {
      const callee = identifierName(node.expression);
      if (callee === 'limitOf') {
        const [limitArg] = node.arguments;
        if (
          limitArg &&
          ts.isPropertyAccessExpression(limitArg) &&
          ts.isIdentifier(limitArg.expression) &&
          limitArg.expression.text === 'query' &&
          limitArg.name.text === 'limit'
        ) {
          problems.push(
            `${filePath} duplicates foundation pagination; use pageInput from http.js`,
          );
        }
      }
      if (callee === 'decodeCursor') {
        const [cursorArg] = node.arguments;
        if (
          cursorArg &&
          ts.isPropertyAccessExpression(cursorArg) &&
          ts.isIdentifier(cursorArg.expression) &&
          cursorArg.name.text === 'cursor'
        ) {
          problems.push(
            `${filePath} duplicates foundation pagination; use pageInput from http.js`,
          );
        }
      }
    }
    if (moduleBoundary && ts.isCallExpression(node)) {
      const callee = identifierName(node.expression);
      const rule = PRINCIPAL_BOUNDARY_RULES.find((entry) => entry.wrapper === callee);
      if (rule) {
        const body = principalBoundaryCallback(node);
        if (body) {
          for (const redundant of rule.redundant) {
            if (blockCallsPrincipalHelper(body, redundant.helper)) {
              problems.push(`${filePath} ${redundant.message}`);
            }
          }
        }
      }
    }
    if (moduleRoutes) {
      if (
        (ts.isFunctionDeclaration(node) ||
          ts.isArrowFunction(node) ||
          ts.isMethodDeclaration(node)) &&
        node.body
      ) {
        if (hasConsecutivePrincipalChecks(node.body)) {
          problems.push(
            `${filePath} should use requireAttributedWorkspace instead of paired attribution checks`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

/** Analyze API/SDK import boundaries and shared principal/pagination rules. */
export function architectureViolations(filePath, text) {
  const specifiers = importSpecifiers(filePath, text);
  const problems = [];
  const currentModule = moduleName(filePath);
  const foundation = filePath.includes('/apps/api/src/foundation/');
  const route = /\/(?:routes|[^/]+-routes)\.tsx?$/.test(filePath);
  if (filePath.includes('/apps/api/src/modules/')) {
    for (const name of namedImportsFromContext(filePath, text)) {
      if (name === 'withPrincipal') {
        problems.push(
          `${filePath} must not import withPrincipal; use withSessionSql, withSessionPrincipal, withAttributedPrincipal, or withWorkspacePrincipal`,
        );
      }
      if (
        name === 'requireCommandAttribution' &&
        !filePath.endsWith('/sis/safeguarding-intake-service.ts')
      ) {
        problems.push(
          `${filePath} must not import requireCommandAttribution; keep attribution inside exported scope helpers or use withAttributedPrincipal`,
        );
      }
    }
  }
  for (const specifier of specifiers) {
    const resolved = resolveSpecifier(filePath, specifier);
    const importedModule = moduleName(resolved);
    if (
      foundation &&
      (resolved.includes('/apps/api/src/modules/') ||
        specifier.includes('/modules/'))
    ) {
      problems.push(`${filePath} foundation imports module ${specifier}`);
    }
    if (currentModule && importedModule && importedModule !== currentModule) {
      problems.push(
        `${filePath} imports private module ${importedModule} via ${specifier}`,
      );
    }
    if (
      route &&
      (specifier.includes('repository') ||
        specifier === 'pg' ||
        specifier.startsWith('pg/'))
    ) {
      problems.push(`${filePath} route imports persistence ${specifier}`);
    }
    if (
      filePath.includes('/packages/sdk/') &&
      /^(?:react|react-dom|react-native|react-router-dom)(?:\/|$)/.test(
        specifier,
      )
    ) {
      problems.push(`${filePath} SDK imports platform UI ${specifier}`);
    }
    if (
      (filePath.includes('/apps/api/') ||
        filePath.includes('/packages/sdk/')) &&
      specifier.includes('brentwood')
    ) {
      problems.push(`${filePath} imports Brentwood ${specifier}`);
    }
  }
  problems.push(
    ...moduleBoundaryViolations(filePath, createSourceFile(filePath, text)),
  );
  return problems;
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const productFiles = [
    ...walk(join(root, 'apps/api/src')),
    ...walk(join(root, 'packages/sdk/src')),
  ];
  const productProblems = checkWebArchitecture(root);
  for (const file of productFiles) {
    const text = readFileSync(file, 'utf8');
    productProblems.push(
      ...architectureViolations(
        relative(root, file).replaceAll('\\', '/').replace(/^/, '/'),
        text,
      ),
    );
  }

  if (productProblems.length > 0) {
    for (const problem of productProblems) {
      process.stderr.write(`${problem}\n`);
    }
    process.exit(1);
  }

  process.stdout.write(
    `Architecture imports and API boundaries are valid (${productFiles.length} product files).\n`,
  );
}