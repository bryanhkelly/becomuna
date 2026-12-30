import {
  Button,
  Notice,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  useEnrollmentPlacements,
  useMyProgramEnrollments,
} from '../lib/enrollment-queries.js';
import type { ChildClass } from '../lib/family.js';
import { formatDateTime } from '../lib/format.js';
import { useMyPeople } from '../lib/person-names.js';
import { useSdkQuery } from '../lib/query.js';
import {
  shareChoices,
  shareEnd,
  shareEndProblem,
  type RecordShare,
} from '../lib/record-sharing.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useVisibleRefresh } from '../lib/use-visible-refresh.js';
import { CollectionState } from './collection-state.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const states = {
  active: { label: 'Sharing', tone: 'success' },
  expired: { label: 'Ended', tone: 'neutral' },
  revoked: { label: 'Taken back', tone: 'neutral' },
} as const;

function shareDetail(share: RecordShare): string {
  const started = `Shared ${formatDateTime(share.validFrom)}`;
  if (share.state === 'active')
    return `${started} · Ends ${formatDateTime(share.validTo)}`;
  return share.state === 'revoked'
    ? `${started} · Taken back ${formatDateTime(share.revokedAt)}`
    : `${started} · Ended ${formatDateTime(share.validTo)}`;
}

/**
 * Who a learner's record is shared with and until when, with sharing and
 * taking back. Used by the learner for their own record and by a guardian for
 * a child's; the API decides whether either may.
 */
export function RecordSharing({
  learnerId,
  childName,
  classes,
}: {
  learnerId: string;
  /** Set when a guardian shares a child's record. */
  childName?: string;
  classes?: readonly ChildClass[];
}) {
  const { client, scopeKey } = useScopedSdk();
  const whose = childName ? `${childName}'s` : 'your';
  const shares = useSdkQuery(
    `${scopeKey}:record-shares:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/learners/{learnerId}/record-shares', {
          signal,
          params: { path: { learnerId } },
        }),
      ),
  );
  const people = useMyPeople();
  const placements = useEnrollmentPlacements();
  const enrollments = useMyProgramEnrollments();
  const confirmation = useCommandConfirmation();
  const items = shares.data?.items ?? [];
  // Read again when a share runs out, so the list never shows one as open.
  const nextEnd = Math.min(
    ...items
      .filter((item) => item.state === 'active')
      .map((item) => Date.parse(item.validTo)),
  );
  useVisibleRefresh(Number.isFinite(nextEnd), shares.refetch, 60_000, nextEnd);

  const sources = [people, placements, enrollments];
  const failed = sources.find((source) => source.error != null);
  const ready = sources.every((source) => source.data) && shares.data;
  const choices = ready
    ? shareChoices({
        learnerId,
        self: !childName,
        people: people.data,
        placements: placements.data?.items ?? [],
        enrollments: enrollments.data?.items ?? [],
        ...(classes ? { classes } : {}),
        shares: items,
      })
    : [];

  return (
    <Stack gap="relaxed">
      <CollectionState
        query={{
          ...shares,
          data: shares.data && { complete: items.length < 100 },
        }}
        itemCount={items.length}
        loadingLabel="Loading who can see this record."
        emptyLabel="Not shared with anyone"
        emptyDescription={`No teacher has been given access to ${whose} learner record.`}
        incompleteLabel="Older shares may not be listed."
      >
        <RecordList label="Record sharing" presentation="plain">
          {items.map((share) => (
            <RecordRow
              key={share.grantId}
              title={share.granteeName}
              context={share.classTitle}
              detail={shareDetail(share)}
              status={
                <StatusBadge tone={states[share.state].tone}>
                  {states[share.state].label}
                </StatusBadge>
              }
              actions={
                share.state === 'active' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Take back access from ${share.granteeName}, ${share.classTitle}`}
                    disabled={confirmation.pending}
                    onClick={() =>
                      confirmation.open({
                        title: `Take back access from ${share.granteeName}?`,
                        description: `${share.granteeName} will no longer see ${whose} learner record through this share. You can share it again later.`,
                        confirmLabel: 'Take back',
                        destructive: true,
                        accepted: 'Access taken back.',
                        refresh: [shares.refetch],
                        run: async () =>
                          unwrap(
                            await client.POST(
                              '/api/v1/learner-record-shares/{grantId}/revocation',
                              { params: { path: { grantId: share.grantId } } },
                            ),
                          ),
                      })
                    }
                  >
                    Take back
                  </Button>
                ) : undefined
              }
            />
          ))}
        </RecordList>
      </CollectionState>
      {confirmation.element}
      {shares.error != null ? null : failed ? (
        <Notice tone="attention">
          The list of teachers could not be loaded, so nothing new can be shared
          right now.
        </Notice>
      ) : !ready ? null : choices.length ? (
        <OperationForm
          compact
          // Sharing leaves one teacher fewer to choose, not a new form.
          draftKey={learnerId}
          fields={[
            {
              name: 'teacher',
              label: 'Teacher',
              type: 'select',
              required: true,
              options: choices.map(({ value, label }) => ({ value, label })),
            },
            {
              name: 'until',
              label: 'Share until',
              description:
                'Up to one year, and no later than the class. Access ends by itself at this time, and you can take it back sooner.',
              type: 'datetime-local',
              required: true,
              validate: shareEndProblem,
            },
          ]}
          submitLabel="Share record"
          successLabel="Record shared."
          renderResult={(result: { validTo: string }) => (
            <p>
              The teacher can see it until {formatDateTime(result.validTo)}.
            </p>
          )}
          refresh={[shares.refetch]}
          onSubmit={async (values) => {
            const choice = choices.find(
              (item) => item.value === values['teacher'],
            );
            if (!choice) throw new Error('Choose a teacher from the list.');
            return unwrap(
              await client.POST(
                '/api/v1/class-enrollments/{classEnrollmentId}/record-shares',
                {
                  params: {
                    path: { classEnrollmentId: choice.classEnrollmentId },
                  },
                  body: {
                    granteeId: choice.granteeId,
                    validTo: shareEnd(formText(values['until'])),
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            );
          }}
        />
      ) : (
        <p>
          {items.some((item) => item.state === 'active')
            ? 'There is no other teacher to share with right now.'
            : childName &&
                !enrollments.data?.items.some(
                  (item) => item.personId === learnerId,
                )
              ? `Your relationship does not let you see ${childName}'s enrollments, so no teacher can be listed. Ask the school to add enrollment.`
              : `There is no teacher to share with yet. A teacher of one of ${whose} current classes appears here.`}
        </p>
      )}
    </Stack>
  );
}
