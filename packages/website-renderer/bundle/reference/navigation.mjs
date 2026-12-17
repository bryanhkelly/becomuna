/** Single, progressively enhanced primary navigation; without JS, links remain visible. */
export function initializeNavigation(doc) {
  const toggle = doc.querySelector('[data-wt-nav-toggle]');
  const nav = doc.querySelector('[data-wt-primary-nav]');
  const media = doc.defaultView?.matchMedia('(max-width: 799px)');
  if (!toggle || !nav || !media) return;
  function setOpen(open) {
    nav.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  function sync() {
    const active = doc.activeElement;
    if (media.matches) {
      toggle.hidden = false;
      setOpen(false);
      if (nav.contains(active)) toggle.focus();
    } else {
      setOpen(true);
      toggle.hidden = true;
      if (active === toggle) nav.querySelector('a[href]')?.focus();
    }
  }
  toggle.addEventListener('click', () => {
    if (media.matches) setOpen(nav.hidden);
  });
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !media.matches || nav.hidden) return;
    if (event.target !== toggle && !nav.contains(event.target)) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  });
  media.addEventListener('change', sync);
  sync();
}
export function navigationScript() {
  return '(' + initializeNavigation.toString() + ')(document);';
}
