import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

/** WCAG 2.2 A and AA, the level Becomuna pages are held to. */
export const accessibilityTags = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
];

/** These stop a release. Lesser impacts are recorded for follow-up. */
export const blockingImpacts = ['critical', 'serious'];

/** Splits axe violations by the policy above, one line per rule. */
export function accessibilityFindings(violations, label, width) {
  const findings = violations.map(({ id, impact, help, nodes }) => ({
    label,
    width,
    rule: id,
    // An unrated violation is treated as blocking until someone looks at it.
    impact: impact ?? 'serious',
    help,
    targets: nodes.slice(0, 5).map((node) => node.target.flat().join(' ')),
    count: nodes.length,
    detail: nodes[0]?.failureSummary ?? '',
  }));
  return {
    findings,
    blocking: findings.filter(({ impact }) => blockingImpacts.includes(impact)),
  };
}

export function describeFindings(findings) {
  return findings
    .map(
      ({ label, width, impact, rule, help, count, targets, detail }) =>
        `${label} at ${width}: ${impact} ${rule} (${help}), ${count} element(s): ${targets.join(', ')}\n${detail}`,
    )
    .join('\n');
}

/** Lets fades and slides finish, so colors are measured as they settle.
 * Endless ones, such as a spinner, are not waited for. */
async function settleAnimations(page) {
  await page.evaluate(() => {
    const finite = globalThis.document
      .getAnimations()
      .filter(
        ({ effect }) => effect && effect.getComputedTiming().endTime < Infinity,
      );
    return Promise.race([
      Promise.allSettled(finite.map(({ finished }) => finished)).then(() => {}),
      new Promise((resolve) => globalThis.setTimeout(resolve, 2_000)),
    ]);
  });
}

/** Runs axe on the page as it is now, dialogs and menus included. */
export async function checkAccessibility(page, label, width) {
  if (!(await page.evaluate(() => Boolean(globalThis.axe))))
    await page.evaluate(axeSource);
  await settleAnimations(page);
  const violations = await page.evaluate(async (tags) => {
    const results = await globalThis.axe.run(globalThis.document, {
      runOnly: { type: 'tag', values: tags },
      resultTypes: ['violations'],
    });
    return results.violations.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      nodes: nodes.map(({ target, failureSummary }) => ({
        target,
        failureSummary,
      })),
    }));
  }, accessibilityTags);
  return accessibilityFindings(violations, label, width);
}
