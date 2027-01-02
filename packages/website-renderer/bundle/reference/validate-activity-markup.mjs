// Static governance check for trusted reference-renderer HTML only. It does
// not observe visitors, collect values, or establish production consent.
const actions = new Set([
  'website.navigation.select', 'website.navigation.home', 'website.navigation.toggle',
  'website.footer.navigate', 'website.hero.explore', 'website.hero.contact',
  'website.hero.search', 'website.hero.destination', 'website.overview.navigate',
  'website.content.open', 'website.breadcrumb.home', 'website.related.navigate',
  'website.directory.open', 'website.detail.inquire', 'website.contact.inquire',
  'website.campaign.explore', 'website.comparison.open', 'website.resource.open',
  'website.faq.toggle', 'website.filter.scope', 'website.filter.kind',
  'website.schedule.date', 'website.schedule.month', 'website.schedule.clear',
  'website.schedule.format', 'website.schedule.open', 'website.search.use',
  'website.inquiry.validate', 'website.inquiry.submit', 'website.offer.purchase', 'website.offer.register',
  'website.offer.waitlist', 'website.offer.apply', 'website.offer.request', 'website.offer.details',
]);

const attr = (tag, name) => tag.match(new RegExp('\\s' + name + '="([^"]*)"','i'))?.[1];

export function validateActivityMarkup(html, { pageId, pageIds, label = pageId } = {}) {
  const errors = [];
  const fail = message => errors.push(label + ': ' + message);
  const markup = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const body = markup.match(/<body\b[^>]*>/i)?.[0] ?? '';
  if (!pageId || attr(body, 'data-activity-page') !== pageId) {
    fail('body activity page ID is missing or does not match the declared page');
  }
  const allowedTargets = new Set(pageIds ?? []);
  for (const match of markup.matchAll(/<(a|button|input|select|textarea|form|summary)\b[^>]*>/gi)) {
    const tag = match[0], element = match[1].toLowerCase();
    const action = attr(tag, 'data-activity-action');
    const ignore = attr(tag, 'data-activity-ignore');
    const trigger = attr(tag, 'data-activity-trigger');
    const target = attr(tag, 'data-activity-target');
    // Exclude accessibility navigation, private text fields, and the submit
    // button whose containing form owns the submission event.
    const permittedIgnore =
      (ignore === 'accessibility' && element === 'a' && attr(tag, 'href') === '#main') ||
      (ignore === 'form-field' && (element === 'textarea' ||
        (element === 'input' && [undefined, 'text', 'email'].includes(attr(tag, 'type'))))) ||
      (ignore === 'form-token' && element === 'input' && attr(tag, 'type') === 'hidden' && attr(tag, 'name') === 'submissionToken') ||
      (ignore === 'form-submit-control' && element === 'button' && attr(tag, 'type') === 'submit');
    if (ignore !== undefined) {
      if (!permittedIgnore || action !== undefined || target !== undefined || trigger !== undefined) {
        fail('invalid activity exclusion on ' + element);
      }
      continue;
    }
    if (!action || !actions.has(action)) {
      fail('unclassified activity control: ' + element);
      continue;
    }
    if (target !== undefined && !allowedTargets.has(target)) {
      fail('activity target is not a declared site page');
    }
    const expectedTrigger = element === 'form' ? 'submit'
      : element === 'select' || element === 'input' ? 'change' : undefined;
    if (trigger !== expectedTrigger) fail('activity trigger does not match control: ' + element);
    if (element === 'textarea') fail('text area cannot be collected as an action');
  }
  return { status: errors.length ? 'failed' : 'passed', errors };
}
