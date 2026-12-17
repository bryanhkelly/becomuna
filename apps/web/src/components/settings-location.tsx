import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

export function SettingsSection({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <div id={id} tabIndex={-1}>
      {children}
    </div>
  );
}

export function SettingsPageIndex({
  items,
}: {
  items: { id: string; label: string }[];
}) {
  const { pathname, search } = useLocation();
  return (
    <nav className="institutional-navigation" aria-label="Settings sections">
      {items.map((item) => (
        <Link key={item.id} to={{ pathname, search, hash: item.id }}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Move to the section named by the URL hash after the target is rendered. */
export function useSettingsHash(ready: boolean) {
  const { hash } = useLocation();
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id) return;
    const node = document.getElementById(id);
    if (!(node instanceof HTMLElement)) return;
    node.scrollIntoView({ block: 'start' });
    node.focus({ preventScroll: true });
  }, [hash, ready]);
}
