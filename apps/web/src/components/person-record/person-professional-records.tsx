import { Panel, RecordList, RecordRow, StatusBadge } from '@becomuna/brentwood';
import { useMemo } from 'react';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import {
  daysUntil,
  readableCode,
  type PersonDetails,
  type PersonQualification,
  type PersonRecord,
  type StatusTone,
} from '../../lib/person-record.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

const kinds = [
  'license',
  'certification',
  'degree',
  'clearance',
  'training',
  'other',
] as const;
type QualificationKind = (typeof kinds)[number];

function qualificationStatus(item: PersonQualification): {
  label: string;
  tone: StatusTone;
} {
  if (item.state === 'verified' && item.expiringSoon && item.validTo) {
    const days = daysUntil(item.validTo);
    return {
      label: days <= 0 ? 'Expires today' : `Expires in ${days} days`,
      tone: 'attention',
    };
  }
  const tones: Record<string, StatusTone> = {
    verified: 'success',
    pending: 'attention',
    expired: 'danger',
    revoked: 'neutral',
    rejected: 'neutral',
  };
  return { label: readableCode(item.state), tone: tones[item.state] ?? 'info' };
}

/**
 * Licenses, certifications and clearances with their validity. People who
 * manage this person record, verify and revoke them; every change is audited.
 */
export function PersonProfessionalRecords({
  record,
  details,
  refresh,
}: {
  record: PersonRecord;
  details: PersonDetails;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const { organizationId, personId } = record;
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const name = `${record.givenName} ${record.familyName}`;
  const items = details.qualifications ?? [];
  const decide = async (
    qualificationId: string,
    body: { decision: 'verify' | 'revoke'; reason?: string },
  ) =>
    unwrap(
      await client.POST(
        '/api/v1/organizations/{organizationId}/qualifications/{qualificationId}/decision',
        {
          headers,
          params: { path: { organizationId, qualificationId } },
          body,
        },
      ),
    );
  return (
    <Panel
      title="Professional records"
      description="Licenses, certifications and clearances, with when each is valid. Records expiring within 30 days are flagged."
    >
      <RecordList
        label={`Professional records for ${name}`}
        presentation="plain"
        empty="No professional records."
      >
        {items.map((item) => {
          const status = qualificationStatus(item);
          return (
            <RecordRow
              key={item.qualificationId}
              title={item.title ?? readableCode(item.kind)}
              context={`${readableCode(item.kind)} · ${item.issuer}${item.identifier ? ` · ${item.identifier}` : ''}`}
              detail={[
                item.validTo
                  ? `Valid ${formatDate(item.validFrom)} to ${formatDate(item.validTo)}`
                  : `Valid from ${formatDate(item.validFrom)}`,
                item.verifiedByName ? `Verified by ${item.verifiedByName}` : '',
                item.revocationReason
                  ? `Revoked: ${item.revocationReason}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              status={
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              }
            >
              {details.canRecordQualifications && item.state === 'pending' ? (
                <OperationForm
                  compact
                  fields={[]}
                  draftKey={`verify:${item.qualificationId}`}
                  submitLabel="Verify"
                  successLabel="Professional record verified."
                  refresh={[refresh]}
                  onSubmit={() =>
                    decide(item.qualificationId, { decision: 'verify' })
                  }
                />
              ) : null}
              {details.canRecordQualifications &&
              (item.state === 'pending' || item.state === 'verified') ? (
                <OperationForm
                  compact
                  fields={[
                    {
                      name: 'reason',
                      label: 'Reason to revoke',
                      required: true,
                    },
                  ]}
                  draftKey={`revoke:${item.qualificationId}`}
                  submitTone="danger"
                  submitLabel="Revoke"
                  successLabel="Professional record revoked."
                  refresh={[refresh]}
                  onSubmit={(values) =>
                    decide(item.qualificationId, {
                      decision: 'revoke',
                      reason: formText(values['reason']).trim(),
                    })
                  }
                />
              ) : null}
            </RecordRow>
          );
        })}
      </RecordList>
      {details.canRecordQualifications ? (
        <OperationForm
          fields={[
            {
              name: 'kind',
              label: 'Kind',
              type: 'select',
              options: kinds.map((value) => ({
                value,
                label: readableCode(value),
              })),
              initialValue: 'clearance',
              required: true,
            },
            { name: 'title', label: 'Title', required: true },
            { name: 'issuer', label: 'Issued by', required: true },
            { name: 'identifier', label: 'Number or reference' },
            {
              name: 'validFrom',
              label: 'Valid from (local time)',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'validTo',
              label: 'Expires (optional, local time)',
              type: 'datetime-local',
            },
            {
              name: 'verified',
              label: 'I have checked the original document',
              type: 'checkbox',
            },
          ]}
          draftKey={`qualification:${personId}`}
          submitLabel="Add professional record"
          successLabel="Professional record added."
          refresh={[refresh]}
          onSubmit={async (values) => {
            const qualificationId = formText(values['idempotencyKey']);
            const identifier = formText(values['identifier']).trim();
            const validTo = formText(values['validTo']);
            return unwrap(
              await client.PUT(
                '/api/v1/organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}',
                {
                  headers: { ...headers, 'Idempotency-Key': qualificationId },
                  params: {
                    path: { organizationId, personId, qualificationId },
                  },
                  body: {
                    kind: formText(values['kind']) as QualificationKind,
                    title: formText(values['title']).trim(),
                    issuer: formText(values['issuer']).trim(),
                    identifier: identifier || null,
                    validFrom: localDateTimeInstant(
                      formText(values['validFrom']),
                    ),
                    validTo: validTo ? localDateTimeInstant(validTo) : null,
                    verified: values['verified'] === true,
                  },
                },
              ),
            );
          }}
        />
      ) : null}
    </Panel>
  );
}
