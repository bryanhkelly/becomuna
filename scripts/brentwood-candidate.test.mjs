import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import {
  candidateCompilerHost,
  candidateDeclarations,
} from './brentwood-candidate.mjs';

test('candidate imports never fall back to a pinned declaration', () => {
  const root = mkdtempSync(join(tmpdir(), 'brentwood-compatibility-'));
  try {
    mkdirSync(join(root, 'dist'));
    writeFileSync(
      join(root, 'dist', 'index.d.ts'),
      'export declare const candidateOnly: string;',
    );
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        name: '@becomuna/brentwood',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    );
    const declarations = candidateDeclarations(root);
    const options = {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
    };
    const host = candidateCompilerHost(options, declarations);
    const resolved = host.resolveModuleNames(
      ['@becomuna/brentwood', '@becomuna/brentwood/pages'],
      join(root, 'consumer.ts'),
    );
    assert.equal(
      resolved[0].resolvedFileName,
      declarations.get('@becomuna/brentwood'),
    );
    assert.equal(resolved[1], undefined);
    writeFileSync(
      join(root, 'consumer.ts'),
      "import { candidateOnly } from '@becomuna/brentwood'; const valid: string = candidateOnly; void valid;",
    );
    const program = ts.createProgram(
      [join(root, 'consumer.ts')],
      options,
      host,
    );
    assert.deepEqual(ts.getPreEmitDiagnostics(program), []);
    writeFileSync(
      join(root, 'consumer.ts'),
      "import { candidateOnly } from '@becomuna/brentwood'; const invalid: number = candidateOnly; void invalid;",
    );
    assert.ok(
      ts
        .getPreEmitDiagnostics(
          ts.createProgram([join(root, 'consumer.ts')], options, host),
        )
        .some((diagnostic) => diagnostic.code === 2322),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
