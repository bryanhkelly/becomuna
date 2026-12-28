// Read-only consumer contract check, before approving or promoting a package.
// npm run sdk:prepare && node scripts/check-brentwood-candidate.mjs ../brentwood
import console from 'node:console';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';
import {
  candidateCompilerHost,
  candidateDeclarations,
} from './brentwood-candidate.mjs';
import { pageCompositionFailures } from './page-compositions.mjs';

const directory = process.argv[2];
if (!directory) throw new Error('Pass a built Brentwood package directory');
const root = fileURLToPath(new URL('../', import.meta.url));
const candidate = resolve(directory);
const declarations = candidateDeclarations(candidate);
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const catalog = JSON.parse(
  readFileSync(resolve(candidate, 'dist/catalog.json'), 'utf8'),
);
const pageExports = new Set(
  catalog.exports
    .filter((item) => item.kind === 'value' && /Page$/.test(item.name))
    .map((item) => item.name),
);
const pagesDirectory = 'apps/web/src/pages';
const failures = pageCompositionFailures(
  JSON.parse(read('apps/web/page-compositions.json')),
  new Map(
    readdirSync(resolve(root, pagesDirectory))
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => [name, read(pagesDirectory + '/' + name)]),
  ),
  pageExports,
);
const configFile = resolve(root, 'apps/web/tsconfig.json');
const loaded = ts.readConfigFile(configFile, ts.sys.readFile);
if (loaded.error)
  throw new Error(
    ts.flattenDiagnosticMessageText(loaded.error.messageText, '\n'),
  );
const parsed = ts.parseJsonConfigFileContent(
  loaded.config,
  ts.sys,
  resolve(root, 'apps/web'),
);
const options = { ...parsed.options, noEmit: true };
const program = ts.createProgram(
  parsed.fileNames,
  options,
  candidateCompilerHost(options, declarations, {
    candidateRoot: candidate,
    consumerAnchor: resolve(root, 'apps/web/src/app.tsx'),
  }),
);
const errors = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
if (errors.length || failures.length) {
  for (const message of failures) console.error(message);
  console.error(
    ts.formatDiagnosticsWithColorAndContext(errors, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    }),
  );
  process.exitCode = 1;
} else {
  console.log(
    'Candidate Brentwood declarations and page exports satisfy the actual Becomuna consumer.',
  );
}
