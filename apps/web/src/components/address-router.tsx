import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  createPath,
  UNSAFE_createBrowserHistory as createBrowserHistory,
  unstable_HistoryRouter as HistoryRouter,
  useLocation,
  type HistoryRouterProps,
} from 'react-router-dom';
import {
  addressVersion,
  subscribeToAddresses,
  toAppParts,
  toAppPath,
  toBrowserParts,
  toBrowserPath,
} from '../lib/address.js';

type BrowserHistory = HistoryRouterProps['history'];
type To = Parameters<BrowserHistory['push']>[0];

const outbound = (to: To): To =>
  typeof to === 'string'
    ? toBrowserPath(to)
    : to.pathname
      ? toBrowserParts({
          ...to,
          pathname: to.pathname,
          search: to.search ?? '',
          hash: to.hash ?? '',
        })
      : to;

/** Browser history that shows readable addresses and reports canonical ones. */
export function createAddressHistory(history: BrowserHistory): BrowserHistory {
  return {
    get action() {
      return history.action;
    },
    get location() {
      return toAppParts(history.location);
    },
    createHref: (to) => history.createHref(outbound(to)),
    createURL: (to) => history.createURL(outbound(to)),
    encodeLocation: (to) => history.encodeLocation(outbound(to)),
    push: (to, state) => history.push(outbound(to), state),
    replace: (to, state) => history.replace(outbound(to), state),
    go: (delta) => history.go(delta),
    listen: (listener) =>
      history.listen((update) =>
        listener({ ...update, location: toAppParts(update.location) }),
      ),
  };
}

/** Rewrites the current address when its record's name is learned. */
function AddressBar() {
  const location = useLocation();
  const version = useSyncExternalStore(subscribeToAddresses, addressVersion);
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const shown = pathname + search + hash;
    const current = createPath(location);
    // A page may have changed the address itself, such as to drop a token.
    if (toAppPath(shown) !== current) return;
    const readable = toBrowserPath(current);
    if (readable !== shown)
      window.history.replaceState(window.history.state, '', readable);
  }, [location, version]);
  return null;
}

/** Brentwood pages render plain anchors with canonical paths. Give an anchor
 * its readable address as it is reached, so copying it or opening it in a new
 * tab uses that address. */
function useReadableAnchors() {
  useEffect(() => {
    function rewrite(event: Event) {
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href^="/"]')
          : null;
      const href = anchor?.getAttribute('href');
      if (!anchor || !href || href.startsWith('//')) return;
      const readable = toBrowserPath(href);
      if (readable !== href) anchor.setAttribute('href', readable);
    }
    document.addEventListener('pointerover', rewrite);
    document.addEventListener('focusin', rewrite);
    return () => {
      document.removeEventListener('pointerover', rewrite);
      document.removeEventListener('focusin', rewrite);
    };
  }, []);
}

export function AddressRouter({ children }: { children: ReactNode }) {
  const [history] = useState(() =>
    createAddressHistory(createBrowserHistory({ window, v5Compat: true })),
  );
  useReadableAnchors();
  return (
    <HistoryRouter history={history}>
      <AddressBar />
      {children}
    </HistoryRouter>
  );
}
