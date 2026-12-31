import { LearningWorkspace } from './components/learning-workspace.js';
import { NotificationOpen } from './components/notification-open.js';
import type {
  OrganizationSection,
  OrganizationView,
} from './lib/organization-sections.js';
import { useSdkQuery } from './lib/query.js';
import { Notice, PageFrame, Panel, QueryState } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
  useParams,
} from 'react-router-dom';
import {
  iterateCollection,
  decodeUuidPathParam,
  hasWorkspaceExperience,
  type WorkspaceExperience,
} from '@becomuna/sdk';
import { navigationContext, workspaceRoles } from './navigation-model.js';
import { marketplaceAccess, publisherHubPath } from './lib/publisher-hub.js';
import { useSession } from './lib/session.js';
import type { ActivityRoutePattern } from './lib/activity-route-policy.js';
import { organizationView } from './lib/my-people-presentation.js';
import { useScopedSdk } from './lib/use-scoped-sdk.js';
import { unwrap } from './lib/api.js';
import { OperationForm, formText } from './components/operation-form.js';
import { SiteAddressPage } from './components/site-address.js';
import { NotFoundPage } from './pages/not-found-page.js';
import { isPersonalContext } from './lib/personal-context.js';
import {
  CalendarPage,
  DashboardPage,
  IntelligencePage,
  ReportCenterPage,
  StandardReportPage,
  LaunchEntryPage,
  LaunchStudioPage,
  LaunchWorkspacePage,
  CampaignDetailPage,
  WebsiteBrandPage,
  WebsiteTemplatesPage,
  ProfessionalServicesPage,
  OrganizationInvoicePage,
  AttendancePage,
  LearningHoursPage,
  AssessmentScoringPage,
  ClassDetailPage,
  StudyGroupGuardianPage,
  ClassWorkspacePage,
  ClassesPage,
  ConferencesPage,
  CurriculumPage,
  DeploymentDetailPage,
  DiscoveryPage,
  DiscoveryDetailPage,
  OfferingPricesPage,
  MyPurchaseReceiptPage,
  PurchaseReturnPage,
  EnrollmentsPage,
  FacilitatorSessionPage,
  FamilyPage,
  MyPeoplePage,
  InstitutionalPeoplePage,
  PersonRecordPage,
  SiteSettingsPage,
  MyLearningPage,
  ClassroomConnectPage,
  ReportCardsPage,
  DeploymentCredentialAdministrationPage,
  ClassCredentialAdministrationPage,
  CredentialWalletPage,
  LearnerRecordsPage,
  SurveyInvitationPage,
  ProgramInvitationPage,
  LearnerWorkPage,
  FamilyClassGradesPage,
  InternalMessagesPage,
  NotificationsPage,
  ClassAnnouncementsPage,
  OrganizationAlertPage,
  OrganizationPage,
  OrganizationsPage,
  SiteNewPage,
  OperationsPage,
  PublicDocumentPage,
  OverviewPage,
  PlatformAccountsPage,
  AskPage,
  AskSettingsPage,
  LaunchApprovalsPage,
  RegistrationPage,
  RegistrarPage,
  StaffClassWorkspacePage,
  StudentServicesPage,
  SafeguardingWorkspacePage,
  PersonalStudentCarePage,
  StaffStudentCarePage,
  TeachingDashboardPage,
  DocumentsPage,
  WorkQueuePage,
  PersonalCalendarEventPage,
  OrganizationEventPage,
  ProfessionalProfilePage,
  AccountSettingsPage,
  MarketplacePage,
  MarketplaceListingPage,
  ProgramRecordPage,
  NewProgramStudioPage,
  ProgramStudioPage,
  CurriculumCollectionPage,
  CurriculumRecordPage,
  FieldTripsPage,
  SchoolYearSetupPage,
  FamilyHomePage,
  AccountStartPage,
  FamilyStartPage,
  LearnerHomePage,
  LearningCourseChangesPage,
  RegistrarHomePage,
  SiteLeaderHomePage,
  LearnerFieldTripsPage,
} from './route-pages.js';
import { recordPath } from './lib/record-routes.js';

