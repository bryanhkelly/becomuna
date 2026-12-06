import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ScheduleSession } from '../lib/learner-data.js';
import { MeetingLaunchButton } from './meeting-launch-button.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function SchedulePanel({ sessions }: { sessions: ScheduleSession[] }) {
  if (!sessions.length)
    return (
      <EmptyState
        title="No scheduled sessions"
        description="Self-paced and independent learning can exist without scheduled sessions."
      />
    );
  return (
    <div className="page-stack">
      {sessions.map((session) => (
        <WorkspacePanel
          key={session.id}
          title={session.title || 'Class session'}
          description={`${session.deliveryMode} · ${session.state}`}
        >
          <RecordFacts
            columns={2}
            items={[
              { label: 'Scheduled start', value: dateTime(session.startsAt) },
              { label: 'Scheduled end', value: dateTime(session.endsAt) },
              { label: 'Actual start', value: dateTime(session.actualStart) },
              { label: 'Actual end', value: dateTime(session.actualEnd) },
            ]}
          />
          <MeetingLaunchButton
            occurrenceId={session.id}
            schedule={session}
            audience="learner"
          />
        </WorkspacePanel>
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
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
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
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
    <WorkspacePanel
      title="Enrollment access"
      description="Withdrawal is persisted by the enrollment command. Authorized historical records remain separate."
    >
      <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
        Withdraw from Class
      </Button>
      {error ? <WorkspaceNotice tone="danger">{error}</WorkspaceNotice> : null}
      <ActionDialog
        open={open}
        title="Withdraw from this Class?"
        description="Current restricted access will be rechecked by the API. Authorized historical records are not deleted."
        confirmLabel="Withdraw"
        destructive
        pending={pending}
        pendingLabel="Withdrawing"
        onConfirm={() => void withdraw()}
        onClose={() => setOpen(false)}
      />
    </WorkspacePanel>
  );
}
