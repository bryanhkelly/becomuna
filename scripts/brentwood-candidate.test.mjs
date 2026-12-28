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
    const host = candidateCompilerHost(options, declarations, {
      candidateRoot: root,
      consumerAnchor: join(root, 'consumer.ts'),
    });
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

test('isolated archive declarations resolve dependencies from the real consumer', () => {
  const root = mkdtempSync(join(tmpdir(), 'brentwood-archive-'));
  try {
    const archive = join(root, 'archive');
    const consumer = join(root, 'consumer');
    mkdirSync(join(archive, 'dist'), { recursive: true });
    mkdirSync(join(consumer, 'node_modules', 'candidate-peer'), {
      recursive: true,
    });
    writeFileSync(
      join(archive, 'dist', 'index.d.ts'),
      "import type { Peer } from 'candidate-peer'; export declare const data: Peer;",
    );
    writeFileSync(
      join(archive, 'package.json'),
      JSON.stringify({
        name: '@becomuna/brentwood',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    );
    writeFileSync(
      join(consumer, 'node_modules', 'candidate-peer', 'package.json'),
      JSON.stringify({ name: 'candidate-peer', types: 'index.d.ts' }),
    );
    writeFileSync(
      join(consumer, 'node_modules', 'candidate-peer', 'index.d.ts'),
      'export interface Peer { value: number }',
    );
    const entry = join(consumer, 'consumer.ts');
    writeFileSync(
      entry,
      "import { data } from '@becomuna/brentwood'; const n: number = data.value; void n;",
    );
    const options = {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
    };
    const host = candidateCompilerHost(
      options,
      candidateDeclarations(archive),
      { candidateRoot: archive, consumerAnchor: entry },
    );
    assert.deepEqual(
      ts.getPreEmitDiagnostics(ts.createProgram([entry], options, host)),
      [],
    );
    writeFileSync(
      entry,
      "import { data } from '@becomuna/brentwood'; const invalid: string = data.value; void invalid;",
    );
    assert.ok(
      ts
        .getPreEmitDiagnostics(ts.createProgram([entry], options, host))
        .some((diagnostic) => diagnostic.code === 2322),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
