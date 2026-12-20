import { Inline, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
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
}: {
  deploymentId: string;
  personId: string;
  applicantName: string;
  opportunity: string;
  submissionOpen: boolean;
}) {
  const { client, headers } = useScopedSdk();
  // The page shows this workspace only for an applicant it has authorized.
  const history = useAdmissionHistory(deploymentId, personId, true);
  const applications = history.data?.items ?? [];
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
  const start =
    (path: '/api/v1/application-drafts' | '/api/v1/applications') => async () =>
      unwrap(
        await client.POST(path, {
          headers,
          body: {
            deploymentId,
            personId,
            idempotencyKey: applicationKey(
              deploymentId,
              personId,
              applications,
            ),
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
              history={applications}
              applicantName={applicantName}
              opportunity={opportunity}
              submissionOpen={submissionOpen}
              refresh={history.refetch}
            />
          ))}
          {applications.some((item) => item.offerState === 'accepted') ? (
            <Notice tone="success">
              Offer accepted. Choose a Class below to register.
            </Notice>
          ) : null}
          {applications.length === 0 ? (
            <Panel
              title="Start an application"
              description="Save a draft to finish later, or submit now. A submitted application is not an admission offer or a Class enrollment."
            >
              {!submissionOpen ? (
                <Notice tone="info">
                  This opportunity is not open for applications.
                </Notice>
              ) : null}
              <Inline>
                <ConfirmedCommand
                  label="Save draft"
                  disabled={!canStart}
                  spec={{
                    title: 'Save draft application?',
                    description: `Start a draft application for ${applicantName} to ${opportunity}. The school does not review it until you submit it.`,
                    confirmLabel: 'Save draft',
                    accepted: 'Draft application saved.',
                    run: start('/api/v1/application-drafts'),
                    refresh: [history.refetch],
                  }}
                />
                <ConfirmedCommand
                  label="Submit application"
                  variant="default"
                  disabled={!canStart}
                  spec={{
                    title: 'Submit application?',
                    description: `Submit the application for ${applicantName} to ${opportunity} for the school’s review.`,
                    confirmLabel: 'Submit application',
                    accepted: 'Application submitted.',
                    run: start('/api/v1/applications'),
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
