// Candidate consumer checks do not replace the approved archive or lockfile.
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const packageName = '@becomuna/brentwood';

/** Use only declaration paths exported by the actual built candidate package.
 * Missing exports must not fall back to the installed production pin. */
export function candidateDeclarations(directory) {
  const root = realpathSync(directory);
  const manifest = JSON.parse(
    readFileSync(resolve(root, 'package.json'), 'utf8'),
  );
  if (manifest.name !== packageName || !manifest.exports)
    throw new Error('Expected a built @becomuna/brentwood package directory');
  const declarations = new Map();
  for (const [subpath, entry] of Object.entries(manifest.exports)) {
    if (!entry || typeof entry !== 'object' || typeof entry.types !== 'string')
      continue;
    if (subpath !== '.' && !subpath.startsWith('./'))
      throw new Error('Invalid candidate export');
    const path = realpathSync(resolve(root, entry.types));
    const within = relative(root, path);
    if (within === '..' || within.startsWith('../') || isAbsolute(within))
      throw new Error('Candidate declaration escapes its package');
    if (!path.endsWith('.d.ts'))
      throw new Error('Candidate export is not a TypeScript declaration');
    declarations.set(
      subpath === '.' ? packageName : packageName + subpath.slice(1),
      path,
    );
  }
  if (!declarations.has(packageName))
    throw new Error('Candidate is missing its root declaration export');
  return declarations;
}

/** Resolve consumer imports to the exact candidate, not the approved pin.
 * A release archive can live outside the consumer's node_modules. Its bare
 * dependency/peer imports must resolve from the actual consumer, not from
 * the build checkout (which may hide missing dependencies) or a temp folder.
 * Candidate-relative declarations still resolve within the candidate. */
export function candidateCompilerHost(
  options,
  declarations,
  { candidateRoot, consumerAnchor },
) {
  const root = realpathSync(candidateRoot);
  const host = ts.createCompilerHost(options);
  host.resolveModuleNames = (names, containingFile) =>
    names.map((name) => {
      if (name === packageName || name.startsWith(packageName + '/')) {
        const declaration = declarations.get(name);
        return declaration
          ? {
              resolvedFileName: declaration,
              extension: ts.Extension.Dts,
              isExternalLibraryImport: true,
            }
          : undefined;
      }
      const path = relative(root, containingFile);
      const inCandidate =
        path === '' ||
        (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
      const bareDependency =
        !name.startsWith('.') && !name.startsWith('#') && !isAbsolute(name);
      return ts.resolveModuleName(
        name,
        inCandidate && bareDependency ? consumerAnchor : containingFile,
        options,
        host,
      ).resolvedModule;
    });
  return host;
}
