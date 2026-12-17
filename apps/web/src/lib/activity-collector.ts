import type { ActivityQueue } from './activity-queue.js';

/** Host-driven collection, with an explicit classified page rather than
 * location.pathname. No keystrokes, labels, URLs or form values are read. */
export function attachActivityCollector(
  doc: Document,
  queue: ActivityQueue,
  pageId: () => string | undefined,
) {
  function click(event: MouseEvent) {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0) {
      return;
    }
    const view = doc.defaultView;
    if (!view || !(event.target instanceof view.Element)) return;
    const control = event.target.closest('[data-activity-action]');
    if (
      !control ||
      control.closest('[disabled], [aria-disabled="true"], [inert]') ||
      control.closest('[hidden]')
    ) {
      return;
    }
    const actionId = control.getAttribute('data-activity-action');
    const page = pageId();
    if (actionId && page) {
      queue.enqueue({ kind: 'action', pageId: page, actionId });
    }
  }

  doc.addEventListener('click', click);
  return () => doc.removeEventListener('click', click);
}
