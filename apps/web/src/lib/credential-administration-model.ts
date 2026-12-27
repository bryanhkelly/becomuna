import type { paths } from '@becomuna/sdk';

export const credentialResponsibilities = [
  {
    value: 'author_learning_credential',
    label: 'Author credential definitions',
  },
  {
    value: 'approve_learning_credential',
    label: 'Approve and retire definitions',
  },
  { value: 'issue_learning_credential', label: 'Issue and replace awards' },
  { value: 'revoke_learning_credential', label: 'Revoke awards' },
] as const;

export type CredentialPermission =
  (typeof credentialResponsibilities)[number]['value'];
export type CredentialScope =
  { kind: 'class'; id: string } | { kind: 'deployment'; id: string };

type ClassVersion =
  paths['/api/v1/classes/{classId}/credential-versions']['get']['responses'][200]['content']['application/json']['items'][number];
type DeploymentVersion =
  paths['/api/v1/deployments/{deploymentId}/credential-versions']['get']['responses'][200]['content']['application/json']['items'][number];
export type CredentialVersion = ClassVersion | DeploymentVersion;
type ClassIssuance =
  paths['/api/v1/classes/{classId}/credential-issuances']['get']['responses'][200]['content']['application/json']['items'][number];
type DeploymentIssuance =
  paths['/api/v1/deployments/{deploymentId}/credential-issuances']['get']['responses'][200]['content']['application/json']['items'][number];
export type CredentialIssuance = ClassIssuance | DeploymentIssuance;
type Outcome =
  paths['/api/v1/classes/{classId}/credential-eligible-outcomes']['get']['responses'][200]['content']['application/json']['items'][number];
type Enrollment =
  paths['/api/v1/deployments/{deploymentId}/credential-eligible-enrollments']['get']['responses'][200]['content']['application/json']['items'][number];
export type CredentialEligible = Outcome | Enrollment;
export type RequiredClass =
  paths['/api/v1/deployments/{deploymentId}/credential-classes']['get']['responses'][200]['content']['application/json']['items'][number];

export function latestCredentialVersions(
  versions: readonly CredentialVersion[],
) {
  const latest = new Map<string, CredentialVersion>();
  for (const version of versions) {
    const previous = latest.get(version.definitionId);
    if (!previous || previous.revision < version.revision)
      latest.set(version.definitionId, version);
  }
  return [...latest.values()];
}

/** Versions the person can publish or retire. Someone who leads the site or
 * organization can approve their own; anyone else needs another approver. */
export function credentialTransitionCandidates(
  versions: readonly CredentialVersion[],
  actorId: string | undefined,
  state: 'published' | 'retired',
  leadsSite: boolean,
) {
  if (!actorId) return [];
  return versions.filter(
    (version) =>
      (leadsSite || version.authorId !== actorId) &&
      version.state === (state === 'published' ? 'draft' : 'published'),
  );
}
