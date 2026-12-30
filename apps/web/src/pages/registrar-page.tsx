import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useAcademicTermOptions } from '../lib/academic-terms.js';
import { formatDateTime } from '../lib/format.js';
import { Panel, Stack } from '@becomuna/brentwood';
import {
  type AdministrationFormState,
  RegistrarDashboardPage as RegistrarDashboardView,
  type RegistrarCommandDrafts,
  type RegistrarIssuanceAvailability,
} from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PersonRecordLinks } from '../components/person-record-links.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import {
  deploymentRecordLink,
  matchingLearner,
} from '../lib/person-record-links.js';
import {
  AcademicTranscriptRecord,
  type AcademicTranscript,
} from '../components/academic-transcript-record.js';
import { StaffLearnerRequests } from '../components/learner-requests.js';
import { ReportCardAdministration } from '../components/report-card-administration.js';
import {
  GraduatesAwaitingDiploma,
  StudentRecordRequests,
} from '../components/student-record-requests.js';
import {
  listPicker,
  personPicker,
  requiredErrors,
} from '../components/form-pickers.js';
import { choicePicker } from '../components/record-choice.js';
import { TranscriptIssuanceForm } from '../components/transcript-issuance-form.js';
import { useAdministrationForm } from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { returnedSupersededTranscripts } from '../lib/learner-records.js';
import {
  usePersonNames,
  usePersonPageOrganization,
} from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type Drafts = RegistrarCommandDrafts;

/** A trimmed optional value, sent only when given. */
function optional<K extends string>(key: K, value: string) {
  const text = value.trim();
  return (text ? { [key]: text } : {}) as Partial<Record<K, string>>;
}

type AcademicStudent =
  paths['/api/v1/academic-students']['get']['responses'][200]['content']['application/json']['items'][number];

