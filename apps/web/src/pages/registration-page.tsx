import { useAddressName } from '../lib/use-address-name.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Checkbox,
  Field,
  Select,
  QueryState,
  Notice,
} from '@becomuna/brentwood';
import { ClassRegistrationPage } from '@becomuna/brentwood/pages';
import { hasWorkspaceExperience, type paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { dateField } from '../components/school-operations.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  ProgramApproval,
  useProgramApproval,
} from '../components/program-approval.js';
import { unwrap } from '../lib/api.js';
import { loadRegistration } from '../lib/learner-data.js';
import { queryFailure } from '../lib/collection-view.js';
import { familyPath } from '../lib/family.js';
import { commandState, queryView } from '../lib/page-state.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import {
  isAdultBirthDate,
  registrationActions,
} from '../lib/registration-state.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';
import { codeLabel, formatDateTime } from '../lib/format.js';
import { entryWaits, useProgramAccess } from '../lib/program-access.js';
import { ProgramEntryNotice } from '../components/program-entry-notice.js';
import {
  deadlineText,
  openDatesText,
  opensLater,
} from '../lib/registration-dates.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';
type Readback =
  paths['/api/v1/classes/{classId}/registration/people/{personId}']['get']['responses'][200]['content']['application/json'];
type WaitlistEntry = Readback['waitlistEntries'][number];

/** Who may join where the program chose something other than open registration. */
const joiners: Readonly<Partial<Record<string, string>>> = {
  admission: 'People with an accepted offer',
  approval: 'People the organization approved',
  invitation: 'Invited people',
};

function isCreditMode(value: string | null): value is CreditMode {
  return value === 'credit' || value === 'noncredit' || value === 'audit';
}

export function RegistrationPage() {
  const { classId = '' } = useParams();
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session)) {
    return (
      <ClassRegistrationPage
        frameId="main-content"
        state={{ kind: 'loading' }}
        contextRequired={{
          message:
            'Registration must be attributed to the signed-in person. Guardians can choose their child after switching to their own account.',
          switchAllowed: Boolean(selfGrant) && !contextPending,
          switching: contextPending,
          onSwitch: () => {
            if (selfGrant) void selectContext(selfGrant.grantId);
          },
        }}
      />
    );
  }
  return (
    <RegistrationJourney key={`${scopeKey}:${classId}`} classId={classId} />
  );
}

