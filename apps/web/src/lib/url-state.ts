import { useCallback, useContext } from 'react';
import {
  UNSAFE_NavigationContext as NavigationContext,
  useLocation,
  useSearchParams,
  type Location,
} from 'react-router-dom';

/** Parse one query value against a closed set; anything else is the default. */
export function urlChoice<T extends string>(
  value: string | null,
  choices: readonly T[],
  fallback: T,
): T {
  return choices.find((choice) => choice === value) ?? fallback;
}

/** Copy the parameters and set or remove one; the default is never written. */
export function withUrlValue(
  current: URLSearchParams,
  name: string,
  value: string,
  fallback: string,
): URLSearchParams {
  const next = new URLSearchParams(current);
  if (!value || value === fallback) next.delete(name);
  else next.set(name, value);
  return next;
}

/**
 * Query parameters and a setter that changes the current address. The router
 * draws a new address after it has changed, so a second change made before that
 * drawing must start from the router's history, not from the drawn parameters,
 * or it would undo the first.
 */
export function useUrlParams(): [
  URLSearchParams,
  (change: (current: URLSearchParams) => URLSearchParams) => void,
] {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { navigator } = useContext(NavigationContext);
  const update = useCallback(
    (change: (current: URLSearchParams) => URLSearchParams) => {
      const { location } = navigator as { location?: Location };
      const current =
        location?.pathname === pathname
          ? new URLSearchParams(location.search)
          : params;
      setParams(change(current), { replace: true });
    },
    [navigator, params, pathname, setParams],
  );
  return [params, update];
}

/**
 * Presentation state (selected tab, filter or view) kept in the address so a
 * refresh, a shared link or Back restores the same position. Only closed,
 * non-sensitive choices belong here, never record contents or draft input.
 * Changes replace the current history entry so Back leaves the page.
 */
export function useUrlChoice<T extends string>(
  name: string,
  choices: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const [params, updateParams] = useUrlParams();
  const value = urlChoice(params.get(name), choices, fallback);
  const update = useCallback(
    (next: T) =>
      updateParams((current) => withUrlValue(current, name, next, fallback)),
    [updateParams, name, fallback],
  );
  return [value, update];
}

/** Free text such as a search term, limited in length and trimmed of edges. */
export function useUrlText(
  name: string,
  maxLength = 120,
): [string, (value: string) => void] {
  const [params, updateParams] = useUrlParams();
  const value = Array.from(params.get(name) ?? '')
    .slice(0, maxLength)
    .join('');
  const update = useCallback(
    (next: string) =>
      updateParams((current) =>
        withUrlValue(
          current,
          name,
          Array.from(next).slice(0, maxLength).join(''),
          '',
        ),
      ),
    [updateParams, name, maxLength],
  );
  return [value, update];
}
