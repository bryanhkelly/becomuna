// Route pages render a canonical Brentwood page export; see
// docs/engineering/WEB-APPLICATION-COMPOSITION.md#canonical-page-compositions.
import ts from 'typescript';

const statuses = new Set([
  'canonical',
  'pending',
  'needs-brentwood-page',
  'exempt',
]);

/** Names imported from the Brentwood package, keyed by local binding. */
function brentwoodImports(path, source) {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const bindings = new Map();
  const rendered = new Set();
  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      (node.moduleSpecifier.text === '@becomuna/brentwood' ||
        node.moduleSpecifier.text === '@becomuna/brentwood/pages' ||
        node.moduleSpecifier.text === '@becomuna/brentwood/domain' ||
        node.moduleSpecifier.text === '@becomuna/brentwood/analytics') &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings) &&
      !node.importClause.isTypeOnly
    ) {
      for (const element of node.importClause.namedBindings.elements) {
        if (element.isTypeOnly) continue;
        bindings.set(
          element.name.text,
          (element.propertyName ?? element.name).text,
        );
      }
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName)
    )
      rendered.add(node.tagName.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { bindings, rendered };
}

/**
 * @param {{ migrationCeiling: number, pages: Record<string, {status: string, brentwood?: string | string[], reason?: string}> }} inventory
 * @param {Map<string, string>} files page file name -> source
 * @param {Set<string>} pageExports page exports of the pinned Brentwood archive
 */
export function pageCompositionFailures(inventory, files, pageExports) {
  const failures = [];
  const pages = inventory.pages ?? {};
  let migrating = 0;
  for (const name of Object.keys(pages)) {
    if (!files.has(name))
      failures.push(`page-compositions.json lists missing page ${name}`);
  }
  for (const [name, source] of files) {
    const entry = pages[name];
    if (!entry) {
      failures.push(
        `${name}: a new route page must render a canonical Brentwood page export and be listed as canonical in apps/web/page-compositions.json`,
      );
      continue;
    }
    if (!statuses.has(entry.status)) {
      failures.push(`${name}: unknown status ${entry.status}`);
      continue;
    }
    const { bindings, rendered } = brentwoodImports(name, source);
    const used = [...bindings]
      .filter(
        ([local, imported]) => pageExports.has(imported) && rendered.has(local),
      )
      .map(([, imported]) => imported);
    const targets = [entry.brentwood ?? []].flat();
    for (const target of targets) {
      if (!pageExports.has(target))
        failures.push(
          `${name}: ${target} is not a page export of the pinned Brentwood archive`,
        );
    }
    if (entry.status === 'canonical') {
      if (!targets.length)
        failures.push(`${name}: a canonical page names its Brentwood export`);
      for (const target of targets) {
        if (!used.includes(target))
          failures.push(`${name}: must import and render Brentwood ${target}`);
      }
    } else if (entry.status === 'exempt') {
      if (!entry.reason)
        failures.push(`${name}: an exempt page records its reason`);
      if (used.length)
        failures.push(
          `${name}: renders ${used.join(', ')}; mark it canonical instead of exempt`,
        );
    } else {
      migrating += 1;
      if (entry.status === 'pending' && !targets.length)
        failures.push(`${name}: a pending page names its Brentwood target`);
      if (used.length)
        failures.push(
          `${name}: renders ${used.join(', ')}; mark it canonical and lower migrationCeiling`,
        );
    }
  }
  if (migrating > inventory.migrationCeiling)
    failures.push(
      `${migrating} route pages are not canonical; the ceiling is ${inventory.migrationCeiling}. Compose new pages from a Brentwood page export.`,
    );
  else if (migrating < inventory.migrationCeiling)
    failures.push(
      `Lower migrationCeiling in apps/web/page-compositions.json to ${migrating}.`,
    );
  return failures;
}
