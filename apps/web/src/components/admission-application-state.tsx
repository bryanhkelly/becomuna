import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Notice, Stack } from '@becomuna/brentwood';
import type { DiscoveryDetailAdmission } from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdmissionApplicantWorkspace } from './admission-applicant-workspace.js';
import { ProgramApproval, useProgramApproval } from './program-approval.js';
import { unwrap } from '../lib/api.js';
import { admissionStatus, applicationKey } from '../lib/admission-workflow.js';
import { requestStatus } from '../lib/request-status.js';
import { commandState } from '../lib/page-state.js';
import { useAdmissionHistory } from '../lib/admission-queries.js';
import { canSubmitInitialApplication } from '../lib/admission-state.js';
import { formatDateTime } from '../lib/format.js';
import {
  openDatesText,
  opensLater,
  type OpenDates,
} from '../lib/registration-dates.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';

type ApplicationReceipt =
  paths['/api/v1/applications']['post']['responses'][200]['content']['application/json'];

interface AdmissionScope {
  deploymentId: string;
  submissionOpen: boolean;
  /** When applications open and close, if the program has dates. */
  dates: OpenDates | null;
  /** The opportunity's name, for the applicant workspace. */
  opportunity: string;
  children: (admission: DiscoveryDetailAdmission) => ReactNode;
}

/** Admission for a credit-eligible deployment. Owns the context switch,
 * applicant authority and history, and supplies the applicant's application
 * and offer workspace; the Brentwood discovery detail page presents them. */
export function AdmissionState({
  deploymentId,
  submissionOpen,
  dates,
  opportunity,
  children,
}: AdmissionScope) {
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session)) {
    return children({
      kind: 'switch-context',
      canSwitch: Boolean(selfGrant),
      switching: contextPending,
      onSwitch: () => {
        if (selfGrant) void selectContext(selfGrant.grantId);
      },
    });
  }
  return (
    <ApplicationState
      key={`${scopeKey}:${deploymentId}`}
      deploymentId={deploymentId}
      submissionOpen={submissionOpen}
      dates={dates}
      opportunity={opportunity}
    >
      {children}
    </ApplicationState>
  );
}

function ApplicationState({
  deploymentId,
  submissionOpen,
  dates,
  opportunity,
  children,
}: AdmissionScope) {
  const { client, session, headers } = useScopedSdk();
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  // The applicant is kept in the address so dashboard links open it.
  const [search, setSearch] = useSearchParams();
  const requested = search.get('personId') ?? '';
  const selectedPerson = requested === session?.actor.personId ? '' : requested;
  const mutation = useSdkMutation<ApplicationReceipt>();
  const { pending } = mutation;
  const [receipts, setReceipts] = useState<
    ReadonlyMap<string, ApplicationReceipt>
  >(() => new Map());
  const personId = selectedPerson || session?.actor.personId || '';
  const allowed = canSelect(personId);
  const receipt = allowed ? receipts.get(personId) : undefined;
  const history = useAdmissionHistory(deploymentId, personId, allowed);
  const dependent = dependents.find((item) => item.personId === personId);
  const applicantName = dependent
    ? `${dependent.givenName} ${dependent.familyName}`
    : 'you';
  const applications = history.data?.items ?? [];
  const approval = useProgramApproval({ deploymentId }, !selectedPerson);
  const datesText = openDatesText('Applications', dates);
  const canSubmit = canSubmitInitialApplication({
    submissionOpen,
    authorized: allowed && !approval.blocked,
    loading: history.loading,
    failed: Boolean(history.error),
    complete: history.data?.complete === true,
    applicationCount: applications.length,
    accepted: Boolean(receipt),
    pending,
  });

  async function submit() {
    if (!isPersonalContext(session) || !canSelect(personId) || !canSubmit)
      return;
    // The application workspace submits drafts with the same derived key.
    const key = applicationKey(deploymentId, personId, applications);
    await mutation.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/applications', {
            headers,
            body: { deploymentId, personId, idempotencyKey: key },
          }),
        ),
      {
        onAccepted: (result) =>
          setReceipts((current) => new Map(current).set(personId, result)),
        refresh: [history.refetch],
      },
    );
  }

  return children({
    kind: 'application',
    ...(canRepresent
      ? {
          applicantOptions: dependents.map((item) => ({
            value: item.personId,
            label: `${item.givenName} ${item.familyName}`,
          })),
        }
      : {}),
    applicant: selectedPerson,
    onApplicantChange: (applicant) => {
      setSearch(applicant ? { personId: applicant } : {}, { replace: true });
      mutation.reset();
    },
    authority: authorities.loading
      ? 'loading'
      : authorities.error
        ? 'failed'
        : 'ready',
    onRetryAuthority: () => void authorities.refetch(),
    allowed,
    history: history.loading ? 'loading' : history.error ? 'failed' : 'ready',
    onRefreshHistory: () => void history.refetch(),
    historyIncomplete: history.data?.complete === false,
    applications: applications.map((application) => ({
      id: application.applicationId,
      state: admissionStatus(application.state).label,
      submitted: formatDateTime(application.submittedAt, {
        empty: 'Not submitted',
      }),
      decision: requestStatus(application.decision).label,
      decided: formatDateTime(application.decidedAt, {
        empty: 'Not decided',
      }),
      offerState: application.offerState
        ? admissionStatus(application.offerState).label
        : 'No offer',
      offerExpiry: formatDateTime(application.offerExpiresAt, {
        empty: 'No expiry recorded',
      }),
    })),
    receiptPending: Boolean(
      receipt &&
      !applications.some(
        (application) => application.applicationId === receipt.applicationId,
      ),
    ),
    canSubmit,
    // Acceptance shows in the returned history; only failures were reported.
    submission:
      mutation.accepted && !pending && mutation.refreshError == null
        ? { kind: 'idle' }
        : commandState(mutation, 'Application submitted.'),
    onSubmit: () => void submit(),
    workspace: (
      <Stack>
        {/* Nobody who already sent theirs needs to hear that it closed. */}
        {datesText &&
        (submissionOpen || !applications.some((item) => item.submittedAt)) ? (
          <Notice tone={submissionOpen ? 'info' : 'attention'}>
            {datesText}
            {submissionOpen || opensLater(dates)
              ? ''
              : ' Contact the school if you still want to apply.'}
          </Notice>
        ) : null}
        <ProgramApproval approval={approval} />
        {approval.blocked && !applications.length ? null : (
          <AdmissionApplicantWorkspace
            deploymentId={deploymentId}
            personId={personId}
            applicantName={applicantName}
            opportunity={opportunity}
            submissionOpen={submissionOpen}
            closedExplained={Boolean(datesText)}
          />
        )}
      </Stack>
    ),
  });
}
