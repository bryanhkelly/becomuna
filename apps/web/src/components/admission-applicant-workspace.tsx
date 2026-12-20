import {
  Button,
  Field,
  Inline,
  Notice,
  Panel,
  QueryState,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useAdmissionHistory } from '../lib/admission-queries.js';
import { canSubmitInitialApplication } from '../lib/admission-state.js';
import { applicationKey } from '../lib/admission-workflow.js';
import { queryView } from '../lib/page-state.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { AdmissionApplicantRecord } from './admission-applicant-record.js';
import { ConfirmedCommand } from './command-confirmation.js';

/** The selected applicant's applications to one opportunity, or the start
 * of one when there is none. Guardians choose among authorized dependents. */
export function AdmissionApplicantWorkspace({
  deploymentId,
  opportunity,
  submissionOpen,
  offeringHref,
}: {
  deploymentId: string;
  opportunity: string;
  submissionOpen: boolean;
  offeringHref: string;
}) {
  const { client, headers, session } = useScopedSdk();
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  const [search, setSearch] = useSearchParams();
  const self = session?.actor.personId ?? '';
  const personId = search.get('personId') || self;
  const allowed = canSelect(personId);
  const history = useAdmissionHistory(deploymentId, personId, allowed);
  const applications = history.data?.items ?? [];
  const dependent = dependents.find((item) => item.personId === personId);
  const applicantName = dependent
    ? `${dependent.givenName} ${dependent.familyName}`
    : `${session?.actor.givenName ?? ''} ${session?.actor.familyName ?? ''}`.trim() ||
      'You';
  const canStart = canSubmitInitialApplication({
    submissionOpen,
    authorized: allowed,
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
      {canRepresent ? (
        <Field label="Applicant">
          <Select
            value={personId === self ? '' : personId}
            onChange={(event) =>
              setSearch(
                event.target.value ? { personId: event.target.value } : {},
                { replace: true },
              )
            }
          >
            <option value="">Myself</option>
            {dependents.map((item) => (
              <option key={item.personId} value={item.personId}>
                {item.givenName} {item.familyName}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {authorities.error ? (
        <Notice tone="attention">Family authority could not be loaded.</Notice>
      ) : null}
      {!allowed ? (
        <Notice tone="attention">
          Select an applicant with current enrollment authority.
        </Notice>
      ) : (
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
              <Button asChild>
                <Link to={offeringHref}>Choose a Class to register</Link>
              </Button>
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
      )}
    </Stack>
  );
}
