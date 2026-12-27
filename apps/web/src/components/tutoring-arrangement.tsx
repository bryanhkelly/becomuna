import {
  Button,
  Drawer,
  Inline,
  Notice,
  PageSection,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { priceAmountInput } from '../lib/learner-purchase.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import {
  tutoringSize,
  useTutoringToArrange,
  type TutoringPurchase,
} from '../lib/tutoring.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';

function AssignTutor({
  purchase,
  refresh,
  onAssigned,
}: {
  purchase: TutoringPurchase;
  refresh: () => Promise<void>;
  onAssigned: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { entitlementId: purchase.entitlementId };
  const tutors = useSdkQuery(
    `${scopeKey}:tutors:${purchase.entitlementId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/tutoring-purchases/{entitlementId}/tutors', {
          headers,
          signal,
          params: { path },
        }),
      ).items,
  );
  const choices = (tutors.data ?? []).filter(
    (tutor) => tutor.personId !== purchase.tutorId,
  );
  return (
    <QueryState
      loading={tutors.loading ? 'Finding tutors.' : undefined}
      error={
        tutors.error == null
          ? undefined
          : requestErrorMessage(tutors.error, 'Tutors could not be loaded.')
      }
      onRetry={() => void tutors.refetch().catch(() => undefined)}
      isEmpty={choices.length === 0}
      empty={
        <Notice tone="info">
          No one {purchase.tutorId ? 'else ' : ''}can tutor{' '}
          {purchase.learnerName} yet. A tutor needs a current qualification that
          someone else verified, and a verified clearance to teach anyone under
          18. Both are recorded in their person record.
        </Notice>
      }
    >
      <OperationForm
        compact
        draftKey={purchase.entitlementId}
        fields={[
          {
            name: 'tutorId',
            label: 'Tutor',
            type: 'select',
            required: true,
            options: choices.map((tutor) => ({
              value: tutor.personId,
              label: tutor.name,
            })),
          },
          {
            name: 'rate',
            label: `What the tutor earns per session, in ${purchase.currency}`,
            description:
              'Recorded once a session is confirmed. You pay it outside Becomuna.',
            required: true,
            validate: (value) => {
              try {
                priceAmountInput(formText(value));
                return undefined;
              } catch (error) {
                return error instanceof Error
                  ? error.message
                  : 'Enter an amount.';
              }
            },
          },
        ]}
        submitLabel="Assign tutor"
        successLabel="The tutor is assigned."
        refresh={[refresh]}
        onSuccess={onAssigned}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/tutoring-purchases/{entitlementId}/tutor',
              {
                headers,
                params: { path },
                body: {
                  tutorId: formText(values['tutorId']),
                  rate: priceAmountInput(formText(values['rate'])),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          )
        }
      />
    </QueryState>
  );
}

const states = {
  planned: { label: 'Planned', tone: 'info' },
  held: { label: 'Held, to confirm', tone: 'attention' },
  confirmed: { label: 'Confirmed', tone: 'success' },
} as const;

function Sessions({
  purchase,
  refresh,
}: {
  purchase: TutoringPurchase;
  refresh: () => Promise<void>;
}) {
  const { client, headers, session } = useScopedSdk();
  const change = useSdkMutation<string>();
  const now = Date.now();
  // A tutor's own word is not enough to record what they earned.
  const ownTutoring = session?.actor.personId === purchase.tutorId;
  const act = (sessionId: string, action: 'cancel' | 'confirm') =>
    void change.execute(
      async () => {
        const options = { headers, params: { path: { sessionId } } };
        if (action === 'cancel') {
          unwrap(
            await client.POST(
              '/api/v1/tutoring-sessions/{sessionId}/cancellation',
              options,
            ),
          );
          return 'The session is cancelled, and can be planned again.';
        }
        unwrap(
          await client.POST(
            '/api/v1/tutoring-sessions/{sessionId}/held',
            options,
          ),
        );
        return 'The session is confirmed.';
      },
      { intent: `${action}:${sessionId}`, refresh: [refresh] },
    );
  return (
    <Stack>
      <MutationNotice
        error={change.error}
        refreshError={change.refreshError}
        accepted={change.result}
      />
      <RecordList
        label="Sessions"
        presentation="plain"
        empty="No session has a time yet."
      >
        {purchase.sessions.map((item) => {
          const over = Date.parse(item.endsAt) < now;
          const when = formatDateTime(item.startsAt);
          return (
            <RecordRow
              key={item.sessionId}
              title={when}
              status={
                <StatusBadge tone={states[item.state].tone}>
                  {states[item.state].label}
                </StatusBadge>
              }
              actions={
                item.state === 'confirmed' ? undefined : (
                  <Inline>
                    {over && !ownTutoring ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Confirm it was held: ${when}`}
                        disabled={change.pending}
                        onClick={() => act(item.sessionId, 'confirm')}
                      >
                        Confirm it was held
                      </Button>
                    ) : null}
                    {item.state === 'planned' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Cancel: ${when}`}
                        disabled={change.pending}
                        onClick={() => act(item.sessionId, 'cancel')}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </Inline>
                )
              }
            />
          );
        })}
      </RecordList>
    </Stack>
  );
}

function Arrangement({
  purchase,
  refresh,
}: {
  purchase: TutoringPurchase;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [changing, setChanging] = useState(false);
  const left = purchase.sessionCount - purchase.sessions.length;
  return (
    <Stack gap="relaxed">
      <p>
        {purchase.title}: {tutoringSize(purchase)}.
      </p>
      <PageSection title="Tutor" headingLevel="h3" gap="compact">
        {purchase.tutorName ? (
          <Inline>
            <span>{purchase.tutorName}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={changing}
              onClick={() => setChanging(!changing)}
            >
              {changing ? 'Keep this tutor' : 'Change tutor'}
            </Button>
          </Inline>
        ) : null}
        {changing ? (
          <p>Sessions still ahead are cancelled and need new times.</p>
        ) : null}
        {!purchase.tutorId || changing ? (
          <AssignTutor
            purchase={purchase}
            refresh={refresh}
            onAssigned={() => setChanging(false)}
          />
        ) : null}
      </PageSection>
      {purchase.tutorId ? (
        <PageSection title="Sessions" headingLevel="h3" gap="compact">
          <Sessions purchase={purchase} refresh={refresh} />
          {left > 0 ? (
            <OperationForm
              compact
              draftKey={`${purchase.entitlementId}:${purchase.sessions.length}`}
              fields={[
                {
                  name: 'startsAt',
                  label: `Start of the next session (${left} to plan)`,
                  description: `It lasts ${purchase.sessionMinutes} minutes, and goes on the calendars of the tutor, the learner and whoever bought it.`,
                  type: 'datetime-local',
                  required: true,
                },
              ]}
              submitLabel="Add session"
              successLabel="The session is on their calendars."
              refresh={[refresh]}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/tutoring-purchases/{entitlementId}/sessions',
                    {
                      headers,
                      params: {
                        path: { entitlementId: purchase.entitlementId },
                      },
                      body: {
                        startsAt: localDateTimeInstant(values['startsAt']),
                        idempotencyKey: values.idempotencyKey,
                      },
                    },
                  ),
                )
              }
            />
          ) : null}
        </PageSection>
      ) : null}
    </Stack>
  );
}

/** Assigns a tutor and times to tutoring someone bought, from the Work queue. */
export function TutoringArrangementDrawer({
  entitlementId,
  onClose,
}: {
  entitlementId: string | null;
  onClose: () => void;
}) {
  const purchases = useTutoringToArrange(entitlementId !== null);
  const purchase = purchases.data?.items.find(
    (item) => item.entitlementId === entitlementId,
  );
  return (
    <Drawer
      title={
        purchase
          ? `Tutoring for ${purchase.learnerName}`
          : 'Tutoring to arrange'
      }
      open={entitlementId !== null}
      onClose={onClose}
    >
      <QueryState
        loading={
          purchases.loading && !purchases.data ? 'Loading tutoring.' : undefined
        }
        error={
          purchases.error == null
            ? undefined
            : requestErrorMessage(
                purchases.error,
                'This tutoring could not be loaded.',
              )
        }
        onRetry={() => void purchases.refetch().catch(() => undefined)}
        isEmpty={!purchase}
        empty={
          <Notice tone="info">
            Every session has been held and confirmed, or the purchase was
            refunded.
          </Notice>
        }
      >
        {purchase ? (
          <Arrangement
            key={purchase.entitlementId}
            purchase={purchase}
            refresh={purchases.refetch}
          />
        ) : null}
      </QueryState>
    </Drawer>
  );
}
