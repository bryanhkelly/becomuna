/** Lightweight static checks on reference HTML output (not a substitute for manual WCAG review). */

export function validateRenderedShell(html, { label = 'page' } = {}) {
  const errors = [];
  if (!/<html[^>]*\slang="en"/i.test(html)) errors.push(`${label}: missing html lang="en"`);
  if (!html.includes('class="wt-skip"') || !html.includes('href="#main"')) {
    errors.push(`${label}: missing skip link to #main`);
  }
  if (!/<main[^>]*\bid="main"/i.test(html)) errors.push(`${label}: missing <main id="main">`);
  if (!/<title>[^<]{1,500}<\/title>/.test(html)) errors.push(`${label}: missing or empty <title>`);
  if (!html.includes('data-wt-pack=')) errors.push(`${label}: missing data-wt-pack`);
  if (!html.includes('data-wt-intent=')) errors.push(`${label}: missing data-wt-intent`);
  if (!html.includes('data-wt-composition=')) errors.push(`${label}: missing data-wt-composition`);
  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  if (h1Count !== 1) errors.push(`${label}: expected exactly one h1, got ${h1Count}`);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  if (new Set(ids).size !== ids.length) errors.push(`${label}: duplicate element ID`);
  return { status: errors.length ? 'failed' : 'passed', errors };
}

export function validateRenderedShellBatch(samples) {
  const errors = [];
  for (const sample of samples) {
    const result = validateRenderedShell(sample.html, { label: sample.label });
    if (result.status !== 'passed') errors.push(...result.errors);
  }
  return {
    status: errors.length ? 'failed' : 'passed',
    errors,
    checked: samples.length,
  };
}