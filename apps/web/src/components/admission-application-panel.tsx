import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Field,
  RecordFacts,
  Select,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';

type ApplicationReceipt =
  paths['/api/v1/applications']['post']['responses'][200]['content']['application/json'];

export function AdmissionApplicationPanel({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session)) {
    return (
      <WorkspacePanel title="Apply for admission">
        <WorkspaceNotice tone="info">
          Switch to your own authenticated context to apply for yourself or an
          authorized dependent.
        </WorkspaceNotice>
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
      </WorkspacePanel>
    );
  }
  return (
    <ApplicationForm
      key={`${scopeKey}:${deploymentId}`}
      deploymentId={deploymentId}
    />
  );
}

function ApplicationForm({ deploymentId }: { deploymentId: string }) {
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

  async function submit() {
    if (
      !isPersonalContext(session) ||
      !canSelect(personId) ||
      receipts.has(personId) ||
      pending
    )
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
      },
    );
  }

  return (
    <WorkspacePanel
      title="Apply for admission"
      description="A submitted application is not an admission offer or a Class enrollment."
    >
      <div className="form-stack">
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
              <WorkspaceNotice tone="attention">
                Family authority could not be loaded.
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void authorities.refetch()}
                >
                  Retry
                </Button>
              </WorkspaceNotice>
            ) : null}
          </>
        ) : null}
        {receipt ? (
          <>
            <WorkspaceNotice tone="success">
              The application command returned a receipt. An authorized
              registrar must review the application.
            </WorkspaceNotice>
            <RecordFacts
              columns={1}
              items={[
                {
                  label: 'Application reference',
                  value: receipt.applicationId,
                },
                { label: 'Returned state', value: receipt.state },
              ]}
            />
            <p>
              Keep this reference for the registrar. This receipt reflects the
              submission response, not live admissions status.
            </p>
          </>
        ) : (
          <Button
            type="button"
            disabled={!allowed || pending}
            loading={pending}
            onClick={() => void submit()}
          >
            Submit application
          </Button>
        )}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
        />
      </div>
    </WorkspacePanel>
  );
}
