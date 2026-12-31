import { Inline, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useMyEnrollmentDeferrals } from '../lib/admission-follow-up.js';
import { formatDate } from '../lib/format.js';
import { useAdmissionHistory } from '../lib/admission-queries.js';
import { canSubmitInitialApplication } from '../lib/admission-state.js';
import { applicationKey } from '../lib/admission-workflow.js';
import { queryView } from '../lib/page-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { AdmissionApplicantRecord } from './admission-applicant-record.js';
import { ConfirmedCommand } from './command-confirmation.js';

/**
 * The selected applicant's applications to one opportunity, or the start of
 * one when there is none: drafts, the school's requests and notes,
 * withdrawal and the offer response. The opportunity page's Admission panel
 * chooses the applicant and confirms their enrollment authority first.
 */
export function AdmissionApplicantWorkspace({
  deploymentId,
  personId,
  applicantName,
  opportunity,
  submissionOpen,
  closedExplained,
}: {
  deploymentId: string;
  personId: string;
  applicantName: string;
  opportunity: string;
  submissionOpen: boolean;
  /** The page already says when applications open or closed. */
  closedExplained: boolean;
}) {
  const { client, headers } = useScopedSdk();
  // The page shows this workspace only for an applicant it has authorized.
  const history = useAdmissionHistory(deploymentId, personId, true);
  const applications = history.data?.items ?? [];
  const deferral = useMyEnrollmentDeferrals().data?.items.find(
    (item) =>
      item.enrollmentId &&
      item.deploymentId === deploymentId &&
      item.personId === personId,
  );
  const canStart = canSubmitInitialApplication({
    submissionOpen,
    authorized: true,
    loading: history.loading,
    failed: Boolean(history.error),
    complete: history.data?.complete === true,
    applicationCount: applications.length,
    accepted: false,
    pending: false,
  });
  const start = async () =>
    unwrap(
      await client.POST('/api/v1/application-drafts', {
        headers,
        body: {
          deploymentId,
          personId,
          idempotencyKey: applicationKey(deploymentId, personId, applications),
        },
      }),
    );
  return (
    <Stack gap="relaxed">
      <QueryState
        state={queryView(history, 'Loading application history.')}
        onRetry={() => void history.refetch()}
      >
        <Stack gap="relaxed">
          {history.data?.complete === false ? (
            <Notice tone="attention">
              The returned history is incomplete. New applications are
              unavailable.
            </Notice>
          ) : null}
          {applications.map((application) => (
            <AdmissionApplicantRecord
              key={application.applicationId}
              application={application}
              applicantName={applicantName}
              opportunity={opportunity}
              submissionOpen={submissionOpen}
              refresh={history.refetch}
            />
          ))}
          {deferral ? (
            <Notice tone="info">
              {`The place in ${opportunity} is put off until ${formatDate(deferral.returnOn)}. Contact the school to start earlier.`}
            </Notice>
          ) : applications.some((item) => item.offerState === 'accepted') ? (
            <Notice tone="success">
              Offer accepted. Choose a Class below to register.
            </Notice>
          ) : null}
          {applications.length === 0 && (submissionOpen || !closedExplained) ? (
            <Panel
              title="Start an application"
              description="Fill in the details, add documents, then submit. You can stop and return at any time. A submitted application is not an admission offer or a Class enrollment."
            >
              {!submissionOpen ? (
                <Notice tone="info">
                  Applications are not open now. Contact the school if you still
                  want to apply.
                </Notice>
              ) : null}
              <Inline>
                <ConfirmedCommand
                  label="Start application"
                  variant="default"
                  disabled={!canStart}
                  spec={{
                    title: 'Start application?',
                    description: `Start an application for ${applicantName} to ${opportunity}. You add the details and documents next. The school does not review it until you submit it.`,
                    confirmLabel: 'Start application',
                    accepted: 'Application started.',
                    run: start,
                    refresh: [history.refetch],
                  }}
                />
              </Inline>
            </Panel>
          ) : null}
        </Stack>
      </QueryState>
    </Stack>
  );
}
