import {
  Button,
  DashboardPanel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import {
  authorityPurposes,
  authorityState,
  type GuardianAuthority,
} from '../../lib/family.js';
import { formatDate } from '../../lib/format.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from '../command-confirmation.js';

const states = {
  active: { label: 'Current', tone: 'success' },
  scheduled: { label: 'Not started', tone: 'info' },
  expired: { label: 'Ended', tone: 'neutral' },
} as const;

/** What the guardian's relationship with a child covers, and ending it. */
export function ChildAccess({
  childName,
  authorities,
  refresh,
}: {
  childName: string;
  authorities: readonly GuardianAuthority[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, session, organizationHeaders } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  return (
    <DashboardPanel title="Your access">
      <RecordList
        label="Your access"
        presentation="plain"
        empty="No relationship details to show."
      >
        {authorities.map((item) => {
          // Added by the guardian themselves; no school has confirmed it.
          const unconfirmed =
            authorityState(item) === 'active' &&
            item.verifiedBy === session?.actor.personId;
          const state = unconfirmed
            ? ({ label: 'Waiting for the school', tone: 'attention' } as const)
            : states[authorityState(item)];
          return (
            <RecordRow
              key={item.authorityId}
              title={authorityPurposes(item.scope)}
              detail={
                unconfirmed
                  ? 'You added this child. Their school can confirm you as their guardian after you apply or register, and then adds more access.'
                  : item.validTo
                    ? `Until ${formatDate(item.validTo)}`
                    : 'No end date'
              }
              status={
                <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
              }
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`End your access to ${authorityPurposes(item.scope)}`}
                  onClick={() =>
                    confirmation.open({
                      title: `End your access to ${childName}?`,
                      description: `You will no longer have access to: ${authorityPurposes(item.scope).toLowerCase()}. The school has to add it again.`,
                      confirmLabel: 'End access',
                      destructive: true,
                      accepted: 'Your access ended.',
                      refresh,
                      run: async () =>
                        unwrap(
                          await client.POST(
                            '/api/v1/guardian-authorities/{authorityId}/revocation',
                            {
                              headers: organizationHeaders,
                              params: {
                                path: { authorityId: item.authorityId },
                              },
                            },
                          ),
                        ),
                    })
                  }
                >
                  End access
                </Button>
              }
            />
          );
        })}
      </RecordList>
      {confirmation.element}
    </DashboardPanel>
  );
}