export function RegistrarPage() {
  const directoryOrganization = useDirectoryOrganization();
  const personPageOrganization = usePersonPageOrganization();
  const personNames = usePersonNames(directoryOrganization);
  const { client, headers, scopeKey, operationId, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId || '';
  const [searchParams] = useSearchParams();
  const learnerId = searchParams.get('learnerId');
  const placements = useEnrollmentPlacements();
  const students = useSdkQuery(
    `${scopeKey}:registrar:academic-students`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return iterateCollection<AcademicStudent>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/academic-students', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
    },
  );
  const transcripts = useAcademicTranscripts(operationId, 99);

  const superseded = useMemo(
    () => returnedSupersededTranscripts(transcripts.data?.items ?? []),
    [transcripts.data],
  );

  const years = useSdkQuery(
    `${scopeKey}:academic-year-studio:${operationId || 'none'}`,
    async (signal) =>
      operationId
        ? unwrap(
            await client.GET('/api/v1/academic-year-studio', {
              headers,
              signal,
              params: { query: { operationId } },
            }),
          ).items
        : [],
  );
  const terms = useAcademicTermOptions(operationId);
  const createStudent = useAdministrationForm<Drafts['createStudent']>({
    initial: { personId: '', studentNumber: '' },
    validate: (draft) => requiredErrors(draft, ['personId', 'studentNumber']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/academic-students', {
          headers,
          body: {
            operationId,
            personId: draft.personId.trim(),
            studentNumber: draft.studentNumber.trim(),
            idempotencyKey,
          },
        }),
      ),
    refresh: [students.refetch],
  });
  const placeStudent = useAdministrationForm<Drafts['placeStudent']>({
    initial: {
      studentRecordId: '',
      enrollmentId: '',
      academicYearId: '',
      gradeLevel: '',
      validFrom: '',
      validTo: '',
    },
    validate: (draft) =>
      requiredErrors(draft, [
        'studentRecordId',
        'enrollmentId',
        'academicYearId',
        'gradeLevel',
        'validFrom',
      ]),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/academic-placements', {
          headers,
          body: {
            studentRecordId: draft.studentRecordId.trim(),
            enrollmentId: draft.enrollmentId.trim(),
            academicYearId: draft.academicYearId.trim(),
            gradeLevel: draft.gradeLevel.trim(),
            validFrom: draft.validFrom.trim(),
            ...optional('validTo', draft.validTo),
            idempotencyKey,
          },
        }),
      ),
  });
  const adoptGrade = useAdministrationForm<Drafts['adoptGrade']>({
    initial: {
      studentRecordId: '',
      outcomeId: '',
      termId: '',
      priorGradeId: '',
    },
    validate: (draft) =>
      requiredErrors(draft, ['studentRecordId', 'outcomeId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/official-academic-grades', {
          headers,
          body: {
            studentRecordId: draft.studentRecordId.trim(),
            outcomeId: draft.outcomeId.trim(),
            ...optional('termId', draft.termId),
            ...optional('priorGradeId', draft.priorGradeId),
            idempotencyKey,
          },
        }),
      ),
  });
  const awardCredit = useAdministrationForm<Drafts['awardCredit']>({
    initial: { officialGradeId: '', credits: '', subject: '' },
    validate: (draft) =>
      requiredErrors(draft, ['officialGradeId', 'credits', 'subject']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/academic-credit-awards', {
          headers,
          body: {
            officialGradeId: draft.officialGradeId.trim(),
            credits: draft.credits.trim(),
            subject: draft.subject.trim(),
            idempotencyKey,
          },
        }),
      ),
  });
  const [decision, setDecision] = useState<{
    eligible: boolean;
    fulfilled: number;
    required: number;
  }>();
  const checkEligibility = useAdministrationForm<Drafts['checkEligibility']>({
    initial: { studentRecordId: '', requirementId: '' },
    accepted: 'Eligibility read complete.',
    validate: (draft) =>
      requiredErrors(draft, ['studentRecordId', 'requirementId']),
    submit: async (draft) =>
      unwrap(
        await client.GET('/api/v1/graduation-eligibility', {
          headers,
          params: {
            query: {
              studentRecordId: draft.studentRecordId.trim(),
              requirementId: draft.requirementId.trim(),
            },
          },
        }),
      ),
    onAccepted: (result) => {
      const eligibility = result as {
        eligible: boolean;
        requiredCount: number;
        fulfilledCount: number;
      };
      setDecision({
        eligible: eligibility.eligible,
        fulfilled: eligibility.fulfilledCount,
        required: eligibility.requiredCount,
      });
    },
  });
  const recordGraduation = useAdministrationForm<Drafts['recordGraduation']>({
    initial: {
      studentRecordId: '',
      requirementId: '',
      decision: '',
      priorDecisionId: '',
    },
    validate: (draft) => ({
      ...requiredErrors(draft, [
        'studentRecordId',
        'requirementId',
        'decision',
      ]),
      ...(draft.decision &&
      !['approved', 'denied', 'deferred'].includes(draft.decision)
        ? { decision: 'Select an available option.' }
        : {}),
    }),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/graduation-decisions', {
          headers,
          body: {
            studentRecordId: draft.studentRecordId.trim(),
            requirementId: draft.requirementId.trim(),
            decision: draft.decision as 'approved' | 'denied' | 'deferred',
            ...optional('priorDecisionId', draft.priorDecisionId),
            idempotencyKey,
          },
        }),
      ),
  });

  const issuance: RegistrarIssuanceAvailability =
    students.data?.complete === false || transcripts.data?.complete === false
      ? 'incomplete'
      : (students.loading && !students.data) ||
          (transcripts.loading && !transcripts.data)
        ? 'loading'
        : students.error || transcripts.error
          ? 'error'
          : operationId && students.data && transcripts.data
            ? 'ready'
            : 'unavailable';

  /** Students by name and number, or the one the page is filtered to. */
  const studentOptions = (students.data?.items ?? [])
    .filter((item) => !learnerId || item.personId === learnerId)
    .map((item) => ({
      value: item.id,
      label: `${personLabel(personNames, item.personId)}, ${item.studentNumber}`,
    }));
  /** Another student's records do not carry over to the newly chosen one. */
  const studentPicker = <D extends { studentRecordId: string }>(
    form: AdministrationFormState<D>,
    dependents: readonly (keyof D)[] = [],
  ) =>
    listPicker<{ studentRecordId: string }>(
      {
        ...form,
        onDraftChange: (draft: { studentRecordId: string }) =>
          form.onDraftChange({
            ...(draft as D),
            ...Object.fromEntries(dependents.map((key) => [key, ''])),
          }),
      },
      'studentRecordId',
      studentOptions,
      'Create the academic student first',
    );

  return (
    <RegistrarDashboardView
      frameId="main-content"
      records={{
        links: {
          attendanceHref: learnerId
            ? `/attendance?learnerId=${encodeURIComponent(learnerId)}`
            : '/attendance',
          servicesHref: '/student-services',
        },
        ...(!operationId ? { operationMissing: true } : {}),
        ...(learnerId ? { learnerFilter: { clearHref: '/registrar' } } : {}),
        placements: queryView(placements, 'Loading placements.'),
        placementItems: (placements.data?.items ?? []).map((item) => ({
          id: item.classEnrollmentId,
          classPlacement: {
            label: item.classId,
            href: recordPath({ kind: 'class', classId: item.classId }),
          },
          deployment: {
            label: item.deploymentId,
            href: deploymentRecordLink(item.deploymentId).href,
          },
          enrollment: item.enrollmentId,
          state: item.state,
          mode: item.creditMode,
        })),
        placementsIncomplete: !!placements.data && !placements.data.complete,
        onRetryPlacements: () => void placements.refetch(),
        students: queryView(students, 'Loading academic students.'),
        studentItems: (students.data?.items ?? [])
          .filter((item) => !learnerId || item.personId === learnerId)
          .map((item) => ({
            id: item.id,
            studentNumber: item.studentNumber,
            person: personLabel(personNames, item.personId),
            records: (
              <PersonRecordLinks
                personId={item.personId}
                organizationId={personPageOrganization(item.personId)}
                label={`Records for student ${item.studentNumber}`}
              />
            ),
            status: item.status,
          })),
        onRetryStudents: () => void students.refetch(),
        fieldTripsHref: '/field-trips',
        enrichmentHref: '/discover?show=seasonal',
        schoolYearHref: '/registrar/school-year',
        schoolOperations: learnerId ? (
          <StudentRecordRequests
            learnerId={learnerId}
            studentRecordIds={(students.data?.items ?? [])
              .filter((item) => item.personId === learnerId)
              .map((item) => item.id)}
          />
        ) : (
          <Stack>
            <GraduatesAwaitingDiploma students={students.data?.items ?? []} />
            {operationId ? (
              <Panel
                title="Corrections asked for"
                description="Learners and families who say a record is wrong. Correct the record first, then answer."
              >
                <StaffLearnerRequests operationId={operationId} />
              </Panel>
            ) : null}
          </Stack>
        ),
        reportCards: (
          <ReportCardAdministration
            key={scopeKey}
            operationId={operationId}
            organizationId={organizationId}
          />
        ),
        transcripts: queryView(transcripts, 'Loading issued transcripts.'),
        transcriptItems: matchingLearner(
          transcripts.data?.items ?? [],
          learnerId,
        ).map((item: AcademicTranscript) => ({
          id: item.id,
          issued: item.issuedAt ? formatDateTime(item.issuedAt) : 'Pending',
          student: item.snapshot.student_number,
          supersedes: item.supersedesId || 'Initial issuance',
          snapshot: (
            <AcademicTranscriptRecord
              transcript={item}
              superseded={superseded.has(item.id)}
            />
          ),
        })),
        onRetryTranscripts: () => void transcripts.refetch(),
        issuance: {
          availability: issuance,
          ...(issuance === 'ready' && students.data && transcripts.data
            ? {
                form: (
                  <TranscriptIssuanceForm
                    key={scopeKey}
                    students={students.data.items}
                    transcripts={transcripts.data.items}
                    refreshing={students.loading || transcripts.loading}
                    onIssue={async (values) =>
                      unwrap(
                        await client.POST('/api/v1/academic-transcripts', {
                          headers,
                          body: { operationId, ...values },
                        }),
                      )
                    }
                    refresh={[transcripts.refetch]}
                  />
                ),
              }
            : {}),
        },
        forms: {
          createStudent: {
            ...createStudent,
            controls: {
              personId: personPicker(
                createStudent,
                'personId',
                organizationId,
                {
                  required: true,
                },
              ),
            },
          },
          placeStudent: {
            ...placeStudent,
            controls: {
              studentRecordId: studentPicker(placeStudent, ['enrollmentId']),
              enrollmentId: choicePicker(
                placeStudent,
                'enrollmentId',
                organizationId,
                'program_enrollment',
                {
                  required: true,
                  relatedId: students.data?.items.find(
                    (item) => item.id === placeStudent.draft.studentRecordId,
                  )?.personId,
                  waitsFor: 'the student',
                },
              ),
              academicYearId: listPicker(
                placeStudent,
                'academicYearId',
                (years.data ?? []).map((year) => ({
                  value: year.id,
                  label: year.name,
                })),
                'Set up a school year first',
              ),
            },
          },
          adoptGrade: {
            ...adoptGrade,
            controls: {
              studentRecordId: studentPicker(adoptGrade, [
                'outcomeId',
                'priorGradeId',
              ]),
              outcomeId: choicePicker(
                adoptGrade,
                'outcomeId',
                organizationId,
                'class_grade',
                {
                  required: true,
                  relatedId: adoptGrade.draft.studentRecordId,
                  waitsFor: 'the student',
                },
              ),
              termId: listPicker(
                adoptGrade,
                'termId',
                terms.data ?? [],
                'Set up a term first',
                false,
              ),
              priorGradeId: choicePicker(
                adoptGrade,
                'priorGradeId',
                organizationId,
                'official_grade',
                {
                  relatedId: adoptGrade.draft.studentRecordId,
                  waitsFor: 'the student',
                },
              ),
            },
          },
          awardCredit: {
            ...awardCredit,
            controls: {
              officialGradeId: choicePicker(
                awardCredit,
                'officialGradeId',
                organizationId,
                'official_grade',
                { required: true },
              ),
            },
          },
          checkEligibility: {
            ...checkEligibility,
            controls: {
              studentRecordId: studentPicker(checkEligibility),
              requirementId: choicePicker(
                checkEligibility,
                'requirementId',
                organizationId,
                'graduation_requirement',
                { required: true },
              ),
            },
            ...(decision ? { decision } : {}),
          },
          recordGraduation: {
            ...recordGraduation,
            controls: {
              studentRecordId: studentPicker(recordGraduation, [
                'priorDecisionId',
              ]),
              requirementId: choicePicker(
                recordGraduation,
                'requirementId',
                organizationId,
                'graduation_requirement',
                { required: true },
              ),
              priorDecisionId: choicePicker(
                recordGraduation,
                'priorDecisionId',
                organizationId,
                'graduation_decision',
                {
                  relatedId: recordGraduation.draft.studentRecordId,
                  waitsFor: 'the student',
                },
              ),
            },
          },
        },
      }}
    />
  );
}
