import test from 'node:test';
import assert from 'node:assert/strict';
import { offerHtml } from '../bundle/reference/offer.mjs';
import { validateActivityMarkup } from '../bundle/reference/validate-activity-markup.mjs';

const context = { pageId: 'future-page', pageIds: ['future-page', 'home'] };
const validate = (markup) =>
  validateActivityMarkup(
    '<html><body data-activity-page="future-page">' + markup + '</body></html>',
    context,
  );
test('future page and policy-declared controls pass without reading visitor values', () => {
  assert.equal(
    validate(`
    <a href="#main" data-activity-ignore="accessibility">Skip</a>
    <a href="index.html" data-activity-action="website.navigation.select" data-activity-target="home">Home</a>
    <form data-activity-action="website.inquiry.validate" data-activity-trigger="submit">
      <input data-activity-ignore="form-field" value="synthetic-secret">
      <textarea data-activity-ignore="form-field">synthetic-secret</textarea>
      <button type="submit" data-activity-ignore="form-submit-control">Validate</button>
    </form>
    <select data-activity-trigger="change" data-activity-action="website.schedule.month"></select>
    <details><summary data-activity-action="website.faq.toggle">Question</summary></details>
  `).status,
    'passed',
  );
});
test('new controls require governed semantics, known targets, correct triggers and limited exclusions', () => {
  for (const markup of [
    '<button type="button">New action</button>',
    '<a href="somewhere" data-activity-action="website.unregistered.action">New</a>',
    '<a href="somewhere" data-activity-action="website.navigation.select" data-activity-target="not-a-page">New</a>',
    '<button type="button" data-activity-ignore="accessibility">New</button>',
    '<select data-activity-action="website.schedule.month"></select>',
    '<form data-activity-action="website.inquiry.validate"></form>',
    '<input type="search" data-activity-ignore="form-field">',
    '<a href="index.html" data-activity-ignore="accessibility">New</a>',
    '<button data-activity-action="website.navigation.toggle" data-activity-ignore="form-submit-control">New</button>',
  ])
    assert.equal(validate(markup).status, 'failed', markup);
  assert.equal(
    validateActivityMarkup('<body data-activity-page="home"></body>', context)
      .status,
    'failed',
  );
});

test('validated operational offers use stable action IDs without a URL or deployment ID as the activity target', () => {
  for (const kind of ['purchase', 'register']) {
    const item = {
      title: 'Class',
      offer: {
        action: {
          kind,
          href: 'https://app.example.test/discover/0a000000-0000-4000-8000-000000000001',
        },
      },
    };
    const html = offerHtml(item);
    assert.match(
      html,
      new RegExp('data-activity-action="website.offer.' + kind + '"'),
    );
    assert.doesNotMatch(html, /data-activity-target=/);
    assert.equal(validate(html).status, 'passed');
  }
  assert.equal(
    offerHtml({
      title: 'Unsupported',
      offer: {
        action: { kind: 'donate', href: 'https://app.example.test/discover/1' },
      },
    }),
    '',
  );
});
