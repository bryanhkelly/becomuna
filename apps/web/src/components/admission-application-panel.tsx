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
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../lib/format.js';
import { requestId, unwrap } from '../lib/api.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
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
  const [receipts, setReceipts] = useState<
    ReadonlyMap<string, ApplicationReceipt>
  >(() => new Map());
  const keys = useRef(new Map<string, string>());
  const personId = selectedPerson || session?.actor.personId || '';
  const allowed = canSelect(personId);
  const receipt = allowed ? receipts.get(personId) : undefined;
  const readback = useSdkQuery(
    `${scopeKey}:admission-applications:${deploymentId}:${personId}:${String(allowed)}`,
    async (signal) => {
      if (!personId || !allowed) return null;
      return unwrap(
        await client.GET(
          '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
          {
            headers,
            signal,
            params: { path: { deploymentId, personId }, query: { limit: 20 } },
          },
        ),
      );
    },
  );
  const latest = readback.data?.items[0];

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
        onAccepted: (result) => {
          setReceipts((current) => new Map(current).set(personId, result));
          void readback.refetch();
        },
      },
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
        {readback.loading ? <p>Loading admission readback.</p> : null}
        {readback.error ? (
          <Notice tone="attention">
            Admission status could not be loaded.
            <Button
              type="button"
              variant="secondary"
              onClick={() => void readback.refetch()}
            >
              Retry
            </Button>
          </Notice>
        ) : null}
        {latest ? (
          <>
            <Notice tone="info">
              Authoritative readback for this deployment and person. Registrar
              decisions and offers update on the server independently of this
              view.
            </Notice>
            <RecordFacts
              columns={2}
              items={[
                { label: 'Application', value: latest.applicationId },
                { label: 'State', value: latest.state },
                {
                  label: 'Submitted',
                  value: latest.submittedAt
                    ? formatDateTime(latest.submittedAt)
                    : 'Not recorded',
                },
                {
                  label: 'Decision',
                  value: latest.decision ?? 'Awaiting review',
                },
                {
                  label: 'Decided',
                  value: latest.decidedAt
                    ? formatDateTime(latest.decidedAt)
                    : 'Not yet decided',
                },
                {
                  label: 'Offer',
                  value: latest.offerId
                    ? `${latest.offerState ?? 'issued'} (${latest.offerId})`
                    : 'No offer',
                },
                {
                  label: 'Offer expires',
                  value: latest.offerExpiresAt
                    ? formatDateTime(latest.offerExpiresAt)
                    : '—',
                },
              ]}
            />
            {latest.decision === 'admit' && latest.offerId ? (
              <Notice tone="success">
                An admission offer is on record. Class registration and
                enrollment use separate commands on the deployment and may
                require this offer identifier when the deployment enforces it.{' '}
                <Link to={`/deployments/${deploymentId}`}>
                  Open deployment for registration
                </Link>
                .
              </Notice>
            ) : null}
            {latest.decision === 'deny' ? (
              <Notice tone="info">
                This application was denied. A new submission requires a
                separate authorized application command if policy allows
                re-application.
              </Notice>
            ) : null}
          </>
        ) : null}
        {receipt && !latest ? (
          <>
            <Notice tone="success">
              The application command returned a receipt. An authorized
              registrar must review the application.
            </Notice>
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
          </>
        ) : null}
        {!latest && !receipt ? (
          <Button
            type="button"
            disabled={!allowed || pending}
            loading={pending}
            onClick={() => void submit()}
          >
            Submit application
          </Button>
        ) : null}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
        />
      </div>
    </Panel>
  );
}
