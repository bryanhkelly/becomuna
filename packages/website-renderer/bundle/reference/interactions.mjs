/** Local reference interactions. No external requests, persistence, or production submission. */
export function matchesEntry(entry, { query = '', kind = '', scoped = false } = {}) {
  const words = String(query).trim().toLocaleLowerCase('en-US').split(/\s+/).filter(Boolean);
  const text = String(entry.text ?? '').toLocaleLowerCase('en-US');
  return (!kind || entry.kind === kind) && (!scoped || entry.inScope === 'true')
    && words.every(word => text.includes(word));
}

export function initializeInteractions(doc, matches) {
  const search = doc.querySelector('[data-wt-search]');
  const status = doc.querySelector('[data-wt-search-status]');
  const results = doc.querySelector('[data-wt-search-results]');
  const cards = Array.from((results || doc).querySelectorAll('[data-wt-entry]'));
  const filters = Array.from(doc.querySelectorAll('[data-wt-filters]'));
  let kind = '', scoped = search?.dataset.scope === 'section' && cards.some(card => card.dataset.inScope === 'true');
  function apply() {
    let count = 0;
    for (const card of cards) {
      card.hidden = !matches(card.dataset, { query: search?.value || '', kind, scoped });
      if (!card.hidden) count++;
    }
    const scopeLabel = doc.querySelector('[data-wt-scope-label]');
    if (scopeLabel) scopeLabel.textContent = scoped ? 'This section' : 'Entire site';
    if (status) status.textContent = count + (count === 1 ? ' match' : ' matches') + (count ? '' : ' — try another search or filter.');
    for (const group of filters) {
      for (const button of group.querySelectorAll('[data-wt-kind],[data-wt-scope]')) {
        const active = button.hasAttribute('data-wt-kind') ? button.dataset.wtKind === kind
          : (button.dataset.wtScope === 'section') === scoped;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('is-active', active);
      }
    }
  }
  if (search) {
    search.disabled = false;
    search.addEventListener('input', apply);
  }
  for (const group of filters) {
    if (!cards.length) continue;
    group.hidden = false;
    for (const button of group.querySelectorAll('[data-wt-kind],[data-wt-scope]')) {
      button.addEventListener('click', () => {
        if (button.hasAttribute('data-wt-kind')) kind = button.dataset.wtKind;
        else scoped = button.dataset.wtScope === 'section';
        apply();
      });
    }
  }
  if (search || filters.length) apply();
  for (const form of doc.querySelectorAll('[data-wt-demo-form]')) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      form.reset();
      form.querySelector('[data-wt-form-status]').textContent = 'Sample inquiry validated. Nothing was sent or saved.';
    });
    form.querySelector('fieldset[data-wt-form-controls]').disabled = false;
  }
}

export function interactionScript() {
  return '(' + initializeInteractions.toString() + ')(document, ' + matchesEntry.toString() + ');';
}
