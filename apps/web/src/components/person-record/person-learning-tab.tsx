import {
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import {
  readableCode,
  stateTone,
  type PersonClassEnrollment,
  type PersonDetails,
  type PersonRecord,
} from '../../lib/person-record.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { RecordLinks } from '../person-record-links.js';
import { PersonGradebookSharing } from './person-gradebook-sharing.js';
import { recordField } from '../record-selectors.js';
import { recordLink, recordPath } from '../../lib/record-routes.js';
import { admissionStatus } from '../../lib/admission-workflow.js';

function period(from: string | null, to: string | null) {
  const start = formatDate(from, { empty: 'Unscheduled' });
  return to ? `${start} to ${formatDate(to)}` : `From ${start}`;
}

/**
 * Student 360: admissions and program enrollment, class placements and
 * schedules, academic standing, and the learner's attendance, grade and
 * credential records, each opened where the canonical record already lives.
 */
export function PersonLearningTab({
  record,
  details,
  refresh,
}: {
  record: PersonRecord;
  details: PersonDetails | undefined;
  refresh: () => Promise<void>;
}) {
  const personId = encodeURIComponent(record.personId);
  const name = `${record.givenName} ${record.familyName}`;
  // Enrollment managers read admissions; the class commands enforce the rest.
  const managesEnrollment =
    record.canManage || (details !== undefined && details.admissions !== null);
  return (
    <>
      {details ? <LearnerSafety name={name} details={details} /> : null}
      <Panel
        title="Learning records"
        description="Attendance, grades and issued records open filtered to this learner."
      >
        <RecordLinks
          label={`Learning records for ${name}`}
          links={[
            { href: `/attendance?learnerId=${personId}`, label: 'Attendance' },
            {
              href: `/registrar?learnerId=${personId}`,
              label: 'Grades, transcripts and academic records',
            },
          ]}
        />
        <Button asChild variant="outline">
          <Link to={`/enrollments?personId=${personId}`}>
            Admit or enroll {record.givenName}
          </Link>
        </Button>
      </Panel>
      <Panel
        title="Programs"
        description="Program enrollments, including the admission offer each came from, with their requirements and history."
      >
        <RecordList
          label={`Program enrollments for ${name}`}
          presentation="plain"
          empty="Not enrolled in a program you can see."
        >
          {record.programEnrollments.map((item) => (
            <RecordRow
              key={item.enrollmentId}
              title={item.deploymentName}
              href={recordPath({
                kind: 'deployment',
                deploymentId: item.deploymentId,
              })}
              context={item.admissionOfferId ? 'Admitted' : 'Direct enrollment'}
              detail={period(item.startsAt, item.endsAt)}
              status={
                <StatusBadge tone={stateTone(item.state)}>
                  {readableCode(item.state)}
                </StatusBadge>
              }
            >
              <RecordLinks
                label={`${item.deploymentName} records for ${name}`}
                links={[
                  recordLink({
                    kind: 'program-enrollment',
                    organizationId: record.organizationId,
                    personId: record.personId,
                    enrollmentId: item.enrollmentId,
                  }),
                ]}
              />
            </RecordRow>
          ))}
        </RecordList>
      </Panel>
      <Panel
        title="Classes"
        description="Each class opens its record and schedule."
      >
        <RecordList
          label={`Class placements for ${name}`}
          presentation="plain"
          empty="Not placed in a class you can see."
        >
          {record.classEnrollments.map((item) => (
            <RecordRow
              key={item.classEnrollmentId}
              title={item.classTitle}
              href={recordPath({ kind: 'class', classId: item.classId })}
              context={`${readableCode(item.creditMode)} · ${readableCode(item.deliveryMode)}`}
              detail={`Class runs ${period(item.classStartsAt, item.classEndsAt)} · Placed ${formatDate(item.startsAt)}`}
              status={
                <StatusBadge tone={stateTone(item.state)}>
                  {readableCode(item.state)}
                </StatusBadge>
              }
            >
              {managesEnrollment && item.state === 'active' ? (
                <ClassPlacementActions
                  organizationId={record.organizationId}
                  item={item}
                  refresh={refresh}
                />
              ) : null}
              <RecordLinks
                label={`Records for ${name} in ${item.classTitle}`}
                links={[
                  {
                    href: recordPath({ kind: 'class', classId: item.classId }),
                    label: 'Roster and schedule',
                  },
                  {
                    href: `/teaching/classes/${encodeURIComponent(item.classId)}/support/${personId}`,
                    label: 'Support and safety',
                  },
                ]}
              />
            </RecordRow>
          ))}
        </RecordList>
      </Panel>
      {record.canManage ? <PersonGradebookSharing record={record} /> : null}
      {record.academicRecords.length ? (
        <Panel title="Academic standing">
          <RecordList
            label={`Academic student records for ${name}`}
            presentation="plain"
          >
            {record.academicRecords.map((item) => (
              <RecordRow
                key={item.academicStudentId}
                title={`Student number ${item.studentNumber}`}
                href={`/registrar?learnerId=${personId}`}
                detail={`Opened ${formatDate(item.createdAt)}`}
                status={
                  <StatusBadge tone={stateTone(item.status)}>
                    {readableCode(item.status)}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
      {details ? <LearnerAccounts name={name} details={details} /> : null}
    </>
  );
}

/**
 * Withdraw from or transfer out of one active class placement. Completion is
 * recorded by the class's completion policy, from the registrar.
 */
function ClassPlacementActions({
  organizationId,
  item,
  refresh,
}: {
  organizationId: string;
  item: PersonClassEnrollment;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const path = { classEnrollmentId: item.classEnrollmentId };
  return (
    <>
      <OperationForm
        compact
        fields={[
          recordField(
            {
              name: 'targetClassId',
              label: 'Transfer to class',
              required: true,
            },
            organizationId,
            'class',
          ),
        ]}
        draftKey={`transfer:${item.classEnrollmentId}`}
        submitLabel="Transfer placement"
        successLabel="Placement transferred."
        refresh={[refresh]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
              {
                headers,
                params: { path },
                body: {
                  targetClassId: formText(values['targetClassId']),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          )
        }
      />
      <OperationForm
        compact
        fields={[]}
        draftKey={`withdraw:${item.classEnrollmentId}`}
        submitTone="danger"
        submitLabel={`Withdraw from ${item.classTitle}`}
        successLabel="Withdrawn from the class."
        refresh={[refresh]}
        onSubmit={async () =>
          unwrap(
            await client.POST(
              '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
              { headers, params: { path } },
            ),
          )
        }
      />
    </>
  );
}

const ageLabels: Record<string, string> = {
  adult_only: 'Adults only',
  minor_only: 'Minors only',
  all_ages: 'All ages',
};

/**
 * Age designation and pickup safety. Release collectors and custody holds are
 * shown only to people who may read custody status.
 */
function LearnerSafety({
  name,
  details,
}: {
  name: string;
  details: PersonDetails;
}) {
  const showsSafety =
    details.classAge.length > 0 ||
    details.collectors !== null ||
    details.adult !== null;
  if (!showsSafety) return null;
  const pickupRequired = details.classAge.some(
    (item) => item.authorizedPickupRequired === true,
  );
  return (
    <Panel
      title="Safety and release"
      description="Age designation from the recorded birth date, each class's age policy, and who may collect this learner."
    >
      {details.custodyHold ? (
        <Notice tone="danger">
          A custody hold is in effect. Release only as the hold directs.
        </Notice>
      ) : null}
      <p>
        {details.adult === null
          ? 'No birth date is recorded, so the age designation is unknown.'
          : details.adult
            ? `${name} is an adult. Guardian authority and release collection do not apply unless a program policy grants them.`
            : `${name} is a minor.`}
      </p>
      {details.classAge.length ? (
        <RecordList
          label={`Class age policies for ${name}`}
          presentation="plain"
        >
          {details.classAge.map((item) => (
            <RecordRow
              key={item.classId}
              title={item.title}
              href={recordPath({ kind: 'class', classId: item.classId })}
              context={
                item.ageClassification
                  ? (ageLabels[item.ageClassification] ??
                    readableCode(item.ageClassification))
                  : 'No age designation'
              }
              detail={
                item.authorizedPickupRequired
                  ? 'Release only to a verified collector'
                  : 'No pickup verification required'
              }
            />
          ))}
        </RecordList>
      ) : null}
      {details.collectors !== null && details.adult !== true ? (
        <RecordList
          label={`Verified release collectors for ${name}`}
          presentation="plain"
          empty={
            pickupRequired
              ? 'No verified collector. This learner cannot be released from a class that requires pickup verification.'
              : 'No verified release collector.'
          }
        >
          {details.collectors.map((item) => (
            <RecordRow
              key={item.authorizationId}
              title={`${item.givenName} ${item.familyName}`}
              context="Verified collector"
              detail={
                item.validTo
                  ? `Until ${formatDate(item.validTo)}`
                  : `Since ${formatDate(item.validFrom)}`
              }
            />
          ))}
        </RecordList>
      ) : null}
    </Panel>
  );
}

function money(amount: string, currency: string) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(value);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** Admissions, purchases, invoices and issued credentials, where readable. */
function LearnerAccounts({
  name,
  details,
}: {
  name: string;
  details: PersonDetails;
}) {
  return (
    <>
      {details.admissions !== null ? (
        <Panel
          title="Admissions"
          description="Applications, decisions and offers in this organization."
        >
          <RecordList
            label={`Admissions for ${name}`}
            presentation="plain"
            empty="No applications."
          >
            {details.admissions.map((item) => (
              <RecordRow
                key={item.applicationId}
                title={item.deploymentName}
                href={recordPath({
                  kind: 'deployment',
                  deploymentId: item.deploymentId,
                })}
                context={
                  item.decision
                    ? `Decision: ${readableCode(item.decision)}`
                    : 'No decision yet'
                }
                detail={[
                  item.submittedAt
                    ? `Submitted ${formatDate(item.submittedAt)}`
                    : 'Not submitted',
                  item.offerState
                    ? `Offer ${readableCode(item.offerState).toLowerCase()}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                status={
                  <StatusBadge tone={admissionStatus(item.state).tone}>
                    {readableCode(item.state)}
                  </StatusBadge>
                }
                actions={
                  <Button asChild variant="secondary">
                    <Link
                      to={`/enrollments?application=${encodeURIComponent(item.applicationId)}`}
                    >
                      Review application
                    </Link>
                  </Button>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
      {details.purchases !== null || details.invoices !== null ? (
        <Panel
          title="Purchases and invoices"
          description="Orders this person placed or benefits from, and invoices addressed to them."
        >
          <RecordList
            label={`Purchases for ${name}`}
            presentation="plain"
            empty="No purchases."
          >
            {(details.purchases ?? []).map((item) => (
              <RecordRow
                key={item.purchaseOrderId}
                title={money(item.total, item.currency)}
                lead={formatDate(item.createdAt)}
                context={item.buyer ? 'Purchased' : 'Beneficiary'}
                status={
                  <StatusBadge tone={stateTone(item.state)}>
                    {readableCode(item.state)}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
          <RecordList
            label={`Invoices for ${name}`}
            presentation="plain"
            empty="No invoices."
          >
            {(details.invoices ?? []).map((item) => (
              <RecordRow
                key={item.invoiceId}
                title={`Invoice ${money(item.total, item.currency)}`}
                lead={formatDate(item.issuedAt, { empty: 'Not issued' })}
                detail={`Paid ${money(item.paid, item.currency)}`}
                status={
                  <StatusBadge tone={stateTone(item.state)}>
                    {readableCode(item.state)}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
      {details.credentials !== null ? (
        <Panel
          title="Credentials"
          description="Credentials this organization issued to the learner."
        >
          <RecordList
            label={`Credentials for ${name}`}
            presentation="plain"
            empty="No credentials issued."
          >
            {details.credentials.map((item) => (
              <RecordRow
                key={item.issuanceId}
                title={item.title}
                lead={formatDate(item.issuedAt)}
                detail={
                  item.revokedAt
                    ? `Revoked ${formatDate(item.revokedAt)}`
                    : item.expiresAt
                      ? `Expires ${formatDate(item.expiresAt)}`
                      : `Verification code ${item.verificationCode}`
                }
                status={
                  <StatusBadge tone={item.revokedAt ? 'neutral' : 'success'}>
                    {item.revokedAt ? 'Revoked' : 'Issued'}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
    </>
  );
}
