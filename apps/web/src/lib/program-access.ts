import type { paths } from '@becomuna/sdk';
import type { StatusBadge } from '@becomuna/brentwood';
import type { ComponentProps } from 'react';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type RegistrationRules =
  paths['/api/v1/deployments/{deploymentId}/registration-policy']['get']['responses'][200]['content']['application/json'];
export type RegistrationPolicy = NonNullable<RegistrationRules['policy']>;
export type ProgramAccess =
  paths['/api/v1/deployments/{deploymentId}/access']['get']['responses'][200]['content']['application/json'];
export type ProgramInvitation =
  paths['/api/v1/deployments/{deploymentId}/invitations']['get']['responses'][200]['content']['application/json']['items'][number];
export type InvitedPeople =
  paths['/api/v1/deployments/{deploymentId}/invitations']['post']['responses'][200]['content']['application/json'];
export type InvitationStatus = ProgramInvitation['status'];

/** The ways into a program, as staff choose them. */
export const policyChoices: readonly {
  value: RegistrationPolicy;
  label: string;
  meaning: string;
}[] = [
  {
    value: 'open',
    label: 'Open registration',
    meaning: 'Anyone can register while registration is open.',
  },
  {
    value: 'admission',
    label: 'Admission required',
    meaning:
      'People apply, you decide, and they register once they accept your offer.',
  },
  {
    value: 'approval',
    label: 'Approval required',
    meaning:
      'People ask for a place. They register once you say yes and they confirm it.',
  },
  {
    value: 'invitation',
    label: 'Invitation only',
    meaning:
      'Only people you invite by name and email can register. The program is not in your public list.',
  },
];

export const policyChoice = (policy: RegistrationPolicy) =>
  policyChoices.find((item) => item.value === policy) ?? policyChoices[0]!;

export const invitationStatuses: Readonly<
  Record<
    InvitationStatus,
    {
      label: string;
      tone: NonNullable<ComponentProps<typeof StatusBadge>['tone']>;
    }
  >
> = {
  sent: { label: 'Waiting for an answer', tone: 'info' },
  accepted: { label: 'Accepted, no class yet', tone: 'attention' },
  joined: { label: 'Joined', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
  expired: { label: 'Ran out', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

/** What a person can do next to get into a program. The server holds everyone
 * to it; this only says so before they try. */
export function useProgramAccess(
  deploymentId: string | undefined,
  personId: string | undefined,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:program-access:${deploymentId ?? ''}:${personId ?? ''}`,
    async (signal) =>
      deploymentId && personId
        ? unwrap(
            await client.GET('/api/v1/deployments/{deploymentId}/access', {
              headers,
              signal,
              params: { path: { deploymentId }, query: { personId } },
            }),
          )
        : null,
  );
}

/** Whether something other than registering comes first. */
export const entryWaits = (access: ProgramAccess | null | undefined) =>
  Boolean(
    access &&
    [
      'apply',
      'ask_for_place',
      'answer_offer',
      'wait_for_decision',
      'accept_invitation',
      'needs_invitation',
    ].includes(access.step),
  );
