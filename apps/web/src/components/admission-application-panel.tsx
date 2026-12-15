import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkQuery } from '../lib/query.js';
import {
  Button,
  Field,
  RecordFacts,
  Select,
  Notice,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';

type ApplicationReceipt =
  paths['/api/v1/applications']['post']['responses'][200]['content']['application/json'];

type AdmissionApplication =
  paths['/api/v1/deployments/{deploymentId}/applications/people/{personId}']['get']['responses'][200]['content']['application/json']['items'][number];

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
      <Panel title="Apply for admission">
        <Notice tone="info">
          Switch to your own authenticated context to apply for yourself or an
          authorized dependent.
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
    />
  );
}

function ApplicationForm({ deploymentId }: { deploymentId: string }) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  const [selectedPerson, setSelectedPerson] = useState('');
  const mutation = useSdkMutation<ApplicationReceipt>();
  const { pending } = mutation;
  const keys = useRef(new Map<string, string>());
  const personId = selectedPerson || session?.actor.personId || '';
  const allowed = canSelect(personId);

  const readback = useSdkQuery(
    `${scopeKey}:admission-apps:${deploymentId}:${personId}`,
    async (signal) => {
      if (!personId || !allowed) return { items: [] as AdmissionApplication[] };
      return unwrap(
        await client.GET(
          '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
          {
            params: { path: { deploymentId, personId }, query: { limit: 20 } },
            headers,
            signal,
          },
        ),
      );
    },
  );

  const applications = readback.data?.items ?? [];
  const latest = applications[0];

  async function submit() {
    if (
      !isPersonalContext(session) ||
      !canSelect(personId) ||
      latest ||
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
      { onAccepted: () => void readback.refetch() },
    );
  }

  return (
    <Panel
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
        <QueryState
          loading={
            readback.loading && !readback.data
              ? 'Loading application status...'
              : undefined
          }
          error={
            readback.error instanceof Error ? readback.error.message : undefined
          }
          onRetry={() => void readback.refetch()}
        >
          {latest ? (
            <>
              <RecordFacts
                columns={1}
                items={[
                  {
                    label: 'Application reference',
                    value: latest.applicationId,
                  },
                  { label: 'Status', value: latest.state },
                  {
                    label: 'Submitted',
                    value: latest.submittedAt ?? 'Not yet submitted',
                  },
                  ...(latest.decision
                    ? [
                        { label: 'Decision', value: latest.decision },
                        ...(latest.offerState
                          ? [{ label: 'Offer', value: latest.offerState }]
                          : []),
                      ]
                    : []),
                ]}
              />
              <p>
                This status is loaded from the server and updates when you
                reload the page or after registrar review.
              </p>
            </>
          ) : (
            <Button
              type="button"
              disabled={!allowed || pending || readback.loading}
              loading={pending}
              onClick={() => void submit()}
            >
              Submit application
            </Button>
          )}
        </QueryState>
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
        />
      </div>
    </Panel>
  );
}