function RegistrationJourney({ classId }: { classId: string }) {
  const { client, context, session, headers, scopeKey } = useScopedSdk();
  const { reload } = useSession();
  const registration = useSdkQuery(
    `${scopeKey}:registration:${classId}`,
    (signal) => loadRegistration({ api: context, client }, classId, signal),
  );
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  // A notice about a child opens with the child chosen.
  const [search] = useSearchParams();
  const [selectedPerson, setSelectedPerson] = useState(() => {
    const named = search.get('personId') ?? '';
    return named === session?.actor.personId ? '' : named;
  });
  const personId = selectedPerson || session?.actor.personId;
  const authorizedSelection = Boolean(personId && canSelect(personId));
  // Registration state is read back from the server for the selected person
  // (consent, placements, waitlist and held seats), so it survives reloads
  // and is shared between learners and their guardians.
  const readback = useSdkQuery(
    `${scopeKey}:registration:${classId}:${personId || ''}:${String(authorizedSelection)}`,
    async (signal) => {
      if (!personId || !authorizedSelection) return null;
      return unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/registration/people/{personId}',
          { headers, signal, params: { path: { classId, personId } } },
        ),
      );
    },
  );
  const birthDate = useSdkQuery(
    `${scopeKey}:birth-date:${classId}:${String(!selectedPerson)}`,
    async (signal) =>
      selectedPerson
        ? { required: false }
        : unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/my-birth-date-requirement',
              { headers, signal, params: { path: { classId } } },
            ),
          ),
  );
  const needsBirthDate = birthDate.data?.required === true;
  const approval = useProgramApproval({ classId }, !selectedPerson);
  const [creditMode, setCreditMode] = useState<CreditMode>('noncredit');
  const [acknowledged, setAcknowledged] = useState('');
  const [pending, setPending] = useState<string>();
  const [message, setMessage] = useState<string>();
  const mutation = useSdkMutation<string>();
  const inFlight = useRef(false);

  const data = readback.data;
  const currentWindow = data?.windowId;
  const policy =
    data?.consentVersion && data.consentText && data.consentDigest
      ? {
          version: data.consentVersion,
          text: data.consentText,
          digest: data.consentDigest,
        }
      : null;
  const policyKey = JSON.stringify([
    personId,
    currentWindow,
    policy?.version,
    policy?.digest,
  ]);
  const consentReady = Boolean(
    data && (!data.consentDigest || (policy && data.currentConsentId)),
  );
  const activePlacement = data?.enrollmentPlacements.find(
    (item) => item.state === 'active',
  );
  const pendingPlacement = data?.enrollmentPlacements.find(
    (item) => item.state === 'pending',
  );
  const admission = data?.admission;
  // Credit, and a class for admitted people, need the accepted offer.
  const access = useProgramAccess(
    admission?.deploymentId,
    authorizedSelection ? personId : undefined,
  );
  // Nobody is held back by a failed read: the server decides when they register.
  const waits = entryWaits(access.data);
  const acceptedOfferId = admission?.acceptedOfferId ?? access.data?.offerId;
  const offer = acceptedOfferId ? { admissionOfferId: acceptedOfferId } : {};
  const applyFirst =
    waits ||
    Boolean(
      admission?.takesApplications &&
      !admission.acceptedOfferId &&
      (registration.data?.audience === 'invited' || creditMode === 'credit'),
    );
  const liveEntry = data?.waitlistEntries.find(
    (item) =>
      item.windowId === currentWindow &&
      (item.state === 'waiting' || item.state === 'offered'),
  );
  const ready = Boolean(
    session &&
    authorizedSelection &&
    data &&
    !registration.loading &&
    !registration.error &&
    !readback.loading &&
    !readback.error &&
    !pending,
  );
  const actions = registrationActions({
    ready:
      ready &&
      consentReady &&
      !needsBirthDate &&
      !approval.blocked &&
      !activePlacement &&
      !pendingPlacement &&
      !liveEntry &&
      !applyFirst &&
      (creditMode !== 'credit' || Boolean(registration.data?.creditEligible)),
    windowState: currentWindow ? registration.data?.windowState : 'closed',
    remaining: registration.data?.remaining,
    reservationId: undefined,
  });

  function resetSelection() {
    setMessage(undefined);
    setAcknowledged('');
    mutation.reset();
  }

  /** One command at a time. The retry key is stable for the exact intent
   * until the server accepts it, and no further action is offered until the
   * server projection has been read back. */
  async function perform(
    action: string,
    detail: string,
    command: (idempotencyKey: string) => Promise<string>,
  ) {
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setMessage(undefined);
    try {
      await mutation.execute(command, {
        intent: JSON.stringify([action, classId, personId, detail]),
        onAccepted: (summary) => {
          setMessage(summary);
          setAcknowledged('');
          readback.setData(undefined);
        },
        refresh: [
          readback.refetch,
          registration.refetch,
          access.refetch,
          // A first enrollment adds the learner pages to the session.
          ...((action === 'enroll' || action === 'claim') &&
          !selectedPerson &&
          !hasWorkspaceExperience(session?.workspace, 'learner')
            ? [reload]
            : []),
        ],
      });
    } finally {
      inFlight.current = false;
      setPending(undefined);
    }
  }

  async function acceptConsent() {
    if (!personId || !policy || acknowledged !== policyKey) return;
    await perform('consent', policyKey, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/enrollment-consents', {
          headers,
          body: {
            personId,
            classId,
            consentVersion: policy.version,
            consentDigest: policy.digest,
            acceptedConsent: true,
            idempotencyKey,
          },
        }),
      );
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function revokeConsent() {
    const consentId = data?.currentConsentId;
    if (!consentId) return;
    await perform('revoke', consentId, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST(
          '/api/v1/enrollment-consents/{consentId}/revocation',
          {
            headers,
            params: { path: { consentId } },
            body: { idempotencyKey },
          },
        ),
      );
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function enroll() {
    if (!personId || !actions.enroll) return;
    await perform('enroll', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/class-enrollments', {
          headers,
          body: { personId, classId, creditMode, ...offer, idempotencyKey },
        }),
      );
      return `Enrollment status: ${result.state}.`;
    });
  }

  async function holdSeat() {
    if (!personId || !actions.enroll) return;
    await perform('hold', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations', {
          headers,
          body: { personId, classId, creditMode, ...offer, idempotencyKey },
        }),
      );
      return `Seat reservation status: ${result.state}.`;
    });
  }

  async function joinWaitlist() {
    if (!personId || !actions.waitlist) return;
    await perform('waitlist', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/waitlist-entries', {
          headers,
          body: { personId, classId, creditMode, ...offer, idempotencyKey },
        }),
      );
      return `Waitlist status: ${result.state}.`;
    });
  }

  async function claimSeat(entry: WaitlistEntry, reservationId: string) {
    const mode = entry.creditMode;
    if (!personId || !isCreditMode(mode) || !consentReady) return;
    if (
      entry.windowId !== currentWindow ||
      entry.state !== 'offered' ||
      !entry.reservations.some(
        (item) => item.reservationId === reservationId && item.unexpiredHold,
      ) ||
      activePlacement ||
      pendingPlacement
    )
      return;
    await perform('claim', reservationId, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          headers,
          params: { path: { reservationId } },
          body: {
            personId,
            creditMode: mode,
            ...(entry.admissionOfferId
              ? { admissionOfferId: entry.admissionOfferId }
              : {}),
            ...(entry.repeatAuthorizationId
              ? { repeatAuthorizationId: entry.repeatAuthorizationId }
              : {}),
            idempotencyKey,
          },
        }),
      );
      return result.reservationState === 'consumed'
        ? 'Enrollment confirmed. The placement is shown below.'
        : `Reservation status: ${result.reservationState}.`;
    });
  }

  async function releaseSeat(reservationId: string) {
    await perform('release', reservationId, async () => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/release', {
          headers,
          params: { path: { reservationId } },
        }),
      );
      return `Reservation status: ${result.state}.`;
    });
  }

  const registrationFailure = queryFailure(registration);
  const readbackState = queryView(readback, 'Checking registration records.');
  const summary = registration.data;
  useAddressName(classId, summary?.title);

  const attending = canRepresent ? (
    <div className="form-stack">
      <Field label="Learner">
        <Select
          value={selectedPerson}
          disabled={Boolean(pending)}
          onChange={(event) => {
            setSelectedPerson(event.target.value);
            setCreditMode('noncredit');
            resetSelection();
          }}
        >
          <option value="">Myself</option>
          {dependents.map((item) => (
            <option key={item.personId} value={item.personId}>
              {item.givenName} {item.familyName}
            </option>
          ))}
        </Select>
      </Field>
      {authorities.loading ? <p>Checking family authority…</p> : null}
      {authorities.error ? (
        <Notice tone="attention">
          Family authority could not be loaded.
          <Button
            type="button"
            variant="secondary"
            onClick={() => void authorities.refetch()}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
    </div>
  ) : (
    <p>Myself</p>
  );
  const participant = (
    <>
      {attending}
      <ProgramApproval approval={approval} />
      {needsBirthDate ? (
        <OperationForm
          compact
          fields={[
            {
              ...dateField('birthDate', 'Your birth date', true),
              description:
                'This program checks ages. The organization running it sees your birth date when you register.',
              validate: (value) =>
                isAdultBirthDate(formText(value))
                  ? undefined
                  : 'You must be 18 or older. If you are younger, ask a parent, guardian or your school to register you.',
            },
          ]}
          submitLabel="Save birth date"
          refresh={[birthDate.refetch]}
          onSubmit={async (values) =>
            unwrap(
              await client.PUT('/api/v1/me/birth-date', {
                headers,
                body: { birthDate: formText(values.birthDate) },
              }),
            )
          }
        />
      ) : null}
    </>
  );

  const consent = !data ? undefined : policy ? (
    <div className="form-stack">
      <p>Policy version: {policy.version}</p>
      <p className="prompt-block">{policy.text}</p>
      {data.currentConsentId ? (
        <Notice tone="success">
          Current consent is recorded for this learner.
        </Notice>
      ) : (
        <>
          <label>
            <Checkbox
              checked={acknowledged === policyKey}
              disabled={!ready}
              onChange={(event) =>
                setAcknowledged(event.target.checked ? policyKey : '')
              }
            />{' '}
            I have read and accept this registration policy for the selected
            learner.
          </label>
          <div className="inline-actions">
            <Button
              type="button"
              disabled={!ready || acknowledged !== policyKey}
              loading={pending === 'consent'}
              onClick={() => void acceptConsent()}
            >
              Record consent
            </Button>
          </div>
        </>
      )}
    </div>
  ) : data.consentDigest ? (
    <Notice tone="attention">
      The required consent policy is unavailable. Registration is blocked.
    </Notice>
  ) : undefined;

  const registrationOpen =
    Boolean(currentWindow) && registration.data?.windowState === 'open';
  const datesText = openDatesText('Registration', registration.data?.dates);
  const registrationStatus = (
    <QueryState state={readbackState} onRetry={() => void readback.refetch()}>
      {data ? (
        <div className="form-stack">
          {activePlacement ? (
            <>
              <Notice tone="success">
                Active enrollment confirmed for this learner (
                {activePlacement.creditMode}).
              </Notice>
              <div className="inline-actions">
                <Button asChild variant="secondary">
                  <Link
                    to={
                      selectedPerson ? familyPath(selectedPerson) : '/learning'
                    }
                  >
                    {selectedPerson ? 'Return to family' : 'Go to My Learning'}
                  </Link>
                </Button>
              </div>
            </>
          ) : pendingPlacement ? (
            <Notice tone="info">
              Enrollment is pending. This is not yet active participation.
            </Notice>
          ) : (
            <p>No active enrollment is recorded for this learner.</p>
          )}
          {datesText && !activePlacement ? (
            <Notice tone={registrationOpen ? 'info' : 'attention'}>
              {datesText}
              {registrationOpen || opensLater(registration.data?.dates)
                ? ''
                : liveEntry?.reservations.some((item) => item.unexpiredHold)
                  ? ' The seat held for you is still yours until its own time.'
                  : ' Contact the school if you still want to join.'}
            </Notice>
          ) : null}
          {data.enrollmentPlacements
            .filter(
              (item) => item.state !== 'active' && item.state !== 'pending',
            )
            .map((item) => (
              <p key={item.classEnrollmentId}>
                Prior placement: {item.state} ({item.creditMode})
              </p>
            ))}
          {data.waitlistEntries.map((entry) => (
            <div key={entry.waitlistId} className="form-stack">
              <p>
                Waitlist status: {entry.state} since{' '}
                {formatDateTime(entry.queuedAt)}
              </p>
              {entry.reservations.map((reservation) => (
                <div key={reservation.reservationId} className="form-stack">
                  <p>
                    Seat:{' '}
                    {reservation.state === 'held' && !reservation.unexpiredHold
                      ? 'expired hold'
                      : reservation.state}
                    {reservation.state === 'held'
                      ? ` (expires ${registration.data?.dates ? deadlineText(reservation.expiresAt, registration.data.dates.timeZone) : formatDateTime(reservation.expiresAt)})`
                      : ''}
                  </p>
                  {reservation.state === 'held' ? (
                    <div className="inline-actions">
                      {reservation.unexpiredHold &&
                      entry.windowId === currentWindow &&
                      entry.state === 'offered' ? (
                        <Button
                          type="button"
                          disabled={
                            !ready ||
                            !consentReady ||
                            Boolean(activePlacement || pendingPlacement) ||
                            !isCreditMode(entry.creditMode)
                          }
                          loading={pending === 'claim'}
                          onClick={() =>
                            void claimSeat(entry, reservation.reservationId)
                          }
                        >
                          Claim held seat
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={!ready}
                        loading={pending === 'release'}
                        onClick={() =>
                          void releaseSeat(reservation.reservationId)
                        }
                      >
                        Release seat
                      </Button>
                    </div>
                  ) : null}
                  {reservation.state === 'held' &&
                  !isCreditMode(entry.creditMode) ? (
                    <Notice tone="attention">
                      The original participation mode is unavailable. Contact
                      the registrar before claiming.
                    </Notice>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
          <div className="inline-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(pending)}
              onClick={() => void readback.refetch()}
            >
              Refresh status
            </Button>
          </div>
        </div>
      ) : null}
    </QueryState>
  );

  const participation =
    data &&
    !activePlacement &&
    !pendingPlacement &&
    !liveEntry &&
    registrationOpen ? (
      <div className="form-stack">
        <Field label="Participation mode">
          <Select
            value={creditMode}
            disabled={!ready}
            onChange={(event) => {
              setCreditMode(event.target.value as CreditMode);
              setMessage(undefined);
              mutation.reset();
            }}
          >
            {registration.data?.creditEligible ? (
              <option value="credit">Credit</option>
            ) : null}
            <option value="noncredit">Noncredit</option>
            <option value="audit">Audit</option>
          </Select>
        </Field>
        {waits && admission && personId ? (
          <ProgramEntryNotice
            access={access.data}
            deploymentId={admission.deploymentId}
            personId={personId}
          />
        ) : applyFirst && admission ? (
          <Notice tone="info">
            This class is for admitted people. Apply first, then accept your
            offer.{' '}
            <Button asChild size="sm" variant="secondary">
              <Link
                to={recordPath({
                  kind: 'own-application',
                  deploymentId: admission.deploymentId,
                  personId: personId ?? '',
                })}
              >
                Go to the application
              </Link>
            </Button>
          </Notice>
        ) : null}
        {!consentReady ? (
          <Notice tone="info">
            Record the current consent before registering.
          </Notice>
        ) : null}
      </div>
    ) : undefined;

  return (
    <ClassRegistrationPage
      frameId="main-content"
      onRetry={() => void registration.refetch()}
      actions={
        <Button asChild variant="secondary">
          <Link to="/discover">Back to discovery</Link>
        </Button>
      }
      {...(summary?.entitlementRequired
        ? {
            notice: (
              <Notice tone="attention">
                This offering requires an existing valid entitlement. If you
                have already been sponsored or paid, you can request
                registration. We check that you may join. Online checkout is not
                yet available here.
              </Notice>
            ),
          }
        : {})}
      command={commandState(mutation, message ?? 'Changes saved.')}
      {...(data?.currentConsentId && policy
        ? {
            consentRevocation: {
              allowed: ready,
              pending: pending === 'revoke',
              onRevoke: () => void revokeConsent(),
            },
          }
        : {})}
      state={
        registrationFailure !== undefined
          ? { kind: 'error', message: registrationFailure }
          : !summary
            ? { kind: 'loading' }
            : {
                kind: 'ready',
                data: {
                  title: summary.title || 'Check registration',
                  subtitle:
                    'Choose who is attending, review requirements, and confirm participation.',
                  status: activePlacement
                    ? { label: 'Enrolled', tone: 'success' }
                    : pendingPlacement
                      ? { label: 'Enrollment pending', tone: 'info' }
                      : registrationOpen
                        ? { label: 'Registration open', tone: 'info' }
                        : { label: 'Registration not open', tone: 'neutral' },
                  availability: [
                    { label: 'Class state', value: codeLabel(summary.state) },
                    {
                      label: 'Registration',
                      value: registrationOpen ? 'Open' : 'Not open',
                    },
                    {
                      label: 'Audience',
                      value:
                        joiners[access.data?.policy ?? ''] ??
                        (summary.audience === 'open'
                          ? 'Anyone'
                          : summary.audience === 'invited'
                            ? 'People with an accepted offer'
                            : summary.audience === 'enrolled'
                              ? 'People already enrolled in the program'
                              : 'Not set'),
                    },
                    {
                      label: 'Remaining',
                      value: summary.remaining ?? 'Not limited',
                    },
                    { label: 'Occupied', value: summary.occupied },
                    { label: 'Held', value: summary.held },
                    {
                      label: 'Credit eligibility',
                      value: summary.creditEligible ? 'Eligible' : 'Noncredit',
                    },
                    {
                      label: 'Entitlement',
                      value: summary.entitlementRequired
                        ? 'Required'
                        : 'Not required',
                    },
                  ],
                  participant,
                  ...(consent ? { consent } : {}),
                  registrationStatus,
                  ...(participation
                    ? {
                        participation,
                        commands: (
                          <div className="inline-actions">
                            <Button
                              type="button"
                              onClick={() => void enroll()}
                              loading={pending === 'enroll'}
                              disabled={!actions.enroll}
                            >
                              Register now
                            </Button>
                            <Button
                              variant="secondary"
                              type="button"
                              onClick={() => void holdSeat()}
                              loading={pending === 'hold'}
                              disabled={!actions.enroll}
                            >
                              Hold a seat
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => void joinWaitlist()}
                              loading={pending === 'waitlist'}
                              disabled={!actions.waitlist}
                            >
                              Join waitlist
                            </Button>
                          </div>
                        ),
                      }
                    : {}),
                },
              }
      }
    />
  );
}
