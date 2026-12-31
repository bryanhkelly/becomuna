import { dayOf } from './calendar-time.js';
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

type NewVersion = NonNullable<
  paths['/api/v1/classes/{classId}/credential-versions']['post']['requestBody']
>['content']['application/json'];

/** What a version tells anyone who checks an award made from it. */
export type CredentialStatement = Pick<
  NewVersion,
  | 'summary'
  | 'criteria'
  | 'skills'
  | 'validMonths'
  | 'expiresOn'
  | 'signatoryName'
  | 'signatoryTitle'
>;

export interface CredentialStatementDraft {
  summary: string;
  criteria: string;
  skills: string;
  ends: '' | 'months' | 'date';
  validMonths: string;
  expiresOn: string;
  signatoryName: string;
  signatoryTitle: string;
}

export function credentialSkills(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(',')
    .map((skill) => skill.trim())
    .filter((skill) => {
      const key = skill.toLowerCase();
      if (!skill || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** What still has to be corrected before the statement can be saved. */
export function credentialStatementErrors(
  draft: CredentialStatementDraft,
  // Credential dates are UTC days: a dated award ends when that day does.
  today: string = dayOf(new Date(), 'UTC'),
) {
  const skills = credentialSkills(draft.skills);
  const months = Number(draft.validMonths);
  return {
    summary: undefined,
    criteria: undefined,
    ends: undefined,
    signatoryTitle: undefined,
    skills:
      skills.length > 12
        ? 'List 12 skills or fewer.'
        : skills.some((skill) => skill.length > 60)
          ? 'Keep each skill to 60 characters.'
          : undefined,
    validMonths:
      draft.ends === 'months' &&
      !(Number.isInteger(months) && months >= 1 && months <= 120)
        ? 'Enter 1 to 120 whole months.'
        : undefined,
    expiresOn:
      draft.ends !== 'date'
        ? undefined
        : !draft.expiresOn
          ? 'Choose the last valid day.'
          : draft.expiresOn < today
            ? 'Choose a day that has not passed.'
            : undefined,
    signatoryName:
      draft.signatoryTitle.trim() && !draft.signatoryName.trim()
        ? 'Name the person who signs.'
        : undefined,
  };
}

export function credentialStatement(
  draft: CredentialStatementDraft,
): CredentialStatement {
  const skills = credentialSkills(draft.skills);
  return {
    ...(draft.summary.trim() ? { summary: draft.summary.trim() } : {}),
    ...(draft.criteria.trim() ? { criteria: draft.criteria.trim() } : {}),
    ...(skills.length ? { skills } : {}),
    ...(draft.ends === 'months'
      ? { validMonths: Number(draft.validMonths) }
      : draft.ends === 'date'
        ? { expiresOn: draft.expiresOn }
        : {}),
    ...(draft.signatoryName.trim()
      ? { signatoryName: draft.signatoryName.trim() }
      : {}),
    ...(draft.signatoryTitle.trim()
      ? { signatoryTitle: draft.signatoryTitle.trim() }
      : {}),
  };
}

/** A saved version's statement as a draft, so a revision starts from it. */
export function credentialStatementDraft(
  version?: CredentialVersion,
): CredentialStatementDraft {
  return {
    summary: version?.summary ?? '',
    criteria: version?.criteria ?? '',
    skills: version?.skills.join(', ') ?? '',
    ends: version?.validMonths ? 'months' : version?.expiresOn ? 'date' : '',
    validMonths: version?.validMonths ? String(version.validMonths) : '',
    expiresOn: version?.expiresOn ?? '',
    signatoryName: version?.signatoryName ?? '',
    signatoryTitle: version?.signatoryTitle ?? '',
  };
}
