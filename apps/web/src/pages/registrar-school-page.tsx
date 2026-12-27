import { Panel } from '@becomuna/brentwood';
import { RegistrarDashboardPage as RegistrarDashboardView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { PersonRecordLinks } from '../components/person-record-links.js';
import {
  CourseChangeReviewPanel,
  CredentialReleasePanel,
  DiplomaPanel,
  HealthReviewPanel,
  RecordsTransferPanel,
  WebsiteInquiryPanel,
} from '../components/registrar-school-panels.js';
import { unwrap } from '../lib/api.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { queryView } from '../lib/page-state.js';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import {
  usePersonNames,
  usePersonPageOrganization,
} from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type AcademicStudent =
  paths['/api/v1/academic-students']['get']['responses'][200]['content']['application/json']['items'][number];

const panels = {
  'course-changes': {
    title: 'Course changes',
    Content: CourseChangeReviewPanel,
  },
  'records-transfer': {
    title: 'Records transfer',
    Content: RecordsTransferPanel,
  },
  credentials: {
    title: 'Credential delivery',
    Content: CredentialReleasePanel,
  },
  health: { title: 'Health review', Content: HealthReviewPanel },
  diplomas: { title: 'Diplomas', Content: DiplomaPanel },
  inquiries: { title: 'Website inquiries', Content: WebsiteInquiryPanel },
};
type Kind = keyof typeof panels;

const schoolLinks = {
  fieldTripsHref: '/field-trips',
  enrichmentHref: '/discover?show=seasonal',
  schoolYearHref: '/registrar/school-year',
  courseChangesHref: '/registrar/course-changes',
  recordsTransferHref: '/registrar/records-transfer',
  credentialDeliveryHref: '/registrar/credential-delivery',
  healthReviewHref: '/registrar/health-review',
  diplomaHref: '/registrar/diplomas',
};

export function RegistrarSchoolPage({ kind }: { kind: Kind }) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const directoryOrganization = useDirectoryOrganization();
  const personPageOrganization = usePersonPageOrganization();
  const personNames = usePersonNames(directoryOrganization);
  const placements = useEnrollmentPlacements();
  const students = useSdkQuery(
    `${scopeKey}:registrar-school:academic-students`,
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
  const { title, Content } = panels[kind];

  return (
    <RegistrarDashboardView
      frameId="main-content"
      records={{
        links: {
          attendanceHref: '/attendance',
          servicesHref: '/student-services',
        },
        ...(!operationId ? { operationMissing: true } : {}),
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
        studentItems: (students.data?.items ?? []).map((item) => ({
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
        transcripts: { kind: 'ready' },
        transcriptItems: [],
        issuance: { availability: 'unavailable' },
        ...schoolLinks,
        schoolOperations: (
          <Panel title={title}>
            {operationId ? (
              <Content operationId={operationId} />
            ) : (
              <p>Select an operation workspace first.</p>
            )}
          </Panel>
        ),
      }}
    />
  );
}

export function RegistrarCourseChangesPage() {
  return <RegistrarSchoolPage kind="course-changes" />;
}
export function RegistrarRecordsTransferPage() {
  return <RegistrarSchoolPage kind="records-transfer" />;
}
export function RegistrarCredentialDeliveryPage() {
  return <RegistrarSchoolPage kind="credentials" />;
}
export function RegistrarHealthReviewPage() {
  return <RegistrarSchoolPage kind="health" />;
}
export function RegistrarDiplomasPage() {
  return <RegistrarSchoolPage kind="diplomas" />;
}
export function RegistrarInquiriesPage() {
  return <RegistrarSchoolPage kind="inquiries" />;
}
