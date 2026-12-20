export interface ProfilePublication {
  websiteId: string;
  hostname: string;
  consentId: string;
  revision: number;
  withdrawn: boolean;
}

/** A bare public hostname from what people paste: an address or a full URL. */
export function publicationHostname(value: string): string | undefined {
  const text = value.trim().toLowerCase();
  if (!text) return undefined;
  let host = text;
  try {
    host = new URL(text.includes('://') ? text : `https://${text}`).hostname;
  } catch {
    return undefined;
  }
  return /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/.test(host)
    ? host
    : undefined;
}