function RoleInvitationPage() {
  const { client, session, reload, scopeKey } = useScopedSdk();
  const pending = useSdkQuery(scopeKey + ':pending-roles', async (signal) => {
    if (!isPersonalContext(session)) return null;
    return iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/role-invitations', {
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    );
  });
  const accept = async (assignmentId: string) =>
    unwrap(
      await client.POST('/api/v1/role-assignments/{assignmentId}/acceptance', {
        params: { path: { assignmentId } },
      }),
    );
  const afterAcceptance = async () => {
    await pending.refetch();
    await reload();
    await navigate('/', { replace: true });
  };
  const navigate = useNavigate();

  if (!isPersonalContext(session)) {
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <h1 tabIndex={-1}>Accept role invitation</h1>
        <Notice tone="attention">
          Switch to your own account context before accepting an invitation.
        </Notice>
      </PageFrame>
    );
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <h1 tabIndex={-1}>Accept role invitation</h1>
      <QueryState
        loading={pending.loading ? 'Reading your invitations.' : undefined}
        error={
          pending.error instanceof Error ? pending.error.message : undefined
        }
        onRetry={() => void pending.refetch()}
      >
        {pending.data?.items.map((invitation) => (
          <Panel
            key={invitation.assignmentId}
            title={invitation.organizationName}
          >
            <p>
              {invitation.roleName} · {invitation.scopeKind}{' '}
              {invitation.scopeKind === 'organization'
                ? null
                : invitation.scopeId}
            </p>
            <OperationForm
              compact
              fields={[]}
              draftKey={invitation.assignmentId}
              submitLabel={
                'Accept ' +
                invitation.roleName +
                ' at ' +
                invitation.organizationName
              }
              onSubmit={() => accept(invitation.assignmentId)}
              onSuccess={afterAcceptance}
              successLabel="Role accepted."
            />
          </Panel>
        ))}
        {pending.data?.complete && !pending.data.items.length ? (
          <p>No pending role invitations.</p>
        ) : null}
        {pending.data?.complete === false ? (
          <Notice tone="attention">
            Additional invitations may exist. You can enter a reference below.
          </Notice>
        ) : null}
      </QueryState>
      <p>
        Enter the assignment reference supplied by your authorized
        administrator. Accepting an invitation does not create a new role or
        grant.
      </p>
      <OperationForm
        compact
        fields={[
          {
            name: 'assignmentId',
            label: 'Assignment reference',
            required: true,
          },
        ]}
        submitLabel="Accept assigned role"
        successLabel="Role accepted."
        onSubmit={async (values) => {
          const assignmentId = decodeUuidPathParam(
            formText(values['assignmentId']).trim(),
          );
          if (!assignmentId) {
            throw new Error('Enter a valid assignment reference.');
          }
          return accept(assignmentId);
        }}
        onSuccess={afterAcceptance}
      />
    </PageFrame>
  );
}

function UnavailableWorkspace() {
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <h1 tabIndex={-1}>Workspace unavailable</h1>
      <Notice tone="info">
        Switch to an authorized account context to open this workspace.
      </Notice>
    </PageFrame>
  );
}

/** The same unavailable page for a screen one permission opens. */
function PermittedRoute({
  capability,
  children,
}: {
  capability: string;
  children: ReactNode;
}) {
  const { session } = useSession();
  return session?.workspace.capabilities.includes(capability) ? (
    <>{children}</>
  ) : (
    <UnavailableWorkspace />
  );
}

export function RoleWorkspaceRoute({
  kind,
  children,
}: {
  kind: Exclude<WorkspaceExperience, 'administrative'>;
  children: ReactNode;
}) {
  const { session } = useSession();
  const allowed = hasWorkspaceExperience(session?.workspace, kind);
  return allowed ? <>{children}</> : <UnavailableWorkspace />;
}

/** One Home at `/`; its content follows the role of the selected workspace. */
function DashboardRoute() {
  const { session } = useSession();
  const role = session && workspaceRoles(navigationContext(session))[0];
  switch (role) {
    case 'site-leader':
      return <SiteLeaderHomePage />;
    case 'registrar':
      return <RegistrarHomePage />;
    case 'teacher':
    case 'facilitator':
      return <TeachingDashboardPage />;
    case 'family':
      return <FamilyHomePage />;
    case 'learner':
      return <LearnerHomePage />;
    default:
      return <DashboardPage />;
  }
}

