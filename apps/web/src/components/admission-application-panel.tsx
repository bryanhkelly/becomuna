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
  const offerMutation = useSdkMutation<{
    offerId: string;
    offerState: string;
    applicationId: string;
  }>();
  const pending = mutation.pending || offerMutation.pending;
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
  const active = applications.find((item) => item.state !== 'withdrawn');
  const canSubmit = !active || active.state === 'draft';

  async function idempotencyKeyForApplicant() {
    const key = keys.current.get(personId) || requestId();
    keys.current.set(personId, key);
    return key;
  }

  async function saveDraft() {
    if (!isPersonalContext(session) || !canSelect(personId) || pending) return;
    if (active && active.state !== 'draft') return;
    await mutation.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/application-drafts', {
            headers,
            body: {
              deploymentId,
              personId,
              idempotencyKey: await idempotencyKeyForApplicant(),
            },
          }),
        ),
      { onAccepted: () => void readback.refetch() },
    );
  }

  async function submit() {
    if (
      !isPersonalContext(session) ||
      !canSelect(personId) ||
      !canSubmit ||
      pending
    )
      return;
    await mutation.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/applications', {
            headers,
            body: {
              deploymentId,
              personId,
              idempotencyKey: await idempotencyKeyForApplicant(),
            },
          }),
        ),
      { onAccepted: () => void readback.refetch() },
    );
  }

  async function withdraw() {
    if (!active?.applicationId || pending) return;
    await mutation.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/applications/{applicationId}/withdrawal',
            {
              headers,
              params: { path: { applicationId: active.applicationId } },
            },
          ),
        ),
      { onAccepted: () => void readback.refetch() },
    );
  }

  async function respondToOffer(response: 'accept' | 'decline') {
    const offerId = active?.offerId;
    if (!offerId || active.offerState !== 'pending' || pending) return;
    await offerMutation.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/admission-offers/{offerId}/responses', {
            headers,
            params: { path: { offerId } },
            body: { response },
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
          {active ? (
            <>
              <RecordFacts
                columns={1}
                items={[
                  {
                    label: 'Application reference',
                    value: active.applicationId,
                  },
                  { label: 'Status', value: active.state },
                  {
                    label: 'Submitted',
                    value: active.submittedAt ?? 'Not yet submitted',
                  },
                  ...(active.decision
                    ? [
                        { label: 'Decision', value: active.decision },
                        ...(active.offerState
                          ? [{ label: 'Offer', value: active.offerState }]
                          : []),
                      ]
                    : []),
                ]}
              />
              <p>
                This status is loaded from the server and updates when you
                reload the page or after registrar review.
              </p>
              <div className="form-actions">
                {active.state === 'draft' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!allowed || pending}
                    loading={pending}
                    onClick={() => void submit()}
                  >
                    Submit application
                  </Button>
                ) : null}
                {active.offerId && active.offerState === 'pending' ? (
                  <>
                    <Button
                      type="button"
                      disabled={pending}
                      loading={pending}
                      onClick={() => void respondToOffer('accept')}
                    >
                      Accept offer
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => void respondToOffer('decline')}
                    >
                      Decline offer
                    </Button>
                  </>
                ) : null}
                {['draft', 'submitted', 'under_review'].includes(active.state) ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => void withdraw()}
                  >
                    Withdraw application
                  </Button>
                ) : null}
              </div>
            </>
          ) : (
            <div className="form-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={!allowed || pending || readback.loading}
                loading={pending}
                onClick={() => void saveDraft()}
              >
                Save draft
              </Button>
              <Button
                type="button"
                disabled={!allowed || pending || readback.loading}
                loading={pending}
                onClick={() => void submit()}
              >
                Submit application
              </Button>
            </div>
          )}
        </QueryState>
        <MutationNotice
          error={mutation.error ?? offerMutation.error}
          refreshError={mutation.refreshError ?? offerMutation.refreshError}
        />
      </div>
    </Panel>
  );
}
