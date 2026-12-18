import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { interceptableNavigation } from './unsaved-changes.js';

/** Brentwood page exports render native anchors. Route same-origin clicks
 * through the application router instead of reloading the document. Clicks a
 * router link, the shell or the unsaved-changes guard already handled are
 * left alone (`defaultPrevented`). */
export function useInAppLinks() {
  const navigate = useNavigate();
  useEffect(() => {
    function route(event: MouseEvent) {
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null;
      if (!anchor) return;
      const destination = interceptableNavigation(
        event,
        anchor,
        window.location,
      );
      if (!destination) return;
      event.preventDefault();
      void navigate(destination);
    }
    document.addEventListener('click', route);
    return () => document.removeEventListener('click', route);
  }, [navigate]);
}
