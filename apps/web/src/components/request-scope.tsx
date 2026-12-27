import { Link, Notice } from '@becomuna/brentwood';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';

/**
 * A list narrowed to the one request its address names. Moves the reader to
 * it once it has loaded, says so when it is gone, and links to the full list.
 */
export function RequestScope({
  requested,
  ready,
  found,
  allHref,
  allLabel,
  children,
}: {
  /** The request the address names; without one, the list is shown as is. */
  requested: string | null;
  ready: boolean;
  found: boolean;
  allHref: string;
  allLabel: string;
  children?: ReactNode;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!requested || !ready) return;
    // After the page has moved focus to its own heading.
    const timer = window.setTimeout(() => target.current?.focus(), 100);
    return () => window.clearTimeout(timer);
  }, [requested, ready]);
  if (!requested) return children;
  const all = (
    <Link asChild>
      <RouterLink to={allHref}>{allLabel}</RouterLink>
    </Link>
  );
  return (
    <div
      ref={target}
      tabIndex={-1}
      role="group"
      aria-label="Selected request"
      className="page-stack"
    >
      {ready && !found ? (
        <Notice tone="attention">
          This request is not in the list any more. Someone may have already
          dealt with it. {all}
        </Notice>
      ) : (
        <p>{all}</p>
      )}
      {children}
    </div>
  );
}
