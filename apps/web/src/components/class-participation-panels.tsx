import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { MutationNotice } from './mutation-notice.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ScheduleSession } from '../lib/learner-data.js';
import { ClassSessionMeeting } from './class-session-meeting.js';
import { unwrap } from '../lib/api.js';

import { useSdkQuery } from '../lib/query.js';
import { inStartOrder, withTimeThere } from '../lib/calendar-span.js';
import { placeText } from '../lib/class-dates.js';
import { codeLabel, formatDateTime as dateTime } from '../lib/format.js';
import { deliveryLabels } from '../lib/program-detail.js';
import { messageOf } from '../lib/error-message.js';
export function SchedulePanel({
  sessions,
  complete = true,
}: {
  sessions: ScheduleSession[];
  complete?: boolean;
}) {
  if (!sessions.length && complete)
    return (
      <EmptyState
        title="No scheduled sessions"
        description="Self-paced and independent learning can exist without scheduled sessions."
      />
    );
  return (
    <div className="page-stack">
      {!complete ? (
        <Notice tone="attention">
          This schedule is incomplete. Additional sessions may exist.
        </Notice>
      ) : null}
      {inStartOrder(sessions).map((session) => (
        <Panel
          key={session.id}
          title={session.title || 'Class session'}
          description={`${placeText(session.place) ?? deliveryLabels[session.deliveryMode] ?? session.deliveryMode} · ${codeLabel(session.state)}`}
        >
          <RecordFacts
            columns={2}
            items={[
              {
                label: 'Scheduled start',
                value: session.startsAt
                  ? withTimeThere(
                      dateTime(session.startsAt),
                      session.startsAt,
                      null,
                      session.timezone,
                    )
                  : dateTime(null),
              },
              {
                label: 'Scheduled end',
                value: session.endsAt
                  ? withTimeThere(
                      dateTime(session.endsAt),
                      session.endsAt,
                      null,
                      session.timezone,
                    )
                  : dateTime(null),
              },
              {
                label: 'Actual start',
                value: dateTime(session.actualStart, { empty: 'Not recorded' }),
              },
              {
                label: 'Actual end',
                value: dateTime(session.actualEnd, { empty: 'Not recorded' }),
              },
            ]}
          />
          <ClassSessionMeeting
            occurrenceId={session.id}
            schedule={session}
            title={session.title || 'Online class'}
            audience="learner"
          />
        </Panel>
      ))}
    </div>
  );
}

export function TracksPanel({
  classId,
  enrollmentId,
}: {
  classId: string;
  enrollmentId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const tracks = useSdkQuery(`${scopeKey}:tracks:${classId}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/classes/{classId}/instructional-tracks', {
        headers,
        signal,
        params: { path: { classId } },
      }),
    ),
  );
  const mutation = useSdkMutation<{ selectionId: string }>();
  const { pending, result } = mutation;
  const [activeTrack, setActiveTrack] = useState<string>();
  const notice = result
    ? `Track selection ${result.selectionId} was recorded.`
    : undefined;

  async function choose(trackAdoptionId: string) {
    await mutation.execute(
      async (idempotencyKey) => {
        setActiveTrack(trackAdoptionId);
        return unwrap(
          await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/track-selections',
            {
              headers,
              params: { path: { classEnrollmentId: enrollmentId } },
              body: { trackAdoptionId, idempotencyKey },
            },
          ),
        );
      },
      {
        intent: `${enrollmentId}:${trackAdoptionId}`,
        refresh: [tracks.refetch],
      },
    );
  }
  return (
    <QueryState
      loading={tracks.loading ? 'Loading instructional tracks.' : undefined}
      error={tracks.error instanceof Error ? tracks.error.message : undefined}
      onRetry={() => void tracks.refetch()}
      isEmpty={!tracks.loading && tracks.data?.items.length === 0}
      empty={<EmptyState title="No instructional tracks" />}
    >
      <div className="class-grid">
        {tracks.data?.items.map((track) => (
          <article className="class-card" key={track.trackAdoptionId}>
            <h2>{track.title}</h2>
            <p>
              Choice: {track.learnerChoiceEnabled ? 'available' : 'assigned'};
              switching: {track.switchingEnabled ? 'enabled' : 'locked'}
            </p>
            <Button
              type="button"
              disabled={!track.learnerChoiceEnabled || pending}
              loading={pending && activeTrack === track.trackAdoptionId}
              onClick={() => void choose(track.trackAdoptionId)}
            >
              Choose track
            </Button>
          </article>
        ))}
      </div>
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </QueryState>
  );
}

export function EnrollmentAccessPanel({
  enrollmentId,
}: {
  enrollmentId: string;
}) {
  const { client, headers } = useScopedSdk();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function withdraw() {
    setPending(true);
    setError(undefined);
    try {
      unwrap(
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
          {
            headers,
            params: { path: { classEnrollmentId: enrollmentId } },
          },
        ),
      );
      setOpen(false);
      await navigate('/learning', { replace: true });
    } catch (cause) {
      setError(
        messageOf(cause, 'The Class enrollment could not be withdrawn.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Enrollment access"
      description="Leave this class. Your past records are kept."
    >
      <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
        Withdraw from Class
      </Button>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <ActionDialog
        open={open}
        title="Withdraw from this Class?"
        description="Your access is checked again. Past records are not deleted."
        confirmLabel="Withdraw"
        destructive
        pending={pending}
        pendingLabel="Withdrawing"
        onConfirm={() => void withdraw()}
        onClose={() => setOpen(false)}
      />
    </Panel>
  );
}
