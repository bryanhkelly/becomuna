import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { personField } from '../components/record-selectors.js';
import { unwrap } from '../lib/api.js';

function objectValue(value: unknown, label: string): Record<string, unknown> {
  const text = formText(value).trim();
  if (!text) throw new Error(`${label} must be a JSON object.`);
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

type RestrictedRecord = {
  recordType: string;
  recordId: string;
  state: string;
  details: Record<string, unknown>;
};

type RestrictedRecordResult = {
  personId: string;
  records: RestrictedRecord[];
};

function RestrictedRecordsResult({ result }: { result: unknown }) {
  const value = result as RestrictedRecordResult;
  if (!value || !Array.isArray(value.records)) {
    return (
      <p>The server response could not be rendered as restricted records.</p>
    );
  }
  if (value.records.length === 0) {
    return <p>No restricted records were authorized for this subject.</p>;
  }
  return (
    <div className="record-stack">
      <p>
        <strong>{value.records.length}</strong> authorized record
        {value.records.length === 1 ? '' : 's'} for{' '}
        <code>{value.personId}</code>.
      </p>
      <ul className="workspace-list">
        {value.records.map((record) => (
          <li key={record.recordId}>
            <StatusBadge>{record.recordType}</StatusBadge>
            <strong>{record.state}</strong>
            {record.recordType === 'safeguarding_case' ? (
              <Link
                to={`/student-services/safeguarding/${record.recordId}/${value.personId}`}
              >
                Open restricted case
              </Link>
            ) : null}
            <code>{record.recordId}</code>
            <details>
              <summary>Authorized details</summary>
              <dl className="meta-list">
                {Object.entries(record.details).map(([key, detail]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>
                      {typeof detail === 'string' || typeof detail === 'number'
                        ? String(detail)
                        : detail === null
                          ? 'Not provided'
                          : JSON.stringify(detail)}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StudentServicesPage() {
  const { client, session, headers } = useScopedSdk();
  const operationId = session?.workspace.operationId || '';
  const organizationId = session?.workspace.organizationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  const canSupport = capabilities.includes('write_student_support');
  const canHealth = capabilities.includes('write_student_health');
  const canSafeguard = capabilities.includes('write_safeguarding');
  const canPickup = capabilities.includes('write_presence');
  const canRead = capabilities.some((capability) =>
    /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/.test(
      capability,
    ),
  );
  if (!operationId || (!canRead && !canPickup)) {
    return (
      <PageFrame id="main-content" width="wide" tabIndex={-1}>
        <PageHeader title="Restricted student services" />
        <Notice tone="info">
          Select an operation with explicit student-service authority.
        </Notice>
      </PageFrame>
    );
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Restricted student services"
        title="Support and safety records"
        subtitle="Purpose-specific, subject-scoped commands and reads for the selected operation."
      />
      {canSafeguard ? (
        <div className="action-row">
          <Link to="/student-services/safeguarding">
            Safeguarding intake queue
          </Link>
        </div>
      ) : null}
      <Notice tone="attention">
        This page never performs an emergency clearance, legal determination,
        medical assessment, or automatic pickup authorization. If required
        safety evidence is unavailable or denied, the workflow remains blocked
        and the institution's approved non-app emergency process applies.
      </Notice>
      <Notice tone="info">
        Health visits, custody holds, pickup decisions, safeguarding cases, and
        support plans are distinct records. A teacher, registrar, guardian
        relationship, or notification does not imply access to any of them.
      </Notice>
      {!operationId ? (
        <Notice tone="attention">
          Select an operation workspace before using restricted student-service
          operations.
        </Notice>
      ) : null}
      {canRead ? (
        <Panel
          title="Read restricted records for one subject"
          description="The API returns only fields authorized for the exact actor, represented subject, operation, and purpose."
        >
          <OperationForm
            fields={[
              personField(
                { name: 'personId', label: 'Student', required: true },
                organizationId,
              ),
            ]}
            submitLabel="Read authorized records"
            successLabel="Read complete."
            onSubmit={async (values) =>
              unwrap(
                await client.GET('/api/v1/restricted-student-records', {
                  headers,
                  params: {
                    query: {
                      operationId,
                      personId: formText(values['personId']).trim(),
                    },
                  },
                }),
              )
            }
            renderResult={(result) => (
              <RestrictedRecordsResult result={result} />
            )}
          />
        </Panel>
      ) : null}
      <div className="operations-grid">
        {canSupport ? (
          <Panel title="Create student support plan">
            <OperationForm
              compact
              fields={[
                personField(
                  { name: 'personId', label: 'Student', required: true },
                  organizationId,
                ),
                {
                  name: 'goals',
                  label: 'Goals (JSON object)',
                  required: true,
                  type: 'textarea',
                  initialValue: '{}',
                },
              ]}
              submitLabel="Create support plan"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/student-support-plans', {
                    headers,
                    body: {
                      operationId,
                      personId: formText(values['personId']).trim(),
                      goals: objectValue(values['goals'], 'Goals'),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          </Panel>
        ) : null}
        {canHealth ? (
          <Panel title="Record health visit">
            <OperationForm
              compact
              fields={[
                personField(
                  { name: 'personId', label: 'Student', required: true },
                  organizationId,
                ),
                {
                  name: 'occurredAt',
                  label: 'Occurred at (ISO time)',
                  required: true,
                },
                {
                  name: 'details',
                  label: 'Health visit details (JSON object)',
                  required: true,
                  type: 'textarea',
                  initialValue: '{}',
                },
              ]}
              submitLabel="Record health visit"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/student-health-visits', {
                    headers,
                    body: {
                      operationId,
                      personId: formText(values['personId']).trim(),
                      occurredAt: formText(values['occurredAt']).trim(),
                      details: objectValue(
                        values['details'],
                        'Health visit details',
                      ),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          </Panel>
        ) : null}
        {canSafeguard ? (
          <Panel title="Record custody hold">
            <OperationForm
              compact
              fields={[
                personField(
                  { name: 'personId', label: 'Student', required: true },
                  organizationId,
                ),
                {
                  name: 'reason',
                  label: 'Restricted reason',
                  required: true,
                  type: 'textarea',
                },
                {
                  name: 'validFrom',
                  label: 'Valid from (ISO time)',
                  required: true,
                },
                { name: 'validTo', label: 'Valid to (ISO time)' },
              ]}
              submitLabel="Record custody hold"
              submitTone="danger"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/student-custody-holds', {
                    headers,
                    body: {
                      operationId,
                      personId: formText(values['personId']).trim(),
                      reason: formText(values['reason']).trim(),
                      validFrom: formText(values['validFrom']).trim(),
                      ...(formText(values['validTo']).trim()
                        ? { validTo: formText(values['validTo']).trim() }
                        : {}),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          </Panel>
        ) : null}
        {canSafeguard ? (
          <Panel title="Open safeguarding case">
            <OperationForm
              compact
              fields={[
                personField(
                  { name: 'personId', label: 'Student', required: true },
                  organizationId,
                ),
                {
                  name: 'details',
                  label: 'Restricted case details (JSON object)',
                  required: true,
                  type: 'textarea',
                  initialValue: '{}',
                },
              ]}
              submitLabel="Open safeguarding case"
              submitTone="danger"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/student-safeguarding-cases', {
                    headers,
                    body: {
                      operationId,
                      personId: formText(values['personId']).trim(),
                      details: objectValue(values['details'], 'Case details'),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          </Panel>
        ) : null}
        {canPickup ? (
          <Panel
            title="Record pickup decision"
            description="The server rechecks current authority. This action is not an automated custody or identity clearance."
          >
            <OperationForm
              compact
              fields={[
                { name: 'presenceId', label: 'Presence ID', required: true },
                {
                  name: 'collectorId',
                  label: 'Collector person ID',
                  required: true,
                },
              ]}
              submitLabel="Evaluate pickup"
              submitTone="danger"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/pickup-decisions', {
                    headers,
                    body: {
                      presenceId: formText(values['presenceId']).trim(),
                      collectorId: formText(values['collectorId']).trim(),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          </Panel>
        ) : null}
      </div>
    </PageFrame>
  );
}
