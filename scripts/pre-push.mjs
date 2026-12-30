// The checks run before a push to main or a verify branch. Independent ones run
// side by side, and only code that differs from main is linted: `verify` still
// lints and format-checks everything. A change to a type can therefore break
// the lint of a file that did not change, and that is found by `verify`.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** Files that decide how every other file is linted. */
const LINT_WIDE =
  /^(?:eslint\.config\.mjs|package-lock\.json|\.prettierrc[^/]*|\.prettierignore|(?:.*\/)?package\.json|(?:.*\/)?tsconfig[^/]*\.json)$/;
/** Past this many files a full lint is as quick. */
const FEW = 150;

/** What to lint for these changed files: everything, or the ones that remain. */
export function lintPlan(changed, exists = existsSync) {
  if (changed.some((file) => LINT_WIDE.test(file))) return { all: true };
  const files = changed.filter((file) => LINTED.test(file) && exists(file));
  return files.length > FEW ? { all: true } : { all: false, files };
}

/** Files that differ from main, or null when that cannot be told. */
function changedFiles() {
  try {
    const base = execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return execFileSync('git', ['diff', '--name-only', '-z', base, 'HEAD'], {
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** The end of a long output, where the checks say what failed. */
const ending = (output = '') => output.split('\n').slice(-40).join('\n');

async function check(label, command, args) {
  const started = Date.now();
  try {
    await run(command, args, { maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    process.stderr.write(
      `\npre-push: ${label} failed\n${ending(error.stdout)}${ending(error.stderr) || error.message}\n`,
    );
    return false;
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  process.stdout.write(`pre-push: ${label} passed (${seconds}s)\n`);
  return true;
}
const script = (label, name) => check(label, 'npm', ['run', '--silent', name]);

/** Lint reads the built SDK types, so it follows sdk:prepare. */
async function code(changed) {
  if (!(await script('contracts and SDK', 'sdk:prepare'))) return false;
  const plan = changed ? lintPlan(changed) : { all: true };
  if (plan.all) return script('lint, every file', 'lint');
  const lint =
    !plan.files.length ||
    check(`lint, ${plan.files.length} changed files`, 'npx', [
      'eslint',
      '--max-warnings',
      '0',
      '--no-warn-ignored',
      ...plan.files,
    ]);
  const present = changed.filter((file) => existsSync(file));
  const format =
    !present.length ||
    check(`format, ${present.length} changed files`, 'npx', [
      'prettier',
      '--check',
      '--ignore-unknown',
      ...present,
    ]);
  return (await Promise.all([lint, format])).every(Boolean);
}

async function main() {
  const passed = await Promise.all([
    script('database model', 'db:verify'),
    script('migrations and register', 'migrations:check'),
    script('documentation', 'docs:check'),
    script('structure', 'architecture:check'),
    script('operations and their screens', 'features:check'),
    code(changedFiles()),
  ]);
  if (!passed.every(Boolean)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
