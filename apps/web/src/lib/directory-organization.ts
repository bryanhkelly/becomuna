import { useSession } from './session.js';

/** The organization whose people directory the current workspace may read. */
export function useDirectoryOrganization(): string | undefined {
  const { session } = useSession();
  const workspace = session?.workspace;
  if (workspace?.state !== 'resolved' || !workspace.organizationId)
    return undefined;
  return workspace.capabilities.includes('read_directory') ||
    workspace.capabilities.includes('manage_organization')
    ? workspace.organizationId
    : undefined;
}
