import {
  Button,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadRegistration } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';

export function RegistrationPage() {
  const { classId = '' } = useParams();
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const registration = useSdkQuery(
    `${scopeKey}:registration:${classId}`,
    (signal) => loadRegistration({ api: context, client }, classId, signal),
  );
  const [creditMode, setCreditMode] = useState<CreditMode>('noncredit');
  const [reservationId, setReservationId] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  async function holdSeat() {
    if (!session) return;
    setPending('hold');
    setError(undefined);
    setMessage(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations', {
          headers,
          body: {
            personId: session.actor.personId,
            classId,
            creditMode,
            idempotencyKey: requestId(),
          },
        }),
      );
      setReservationId(result.reservationId);
      setMessage(
        `Seat reservation ${result.reservationId} is ${result.state}.`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'The seat could not be held.',
      );
    } finally {
      setPending(undefined);
    }
  }

  async function joinWaitlist() {
    if (!session) return;
    setPending('waitlist');
    setError(undefined);
    setMessage(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/waitlist-entries', {
          headers,
          body: {
            personId: session.actor.personId,
            classId,
            creditMode,
            idempotencyKey: requestId(),
          },
        }),
      );
      setMessage(`Waitlist entry ${result.waitlistId} is ${result.state}.`);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The waitlist could not be joined.',
      );
    } finally {
      setPending(undefined);
    }
  }

  async function releaseSeat() {
    if (!reservationId) return;
    setPending('release');
    setError(undefined);
    setMessage(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/release', {
          headers,
          params: { path: { reservationId } },
        }),
      );
      setReservationId(undefined);
      setMessage(`Reservation ${result.reservationId} is ${result.state}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The held seat could not be released.',
      );
    } finally {
      setPending(undefined);
    }
  }

  async function claimSeat() {
    if (!session || !reservationId) return;
    setPending('claim');
    setError(undefined);
    setMessage(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          headers,
          params: { path: { reservationId } },
          body: {
            personId: session.actor.personId,
            creditMode,
            idempotencyKey: requestId(),
          },
        }),
      );
      setMessage(`Enrollment confirmed: ${result.classEnrollmentId}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The reservation could not be claimed.',
      );
    } finally {
      setPending(undefined);
    }
  }

  const canHold =
    registration.data?.windowState === 'open' &&
    registration.data.remaining !== 0;
  const full = registration.data?.remaining === 0;

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Class registration"
        title={registration.data?.title || 'Check registration'}
        subtitle="Capacity and enrollment are authoritative server results, never client estimates."
        actions={
          <Button asChild variant="secondary">
            <Link to="/discover">Back to discovery</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          registration.loading ? 'Loading registration status.' : undefined
        }
        error={
          registration.error instanceof Error
            ? registration.error.message
            : undefined
        }
        onRetry={() => void registration.refetch()}
      >
        {registration.data ? (
          <WorkspacePanel title="Current availability">
            <RecordFacts
              columns={2}
              items={[
                { label: 'Class state', value: registration.data.state },
                {
                  label: 'Registration',
                  value: registration.data.windowState || 'Closed',
                },
                {
                  label: 'Audience',
                  value: registration.data.audience || 'Not configured',
                },
                {
                  label: 'Remaining',
                  value: registration.data.remaining ?? 'Not limited',
                },
                { label: 'Occupied', value: registration.data.occupied },
                { label: 'Held', value: registration.data.held },
                {
                  label: 'Credit eligibility',
                  value: registration.data.creditEligible
                    ? 'Eligible'
                    : 'Noncredit',
                },
                {
                  label: 'Entitlement',
                  value: registration.data.entitlementRequired
                    ? 'Required'
                    : 'Not required',
                },
              ]}
            />
          </WorkspacePanel>
        ) : null}
        <WorkspaceNotice tone="attention">
          Exact consent version and digest are not exposed by the accepted
          registration projection. This page therefore does not collect or
          fabricate consent. If an authorized consent already exists, the API
          rechecks it when the seat is claimed; otherwise the claim is rejected
          with the canonical reason.
        </WorkspaceNotice>
        {registration.data?.entitlementRequired ? (
          <WorkspaceNotice tone="attention">
            This offering requires payment or entitlement handling owned by
            APP-07. No payment, entitlement, or enrollment is simulated here.
          </WorkspaceNotice>
        ) : null}
        <WorkspacePanel title="Request participation">
          <div className="form-stack">
            <label>
              Participation mode
              <select
                value={creditMode}
                onChange={(event) =>
                  setCreditMode(event.target.value as CreditMode)
                }
              >
                {registration.data?.creditEligible ? (
                  <option value="credit">Credit</option>
                ) : null}
                <option value="noncredit">Noncredit</option>
                <option value="audit">Audit</option>
              </select>
            </label>
            <div className="inline-actions">
              <Button
                type="button"
                onClick={() => void holdSeat()}
                loading={pending === 'hold'}
                disabled={!canHold || registration.data?.entitlementRequired}
              >
                Hold a seat
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void joinWaitlist()}
                loading={pending === 'waitlist'}
                disabled={!full || registration.data?.entitlementRequired}
              >
                Join waitlist
              </Button>
              {reservationId ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void claimSeat()}
                    loading={pending === 'claim'}
                    disabled={registration.data?.entitlementRequired}
                  >
                    Claim held seat
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void releaseSeat()}
                    loading={pending === 'release'}
                  >
                    Release seat
                  </Button>
                </>
              ) : null}
            </div>
            {message ? (
              <WorkspaceNotice tone="success">{message}</WorkspaceNotice>
            ) : null}
            {error ? (
              <WorkspaceNotice tone="danger" announcement="assertive">
                {error}
              </WorkspaceNotice>
            ) : null}
          </div>
        </WorkspacePanel>
      </QueryState>
    </PageFrame>
  );
}
