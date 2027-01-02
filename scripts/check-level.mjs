/**
 * Chooses how much GitHub checks before a revision may be released.
 *
 *   none       nothing
 *   quick      rules, types, lint, unit tests and builds
 *   standard   quick, every API workflow and the browser regression
 *   extensive  standard, database scenarios, upgrades and documents
 *
 * A level given by hand wins, then a `Checks: <level>` line in the newest
 * commit message, then the default the workflow sets, then what the changed
 * files call for.
 *
 *   node scripts/check-level.mjs
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const levels = ['none', 'quick', 'standard', 'extensive'];

/** The level a commit message asks for; an unknown one is refused. */
export function requestedLevel(message) {
  const asked = [...message.matchAll(/^checks:[ \t]*(\S*)[ \t]*$/gim)].at(-1);
  if (!asked) return undefined;
  const level = asked[1].toLowerCase();
  if (!levels.includes(level))
    throw new Error(`"Checks:" must be one of ${levels.join(', ')}.`);
  return level;
}

const extensive = [
  /^packages\/database\//,
  /^\.github\//,
  /^apps\/api\/src\/foundation\//,
  /^packages\/website-renderer\//,
  /^(package|package-lock)\.json$/,
];

/** What the changed files call for. Unknown changes get every check. */
export function levelForFiles(files) {
  if (!files?.length) return 'extensive';
  if (files.some((file) => extensive.some((rule) => rule.test(file))))
    return 'extensive';
  return files.every((file) => file.endsWith('.md')) ? 'quick' : 'standard';
}

export function chooseLevel({ manual, message, standing, files }) {
  if (manual) {
    if (!levels.includes(manual)) throw new Error(`Unknown level ${manual}.`);
    return { level: manual, reason: 'chosen by hand' };
  }
  const requested = requestedLevel(message ?? '');
  if (requested) return { level: requested, reason: 'asked for in the commit' };
  if (standing) {
    if (!levels.includes(standing))
      throw new Error(`Unknown level ${standing}.`);
    return { level: standing, reason: 'the default for now' };
  }
  return { level: levelForFiles(files), reason: 'from the changed files' };
}

function changedFiles(base) {
  if (!/^[0-9a-f]{40}$/.test(base ?? '') || /^0+$/.test(base)) return undefined;
  try {
    return execFileSync('git', ['diff', '--name-only', base, 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    // The base is not in this clone.
    return undefined;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { level, reason } = chooseLevel({
    manual: process.env.CHECK_LEVEL,
    message: process.env.CHECK_MESSAGE,
    standing: process.env.CHECK_DEFAULT,
    files: changedFiles(process.env.CHECK_BASE),
  });
  process.stdout.write(`Checks: ${level} (${reason}).\n`);
  const rank = levels.indexOf(level);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `level=${level}\nquick=${rank >= 1}\nstandard=${rank >= 2}\nextensive=${rank >= 3}\n`,
    );
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `Checks: **${level}** (${reason}).\n`,
    );
}