/** The queue is the person's own; nobody opens it for someone else. */
function WorkQueueRoute() {
  const { session } = useSession();
  return isPersonalContext(session) ? (
    <WorkQueuePage />
  ) : (
    <UnavailableWorkspace />
  );
}

/** The person's own documents; nobody opens the list for someone else. */
function DocumentsRoute() {
  const { session } = useSession();
  return isPersonalContext(session) ? (
    <DocumentsPage />
  ) : (
    <UnavailableWorkspace />
  );
}

/** An organization's people are a part of People; its filters and the form a
 * link names are kept. */
function OrganizationPeopleRedirect() {
  const { organizationId = '' } = useParams();
  const { search, hash } = useLocation();
  const next = new URLSearchParams(search);
  next.set('view', organizationView(organizationId));
  return (
    <Navigate
      to={{ pathname: '/people', search: `?${next.toString()}`, hash }}
      replace
    />
  );
}

/** The support caseload is a view of Student services; the learner and plan a
 * link names are kept. */
function SupportCaseloadRedirect() {
  const { search, hash } = useLocation();
  const next = new URLSearchParams(search);
  next.set('section', 'support');
  return (
    <Navigate
      to={{
        pathname: '/student-services',
        search: `?${next.toString()}`,
        hash,
      }}
      replace
    />
  );
}

/** The Marketplace is for those who may read the organization's curriculum
 * or finances. */
