/** A public hostname is a lookup key, never an arbitrary request URL. */
export function normalizePublicHostname(input: string): string | null {
  const hostname = input.trim().toLowerCase();
  if (hostname.length > 253 || hostname.length < 4) return null;
  const labels = hostname.split('.');
  if (labels.length < 2) return null;
  if (
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )
  ) {
    return null;
  }
  return hostname;
}

const discoverPath =
  /^\/discover\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Follow only the in-app purchase or registration route the API names for
 * this exact deployment; never an external or tenant-authored destination. */
export function publicOfferingDestination(offering: {
  deploymentId: string;
  action: { path: string };
}): string | undefined {
  return discoverPath.test(offering.action.path) &&
    offering.action.path === `/discover/${offering.deploymentId}`
    ? offering.action.path
    : undefined;
}
