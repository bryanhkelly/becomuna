import { useEffect, useSyncExternalStore } from 'react';
import { addressVersion, subscribeToAddresses } from './address.js';
import { applicationUrl } from './share.js';

/**
 * Tells search engines the one address to index for a public record. Any name
 * in front of the short id opens the page, so without this each old or
 * mistyped name could be listed as a separate page. Pass no path until the
 * record has loaded.
 */
export function useCanonicalAddress(path: string | undefined): void {
  const version = useSyncExternalStore(subscribeToAddresses, addressVersion);
  useEffect(() => {
    if (!path) return;
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = applicationUrl(path);
    document.head.append(link);
    return () => link.remove();
  }, [path, version]);
}
