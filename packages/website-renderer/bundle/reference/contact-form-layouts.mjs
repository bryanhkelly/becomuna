import { escapeHtml } from './util.mjs';
import { topicDestinations, destinationList } from './content-links.mjs';

export function contactInnerHtml(variant, ctx) {
  const title = ctx.page.title ?? 'Contact';
  const inquiry = ctx.website.pages?.find(p => p.intent === 'form');
  const cta = inquiry ? `<p><a class="wt-btn" href="${ctx.pageHref(inquiry.id)}" data-activity-action="website.contact.inquire" data-activity-target="${escapeHtml(inquiry.id)}">Practice an inquiry</a></p>` : '';
  const description = ctx.page.description ?? 'Contact details are not listed for this site.';
  const topics = topicDestinations(ctx);
  const guidance = topics.length ? `<section><h2>Explore the site</h2>${destinationList(topics)}</section>` : '';
  switch (variant) {
    case 'directory':
      return `<section class="wt-contact wt-contact--directory">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-lead">${escapeHtml(description)}</p>
  ${guidance}
${cta}
</section>`;
    case 'location':
      return `<section class="wt-contact wt-contact--location">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  <div class="wt-card"><h2>Visit information</h2><p>${escapeHtml(description)}</p></div>
  ${guidance}
${cta}
</section>`;
    case 'split':
    default:
      return `<section class="wt-contact wt-contact--split">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  <div class="wt-grid wt-grid--2">
    <div class="wt-card"><h2>Connect</h2><p>${escapeHtml(description)}</p>${cta}</div>
    ${guidance ? `<div class="wt-card">${guidance}</div>` : ''}
  </div>
</section>`;
  }
}

export function formInnerHtml(variant, ctx) {
  const title = ctx.page.title ?? 'Form';
  const fields =
    variant === 'guided'
      ? `<fieldset><legend>Step 1 — About you</legend>
  <label>Name<input data-activity-ignore="form-field" autocomplete="off" required maxlength="100" /></label>
  <label>Email<input data-activity-ignore="form-field" type="email" autocomplete="off" required maxlength="160" /></label></fieldset>
  <fieldset><legend>Step 2 — Interest</legend>
  <label>Message<textarea data-activity-ignore="form-field" rows="4" required maxlength="1000"></textarea></label></fieldset>`
      : variant === 'split'
        ? `<div class="wt-form__split">
  <div class="wt-form__help"><h2>Before you write</h2><p class="wt-muted">Use sample information only. Nothing is sent or saved.</p></div>
  <div>
  <label>Name<input data-activity-ignore="form-field" autocomplete="off" required maxlength="100" /></label>
  <label>Email<input data-activity-ignore="form-field" type="email" autocomplete="off" required maxlength="160" /></label>
  <label>Message<textarea data-activity-ignore="form-field" rows="4" required maxlength="1000"></textarea></label>
  </div></div>`
        : `<label>Name<input data-activity-ignore="form-field" autocomplete="off" required maxlength="100" /></label>
  <label>Email<input data-activity-ignore="form-field" type="email" autocomplete="off" required maxlength="160" /></label>
  <label>Message<textarea data-activity-ignore="form-field" rows="4" required maxlength="1000"></textarea></label>`;

  return `<section class="wt-form wt-form--${escapeHtml(variant)}" aria-labelledby="form-title">
  <h1 id="form-title" class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-muted">Practice inquiry form. Use fictional information only; nothing is sent or saved.</p>
  <form class="wt-card" data-wt-demo-form data-activity-action="website.inquiry.validate" data-activity-trigger="submit" method="post">
    <fieldset data-wt-form-controls disabled>${fields}
      <button class="wt-btn" type="submit" data-activity-ignore="form-submit-control">Validate sample inquiry</button>
    </fieldset>
    <p role="status" aria-live="polite" data-wt-form-status></p>
    <noscript><p>Interactive validation requires JavaScript.</p></noscript>
  </form>
</section>`;
}