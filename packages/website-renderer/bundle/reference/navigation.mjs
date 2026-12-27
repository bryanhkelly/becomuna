/** Single, progressively enhanced primary navigation; without JS, links remain visible. */
export function initializeNavigation(doc) {
  const toggle = doc.querySelector('[data-wt-nav-toggle]');
  const nav = doc.querySelector('[data-wt-primary-nav]');
  const media = doc.defaultView?.matchMedia('(max-width: 799px)');
  if (!toggle || !nav || !media) return;
  const menus = [...(nav.querySelectorAll?.('[data-wt-subnav-toggle]') ?? [])]
    .map(button => ({ button, list: doc.getElementById(button.getAttribute('aria-controls')) }))
    .filter(menu => menu.list);
  function setMenu(menu, open) {
    menu.list.hidden = !open;
    menu.button.setAttribute('aria-expanded', String(open));
    // A menu that would cross the window edge lines up with the end of its item instead.
    menu.list.removeAttribute('data-align');
    if (open && !media.matches) {
      const box = menu.list.getBoundingClientRect();
      if (box.left < 0 || box.right > doc.documentElement.clientWidth) menu.list.setAttribute('data-align', 'end');
    }
  }
  // Small screens list every page inside the opened navigation, so the menus are a desktop control.
  function syncMenus() {
    for (const menu of menus) {
      const active = doc.activeElement;
      if (!media.matches && menu.list.contains(active)) menu.button.previousElementSibling?.focus();
      menu.button.hidden = media.matches;
      setMenu(menu, media.matches);
    }
  }
  for (const menu of menus) menu.button.addEventListener('click', () => {
    const open = menu.list.hidden;
    for (const other of menus) setMenu(other, open && other === menu);
  });
  function closeMenusOutside(target) {
    if (media.matches) return;
    for (const menu of menus) if (target !== menu.button && !menu.list.contains(target)) setMenu(menu, false);
  }
  if (menus.length) {
    doc.addEventListener('click', event => closeMenusOutside(event.target));
    doc.addEventListener('focusin', event => closeMenusOutside(event.target));
    doc.addEventListener('keydown', event => {
      const menu = event.key === 'Escape' && !media.matches && menus.find(entry => !entry.list.hidden);
      if (!menu) return;
      event.preventDefault();
      setMenu(menu, false);
      menu.button.focus();
    });
  }
  function setOpen(open) {
    nav.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  function sync() {
    const active = doc.activeElement;
    syncMenus();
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
