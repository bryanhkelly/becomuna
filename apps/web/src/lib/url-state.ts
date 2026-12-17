import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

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
  const [params, setParams] = useSearchParams();
  const value = urlChoice(params.get(name), choices, fallback);
  const update = useCallback(
    (next: T) =>
      setParams((current) => withUrlValue(current, name, next, fallback), {
        replace: true,
      }),
    [setParams, name, fallback],
  );
  return [value, update];
}

/** Free text such as a search term, limited in length and trimmed of edges. */
export function useUrlText(
  name: string,
  maxLength = 120,
): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  const value = Array.from(params.get(name) ?? '')
    .slice(0, maxLength)
    .join('');
  const update = useCallback(
    (next: string) =>
      setParams(
        (current) =>
          withUrlValue(
            current,
            name,
            Array.from(next).slice(0, maxLength).join(''),
            '',
          ),
        { replace: true },
      ),
    [setParams, name, maxLength],
  );
  return [value, update];
}
