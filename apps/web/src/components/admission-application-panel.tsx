import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Field,
  RecordFacts,
  Select,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { useAdmissionHistory } from '../lib/admission-queries.js';
import { canSubmitInitialApplication } from '../lib/admission-state.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';

type ApplicationReceipt =
  paths['/api/v1/applications']['post']['responses'][200]['content']['application/json'];

export function AdmissionApplicationPanel({
  deploymentId,
  submissionOpen,
}: {
  deploymentId: string;
  submissionOpen: boolean;
}) {
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session)) {
    return (
      <Panel title="Admission">
        <Notice tone="info">
          Switch to your own authenticated context to view applications for
          yourself or an authorized dependent.
        </Notice>
        <Button
          type="button"
          loading={contextPending}
          disabled={!selfGrant || contextPending}
          onClick={() => {
            if (selfGrant) void selectContext(selfGrant.grantId);
          }}
        >
          Switch to my own context
        </Button>
      </Panel>
    );
  }
  return (
    <ApplicationForm
      key={`${scopeKey}:${deploymentId}`}
      deploymentId={deploymentId}
      submissionOpen={submissionOpen}
    />
  );
}

function ApplicationForm({
  deploymentId,
  submissionOpen,
}: {
  deploymentId: string;
  submissionOpen: boolean;
}) {
  const { client, session, headers } = useScopedSdk();
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  const [selectedPerson, setSelectedPerson] = useState('');
  const mutation = useSdkMutation<ApplicationReceipt>();
  const { pending } = mutation;
  const [receipts, setReceipts] = useState<
    ReadonlyMap<string, ApplicationReceipt>
  >(() => new Map());
  const keys = useRef(new Map<string, string>());
  const personId = selectedPerson || session?.actor.personId || '';
  const allowed = canSelect(personId);
  const receipt = allowed ? receipts.get(personId) : undefined;
  const history = useAdmissionHistory(deploymentId, personId, allowed);
  const applications = history.data?.items ?? [];
  const canSubmit = canSubmitInitialApplication({
    submissionOpen,
    authorized: allowed,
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
    const key = keys.current.get(personId) || requestId();
    keys.current.set(personId, key);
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

  return (
    <Panel
      title="Admission"
      description="A submitted application is not an admission offer or a Class enrollment."
    >
      <Stack>
        {canRepresent ? (
          <>
            <Field label="Applicant">
              <Select
                value={selectedPerson}
                disabled={pending}
                onChange={(event) => {
                  setSelectedPerson(event.target.value);
                  mutation.reset();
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
            {authorities.loading ? <p>Checking family authority.</p> : null}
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
          </>
        ) : null}
        {!allowed ? (
          <Notice tone="attention">
            Select an applicant with current enrollment authority.
          </Notice>
        ) : history.loading ? (
          <Notice tone="info">Loading application history.</Notice>
        ) : history.error ? (
          <Notice tone="attention">
            Application history could not be loaded. Submission is unavailable
            until the current record is confirmed.
            <Button
              type="button"
              variant="secondary"
              onClick={() => void history.refetch()}
            >
              Retry
            </Button>
          </Notice>
        ) : (
          <>
            {history.data?.complete === false ? (
              <Notice tone="attention">
                The returned history is incomplete. Submission is unavailable.
              </Notice>
            ) : null}
            {applications.map((application) => (
              <RecordFacts
                key={application.applicationId}
                columns={1}
                items={[
                  {
                    label: 'Application reference',
                    value: application.applicationId,
                  },
                  { label: 'Application state', value: application.state },
                  {
                    label: 'Submitted',
                    value: formatDateTime(application.submittedAt, {
                      empty: 'Not submitted',
                    }),
                  },
                  {
                    label: 'Decision',
                    value: application.decision ?? 'Not decided',
                  },
                  {
                    label: 'Decision date',
                    value: formatDateTime(application.decidedAt, {
                      empty: 'Not decided',
                    }),
                  },
                  {
                    label: 'Offer state',
                    value: application.offerState ?? 'No offer',
                  },
                  {
                    label: 'Offer expiry',
                    value: formatDateTime(application.offerExpiresAt, {
                      empty: 'No expiry recorded',
                    }),
                  },
                ]}
              />
            ))}
            {receipt &&
            !applications.some(
              (application) =>
                application.applicationId === receipt.applicationId,
            ) ? (
              <Notice tone="attention">
                Submission was accepted, but the application is not yet visible
                in the returned history. Refresh before taking another action.
              </Notice>
            ) : null}
            {applications.length > 0 ? (
              <Notice tone="info">
                An application already exists for this opportunity. Admission
                does not reserve a Class seat. Contact the registrar about
                another application.
              </Notice>
            ) : null}
            {!submissionOpen && applications.length === 0 ? (
              <Notice tone="info">
                This opportunity is not open for applications.
              </Notice>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              onClick={() => void history.refetch()}
            >
              Refresh status
            </Button>
            {canSubmit || pending ? (
              <Button
                type="button"
                disabled={!canSubmit}
                loading={pending}
                onClick={() => void submit()}
              >
                Submit application
              </Button>
            ) : null}
          </>
        )}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
        />
      </Stack>
    </Panel>
  );
}