function MarketplaceRoute({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return session?.workspace.organizationId &&
    marketplaceAccess(session.workspace.capabilities).open ? (
    <>{children}</>
  ) : (
    <UnavailableWorkspace />
  );
}

/** Buying and selling are sections of the Marketplace, which shows the
 * selected organization; another organization's address must not open it. */
function MarketplaceRedirect({ to }: { to: string }) {
  const { organizationId = '' } = useParams();
  const { hash } = useLocation();
  const { session } = useSession();
  const { pathname, search } = new URL(to, window.location.origin);
  return session?.workspace.organizationId === organizationId ? (
    <Navigate to={{ pathname, search, hash }} replace />
  ) : (
    <UnavailableWorkspace />
  );
}

/** A page that became a section of the organization record. Filters a link
 * carries are kept; the record decides whether the section opens. */
function OrganizationSectionRedirect({
  section,
  view,
}: {
  section: OrganizationSection;
  view?: OrganizationView;
}) {
  const { organizationId = '' } = useParams();
  const { search, hash } = useLocation();
  const next = new URLSearchParams(search);
  next.delete('cursor');
  next.set('section', section);
  if (view) next.set('view', view);
  else next.delete('view');
  return (
    <Navigate
      to={{
        pathname: `/organizations/${encodeURIComponent(organizationId)}`,
        search: `?${next.toString()}`,
        hash,
      }}
      replace
    />
  );
}

/** Payout onboarding returns here from the payment provider with the
 * organization in the query; continue on that organization's sales. */
function PayoutReturn() {
  const [params] = useSearchParams();
  const id = decodeUuidPathParam(params.get('organization') ?? '');
  return id ? (
    <Navigate to={`/organizations/${id}/online-sales`} replace />
  ) : (
    <NotFoundPage />
  );
}

/** Retained CAN OS compact Class links use the canonical Class workspace. */
function LegacyClassLink() {
  const { classId = '' } = useParams();
  const id = decodeUuidPathParam(classId);
  return id ? (
    <Navigate to={recordPath({ kind: 'class', classId: id })} replace />
  ) : (
    <NotFoundPage />
  );
}

function SharedClassPage() {
  const { session } = useSession();
  const administrative = hasWorkspaceExperience(
    session?.workspace,
    'administrative',
  );
  const instructional = hasWorkspaceExperience(
    session?.workspace,
    'instructional',
  );
  // A site leader runs the class without teaching it.
  const manages =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  if (administrative || (manages && !instructional)) return <ClassDetailPage />;
  return instructional ? <StaffClassWorkspacePage /> : <ClassWorkspacePage />;
}

type RouteExperience = Exclude<WorkspaceExperience, 'administrative'>;

export interface WorkspaceRouteDefinition {
  readonly path: ActivityRoutePattern;
  readonly element: ReactNode;
  readonly experience?: RouteExperience;
}

/** Canonical authenticated shell routes; eligibility is presentation only. */
export const workspaceRoutes: readonly WorkspaceRouteDefinition[] = [
  { path: '/', element: <DashboardRoute /> },
  { path: '/me/role-invitation', element: <RoleInvitationPage /> },
  { path: '/intelligence', element: <IntelligencePage /> },
  { path: '/intelligence/:domain', element: <IntelligencePage /> },
  { path: '/reports', element: <ReportCenterPage /> },
  { path: '/reports/:reportKey', element: <StandardReportPage /> },
  { path: '/me/professional-profile', element: <ProfessionalProfilePage /> },
  { path: '/me/settings', element: <AccountSettingsPage /> },
  { path: '/me/settings/:section', element: <AccountSettingsPage /> },
  // Declared separately so each keeps its own activity policy.
  {
    path: '/me/settings/activity',
    element: <AccountSettingsPage section="activity" />,
  },
  {
    path: '/me/settings/purchases',
    element: <AccountSettingsPage section="purchases" />,
  },
  // My activity and My purchases live in Settings; keep the earlier addresses working.
  {
    path: '/me/activity',
    element: <Navigate to="/me/settings/activity" replace />,
  },
  {
    path: '/me/purchases',
    element: <Navigate to="/me/settings/purchases" replace />,
  },
  { path: '/me/purchases/:invoiceId', element: <MyPurchaseReceiptPage /> },
  { path: '/purchases/:outcome', element: <PurchaseReturnPage /> },
  { path: '/learning', element: <MyLearningPage />, experience: 'learner' },
  {
    path: '/learning/classroom-connect',
    element: <ClassroomConnectPage />,
    experience: 'learner',
  },
  {
    path: '/learning/assignments',
    element: <LearnerWorkPage view="assignments" />,
    experience: 'learner',
  },
  {
    path: '/learning/grades',
    element: <LearnerWorkPage view="grades" />,
    experience: 'learner',
  },
  {
    path: '/learning/attendance',
    element: <LearnerRecordsPage view="attendance" />,
    experience: 'learner',
  },
  {
    path: '/learning/report-cards',
    element: <ReportCardsPage />,
    experience: 'learner',
  },
  {
    path: '/learning/credentials',
    element: <CredentialWalletPage />,
    experience: 'learner',
  },
  {
    path: '/family/credentials',
    element: <Navigate to="/family?section=credentials" replace />,
  },
  {
    path: '/family/report-cards',
    element: <Navigate to="/family?section=report-cards" replace />,
  },
  {
    path: '/learning/records',
    element: <LearnerRecordsPage view="transcripts" />,
    experience: 'learner',
  },
  {
    path: '/family/attendance',
    element: <Navigate to="/family?section=attendance" replace />,
  },
  {
    path: '/family/records',
    element: <Navigate to="/family?section=transcripts" replace />,
  },
  {
    path: '/guardian/attendance',
    element: <Navigate to="/family?section=attendance" replace />,
  },
  {
    path: '/learning/classes/:classId',
    element: <ClassWorkspacePage />,
    experience: 'learner',
  },
  {
    path: '/family/classes/:classId/study-groups',
    element: <StudyGroupGuardianPage />,
    experience: 'family',
  },
  {
    path: '/family/classes/:classId/grades',
    element: <FamilyClassGradesPage />,
    experience: 'family',
  },
  {
    path: '/teaching',
    element: <TeachingDashboardPage view="classes" />,
    experience: 'teacher',
  },
  { path: '/work', element: <WorkQueueRoute /> },
  { path: '/documents', element: <DocumentsRoute /> },
  { path: '/teaching/gradebook', element: <Navigate to="/work" replace /> },
  {
    path: '/teaching/classes/:classId',
    element: <StaffClassWorkspacePage />,
    experience: 'instructional',
  },
  {
    path: '/facilitation',
    element: <TeachingDashboardPage view="sessions" />,
    experience: 'instructional',
  },
  { path: '/student', element: <Navigate to="/" replace /> },
  { path: '/student/courses', element: <Navigate to="/learning" replace /> },
  {
    path: '/student/assignments',
    element: <Navigate to="/learning/assignments" replace />,
  },
  {
    path: '/student/notifications',
    element: <Navigate to="/notifications" replace />,
  },
  { path: '/guardian/students', element: <Navigate to="/family" replace /> },
  {
    path: '/teacher/gradebook',
    element: <Navigate to="/work" replace />,
  },
  { path: '/calendar', element: <CalendarPage /> },
  { path: '/calendar/new', element: <CalendarPage /> },
  {
    path: '/calendar/appointments/:eventId',
    element: <PersonalCalendarEventPage />,
  },
  { path: '/calendar/events/:eventId', element: <OrganizationEventPage /> },
  { path: '/calendar/:source/:eventId', element: <CalendarPage /> },
  { path: '/messages', element: <InternalMessagesPage /> },
  { path: '/notifications', element: <NotificationsPage /> },
  { path: '/notifications/:notificationId', element: <NotificationOpen /> },
  { path: '/alerts/:alertId', element: <OrganizationAlertPage /> },
  {
    path: '/classes/:classId/announcements',
    element: <ClassAnnouncementsPage />,
  },
  {
    path: '/organizations/:organizationId/alerts',
    element: (
      <OrganizationSectionRedirect section="communications" view="alerts" />
    ),
  },
  { path: '/surveys/:invitationId', element: <SurveyInvitationPage /> },
  {
    path: '/program-invitations/:token',
    element: <ProgramInvitationPage />,
  },
  { path: '/website-templates', element: <WebsiteTemplatesPage /> },
  {
    path: '/organizations/:organizationId/operations/:operationId/sites/:siteId/website',
    element: <WebsiteBrandPage />,
  },
  {
    path: '/organizations/:organizationId/sites/:siteId/settings',
    element: <SiteSettingsPage />,
  },
  {
    path: '/organizations/:organizationId/sites/:siteId/settings/:section',
    element: <SiteSettingsPage />,
  },
  {
    path: '/organizations/:organizationId/sites/:siteId/launch',
    element: <LaunchEntryPage />,
  },
  {
    path: '/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId',
    element: <LaunchWorkspacePage />,
  },
  {
    path: '/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/studio',
    element: <LaunchStudioPage />,
  },
  {
    path: '/organizations/:organizationId/surveys',
    element: (
      <OrganizationSectionRedirect section="communications" view="surveys" />
    ),
  },
  {
    path: '/organizations/:organizationId/campaigns',
    element: (
      <OrganizationSectionRedirect section="communications" view="campaigns" />
    ),
  },
  {
    path: '/organizations/:organizationId/campaigns/:campaignId',
    element: <CampaignDetailPage />,
  },
  { path: '/family', element: <FamilyPage />, experience: 'family' },
  {
    path: '/family/field-trips',
    element: <Navigate to="/family?section=field-trips" replace />,
  },
  {
    path: '/family/enrichment',
    element: <Navigate to="/discover?show=seasonal" replace />,
  },
  {
    path: '/family/course-changes',
    element: <Navigate to="/family?section=course-changes" replace />,
  },
  {
    path: '/family/records-transfer',
    element: <Navigate to="/family?section=transfer" replace />,
  },
  {
    path: '/family/health',
    element: <Navigate to="/family?section=health" replace />,
  },
  {
    path: '/family/credential-delivery',
    element: <Navigate to="/family?section=released" replace />,
  },
  { path: '/field-trips', element: <FieldTripsPage /> },
  {
    path: '/enrichment',
    element: <Navigate to="/discover?show=seasonal" replace />,
  },
  { path: '/registrar/school-year', element: <SchoolYearSetupPage /> },
  {
    path: '/registrar/course-changes',
    element: <Navigate to="/enrollments?queue=course-changes" replace />,
  },
  {
    path: '/registrar/records-transfer',
    element: <Navigate to="/work" replace />,
  },
  {
    path: '/registrar/credential-delivery',
    element: <Navigate to="/registrar" replace />,
  },
  {
    path: '/registrar/health-review',
    element: <Navigate to="/enrollments?queue=health" replace />,
  },
  {
    path: '/registrar/diplomas',
    element: <Navigate to="/registrar" replace />,
  },
  {
    path: '/registrar/inquiries',
    element: <Navigate to="/enrollments?queue=inquiries" replace />,
  },
  { path: '/learning/course-changes', element: <LearningCourseChangesPage /> },
  {
    path: '/learning/school',
    element: <Navigate to="/learning?section=records" replace />,
  },
  {
    path: '/learning/field-trips',
    element: <LearnerFieldTripsPage />,
  },
  {
    path: '/site-day',
    element: <Navigate to="/attendance?day=today" replace />,
  },
  {
    path: '/start',
    element: <AccountStartPage />,
  },
  {
    path: '/start/family',
    element: <FamilyStartPage />,
  },
  {
    path: '/start/student',
    element: <Navigate to="/learning" replace />,
  },
  {
    path: '/start/staff',
    element: <Navigate to="/me/professional-profile" replace />,
  },
  {
    path: '/people',
    element: <MyPeoplePage OrganizationPeople={InstitutionalPeoplePage} />,
  },
  { path: '/conferences', element: <ConferencesPage /> },
  {
    path: '/discover',
    element: (
      <LearningWorkspace>
        <DiscoveryPage />
      </LearningWorkspace>
    ),
  },
  {
    path: '/discover/:deploymentId',
    element: (
      <LearningWorkspace>
        <DiscoveryDetailPage />
      </LearningWorkspace>
    ),
  },
  {
    path: '/register/:classId',
    element: (
      <LearningWorkspace>
        <RegistrationPage />
      </LearningWorkspace>
    ),
  },
  {
    path: '/sessions/:occurrenceId',
    // Also for whoever schedules the class, to arrange rooms and staff. The
    // API decides who may open which session.
    element: <FacilitatorSessionPage />,
  },
  {
    path: '/assessment-scoring/:scoringAssignmentId',
    element: <AssessmentScoringPage />,
    experience: 'scorer',
  },
  { path: '/programs', element: <OverviewPage /> },
  { path: '/programs/new', element: <NewProgramStudioPage /> },
  {
    path: '/programs/overview',
    element: <Navigate to="/programs" replace />,
  },
  { path: '/programs/:programId', element: <ProgramRecordPage /> },
  { path: '/programs/:programId/studio', element: <ProgramStudioPage /> },
  {
    path: '/marketplace',
    element: (
      <MarketplaceRoute>
        <MarketplacePage />
      </MarketplaceRoute>
    ),
  },
  {
    path: '/marketplace/:listingId',
    element: (
      <MarketplaceRoute>
        <MarketplaceListingPage />
      </MarketplaceRoute>
    ),
  },
  {
    path: '/catalog',
    element: <Navigate to="/programs" replace />,
  },
  {
    path: '/catalog/organizations/:organizationId/offering-versions/:offeringVersionId/prices',
    element: <OfferingPricesPage />,
  },
  { path: '/curriculum', element: <CurriculumCollectionPage /> },
  { path: '/curriculum/new', element: <CurriculumPage /> },
  { path: '/curriculum/:courseId', element: <CurriculumRecordPage /> },
  {
    path: '/deployments',
    element: <Navigate to="/programs" replace />,
  },
  { path: '/deployments/:deploymentId', element: <DeploymentDetailPage /> },
  {
    path: '/deployments/:deploymentId/credentials',
    element: <DeploymentCredentialAdministrationPage />,
  },
  { path: '/classes', element: <ClassesPage /> },
  { path: '/classes/:classId', element: <SharedClassPage /> },
  {
    path: '/classes/:classId/credentials',
    element: <ClassCredentialAdministrationPage />,
  },
  { path: '/class/:classId', element: <LegacyClassLink /> },
  { path: '/enrollments', element: <EnrollmentsPage /> },
  { path: '/registrar', element: <RegistrarPage /> },
  { path: '/attendance', element: <AttendancePage /> },
  { path: '/learning-hours', element: <LearningHoursPage /> },
  { path: '/learning/support', element: <PersonalStudentCarePage /> },
  { path: '/family/support', element: <PersonalStudentCarePage family /> },
  {
    path: '/teaching/classes/:classId/support/:personId',
    element: <StaffStudentCarePage source="class" />,
    experience: 'instructional',
  },
  {
    path: '/sessions/:occurrenceId/support/:personId',
    element: <StaffStudentCarePage source="session" />,
    experience: 'instructional',
  },
  {
    path: '/student/support',
    element: <Navigate to="/learning/support" replace />,
  },
  {
    path: '/guardian/health',
    element: <Navigate to="/family/support" replace />,
  },
  { path: '/student-services', element: <StudentServicesPage /> },
  { path: '/student-services/support', element: <SupportCaseloadRedirect /> },
  {
    path: '/student-services/safeguarding',
    element: <SafeguardingWorkspacePage />,
  },
  {
    path: '/student-services/safeguarding/:caseId/:personId',
    element: <SafeguardingWorkspacePage />,
  },
  {
    path: '/completion',
    element: <Navigate to="/programs" replace />,
  },
  { path: '/organizations', element: <OrganizationsPage /> },
  { path: '/site/new', element: <SiteNewPage /> },
  { path: '/site/settings', element: <OperationsPage /> },
  {
    path: '/privacy',
    element: <PublicDocumentPage kind="privacy" signedIn />,
  },
  { path: '/terms', element: <PublicDocumentPage kind="terms" signedIn /> },
  { path: '/help', element: <PublicDocumentPage kind="help" signedIn /> },
  {
    path: '/platform/accounts',
    element: (
      <PermittedRoute capability="administer_accounts">
        <PlatformAccountsPage />
      </PermittedRoute>
    ),
  },
  { path: '/ask', element: <AskPage /> },
  {
    path: '/platform/ask',
    element: (
      <PermittedRoute capability="manage_ask_settings">
        <AskSettingsPage />
      </PermittedRoute>
    ),
  },
  {
    path: '/platform/launch-approvals',
    element: (
      <PermittedRoute capability="approve_site_launch">
        <LaunchApprovalsPage />
      </PermittedRoute>
    ),
  },
  {
    path: '/organizations/:organizationId/professional-services',
    element: (
      <PermittedRoute capability="write_enrollment">
        <ProfessionalServicesPage />
      </PermittedRoute>
    ),
  },
  {
    path: '/organizations/:organizationId/funding',
    element: <OrganizationSectionRedirect section="finance" view="funding" />,
  },
  {
    path: '/organizations/:organizationId/purchasing',
    element: (
      <PermittedRoute capability="write_finance">
        <MarketplaceRedirect to="/marketplace" />
      </PermittedRoute>
    ),
  },
  {
    path: '/organizations/:organizationId/billing',
    element: <OrganizationSectionRedirect section="finance" />,
  },
  {
    path: '/organizations/:organizationId/online-sales',
    element: (
      <PermittedRoute capability="read_finance">
        <MarketplaceRedirect to={publisherHubPath('sales')} />
      </PermittedRoute>
    ),
  },
  { path: '/finance/payout-return', element: <PayoutReturn /> },
  {
    path: '/organizations/:organizationId/billing/:invoiceId',
    element: <OrganizationInvoicePage />,
  },
  { path: '/organizations/:organizationId', element: <OrganizationPage /> },
  {
    path: '/organizations/:organizationId/people',
    element: <OrganizationPeopleRedirect />,
  },
  {
    path: '/organizations/:organizationId/people/:personId',
    element: <PersonRecordPage />,
  },
  {
    path: '/organizations/:organizationId/relationships',
    element: <OrganizationSectionRedirect section="partners" />,
  },
  {
    path: '/organizations/:organizationId/classification',
    element: (
      <OrganizationSectionRedirect section="settings" view="classification" />
    ),
  },
  {
    path: '/organizations/:organizationId/settings',
    element: <OrganizationSectionRedirect section="settings" />,
  },
  {
    path: '/organizations/:organizationId/go-links',
    element: <OrganizationSectionRedirect section="settings" view="go-links" />,
  },
  { path: '/o/:organizationSlug/:siteSlug/*', element: <SiteAddressPage /> },
  { path: '*', element: <NotFoundPage /> },
];

export function WorkspaceRoutes() {
  return (
    <Routes>
      {workspaceRoutes.map(({ path, element, experience }) => (
        <Route
          key={path}
          path={path}
          element={
            experience ? (
              <RoleWorkspaceRoute kind={experience}>
                {element}
              </RoleWorkspaceRoute>
            ) : (
              element
            )
          }
        />
      ))}
    </Routes>
  );
}
