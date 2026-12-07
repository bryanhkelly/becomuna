import {
  ActionDialog,
  Button,
  Field,
  Input,
  PageFrame,
  ProductContextSwitcher,
  ProductIcon,
  ProductShell,
  Notice,
  SegmentedControl,
  Spinner,
  type ProductNavigationGroup,
  type ProductNavigationItem,
  Typography,
} from '@becomuna/brentwood';
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  matchPath,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useAuthentication, useSession } from './lib/session.js';
import { useScopedSdk } from './lib/use-scoped-sdk.js';
import { unwrap } from './lib/api.js';
import { OperationForm, formText } from './components/operation-form.js';
import { calendarSources } from './lib/calendar-sources.js';

import { classroomFragmentAfterSignIn } from './lib/classroom-code.js';

import { NotFoundPage } from './pages/not-found-page.js';

import { isPersonalContext } from './lib/personal-context.js';

const CalendarPage = lazy(() =>
  import('./pages/calendar-page.js').then((module) => ({
    default: module.CalendarPage,
  })),
);
const CalendarEventPage = lazy(() =>
  import('./pages/calendar-page.js').then((module) => ({
    default: module.CalendarEventPage,
  })),
);
const DashboardPage = lazy(() =>
  import('./pages/dashboard-page.js').then((module) => ({
    default: module.DashboardPage,
  })),
);
const ClassroomDisplayPage = lazy(() =>
  import('./pages/classroom-display-page.js').then((module) => ({
    default: module.ClassroomDisplayPage,
  })),
);
const GoLinkPage = lazy(() =>
  import('./pages/go-link-page.js').then((module) => ({
    default: module.GoLinkPage,
  })),
);
const PublicWebsitePage = lazy(() =>
  import('./pages/public-website-page.js').then((module) => ({
    default: module.PublicWebsitePage,
  })),
);
const AuthCallbackPage = lazy(() =>
  import('./pages/auth-callback-page.js').then((module) => ({
    default: module.AuthCallbackPage,
  })),
);

const IntelligencePage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.IntelligencePage,
  })),
);
const ReportCenterPage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.ReportCenterPage,
  })),
);
const StandardReportPage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.StandardReportPage,
  })),
);
const LaunchEntryPage = lazy(() =>
  import('./pages/launch-page.js').then((module) => ({
    default: module.LaunchEntryPage,
  })),
);
const LaunchWorkspacePage = lazy(() =>
  import('./pages/launch-page.js').then((module) => ({
    default: module.LaunchWorkspacePage,
  })),
);
const CampaignsPage = lazy(() =>
  import('./pages/campaigns-page.js').then((module) => ({
    default: module.CampaignsPage,
  })),
);
const CampaignDetailPage = lazy(() =>
  import('./pages/campaigns-page.js').then((module) => ({
    default: module.CampaignDetailPage,
  })),
);
const WebsiteBrandPage = lazy(() =>
  import('./pages/website-brand-page.js').then((module) => ({
    default: module.WebsiteBrandPage,
  })),
);
const WebsiteTemplatesPage = lazy(() =>
  import('./pages/website-templates-page.js').then((module) => ({
    default: module.WebsiteTemplatesPage,
  })),
);
const ProfessionalServicesPage = lazy(() =>
  import('./pages/professional-services-page.js').then((module) => ({
    default: module.ProfessionalServicesPage,
  })),
);
const FundingWorkspacePage = lazy(() =>
  import('./pages/funding-workspace-page.js').then((module) => ({
    default: module.FundingWorkspacePage,
  })),
);
const InstitutionalPurchasingPage = lazy(() =>
  import('./pages/institutional-purchasing-page.js').then((module) => ({
    default: module.InstitutionalPurchasingPage,
  })),
);
const OrganizationBillingPage = lazy(() =>
  import('./pages/organization-billing-page.js').then((module) => ({
    default: module.OrganizationBillingPage,
  })),
);
const OrganizationInvoicePage = lazy(() =>
  import('./pages/organization-billing-page.js').then((module) => ({
    default: module.OrganizationInvoicePage,
  })),
);

const AttendancePage = lazy(() =>
  import('./pages/attendance-page.js').then((module) => ({
    default: module.AttendancePage,
  })),
);
const AssessmentScoringPage = lazy(() =>
  import('./pages/assessment-scoring-page.js').then((module) => ({
    default: module.AssessmentScoringPage,
  })),
);
const CatalogPage = lazy(() =>
  import('./pages/catalog.js').then((module) => ({
    default: module.CatalogPage,
  })),
);
const ClassDetailPage = lazy(() =>
  import('./pages/class-detail.js').then((module) => ({
    default: module.ClassDetailPage,
  })),
);
const StudyGroupGuardianPage = lazy(() =>
  import('./pages/study-group-guardian-page.js').then((module) => ({
    default: module.StudyGroupGuardianPage,
  })),
);
const ClassWorkspacePage = lazy(() =>
  import('./pages/class-workspace-page.js').then((module) => ({
    default: module.ClassWorkspacePage,
  })),
);
const ClassesPage = lazy(() =>
  import('./pages/classes.js').then((module) => ({
    default: module.ClassesPage,
  })),
);
const CompletionPage = lazy(() =>
  import('./pages/completion.js').then((module) => ({
    default: module.CompletionPage,
  })),
);
const ConferencesPage = lazy(() =>
  import('./pages/conferences-page.js').then((module) => ({
    default: module.ConferencesPage,
  })),
);
const CurriculumPage = lazy(() =>
  import('./pages/curriculum.js').then((module) => ({
    default: module.CurriculumPage,
  })),
);
const DeploymentDetailPage = lazy(() =>
  import('./pages/deployment-detail.js').then((module) => ({
    default: module.DeploymentDetailPage,
  })),
);
const DeploymentsPage = lazy(() =>
  import('./pages/deployments.js').then((module) => ({
    default: module.DeploymentsPage,
  })),
);
const DiscoveryPage = lazy(() =>
  import('./pages/discovery-page.js').then((module) => ({
    default: module.DiscoveryPage,
  })),
);
const DiscoveryDetailPage = lazy(() =>
  import('./pages/discovery-detail-page.js').then((module) => ({
    default: module.DiscoveryDetailPage,
  })),
);
const EnrollmentsPage = lazy(() =>
  import('./pages/enrollments.js').then((module) => ({
    default: module.EnrollmentsPage,
  })),
);
const FacilitatorSessionPage = lazy(() =>
  import('./pages/facilitator-session-page.js').then((module) => ({
    default: module.FacilitatorSessionPage,
  })),
);
const FamilyPage = lazy(() =>
  import('./pages/family-page.js').then((module) => ({
    default: module.FamilyPage,
  })),
);
const InstitutionalPeoplePage = lazy(() =>
  import('./pages/institutional-people-page.js').then((module) => ({
    default: module.InstitutionalPeoplePage,
  })),
);
const InstitutionalRelationshipsPage = lazy(() =>
  import('./pages/institutional-relationships-page.js').then((module) => ({
    default: module.InstitutionalRelationshipsPage,
  })),
);
const InstitutionalSettingsPage = lazy(() =>
  import('./pages/institutional-settings-page.js').then((module) => ({
    default: module.InstitutionalSettingsPage,
  })),
);
const InstitutionalTagsPage = lazy(() =>
  import('./pages/institutional-tags-page.js').then((module) => ({
    default: module.InstitutionalTagsPage,
  })),
);
const MyLearningPage = lazy(() =>
  import('./pages/my-learning-page.js').then((module) => ({
    default: module.MyLearningPage,
  })),
);
const ClassroomConnectPage = lazy(() =>
  import('./pages/classroom-connect-page.js').then((module) => ({
    default: module.ClassroomConnectPage,
  })),
);
const ReportCardsPage = lazy(() =>
  import('./pages/award-records-page.js').then((module) => ({
    default: module.ReportCardsPage,
  })),
);
const DeploymentCredentialAdministrationPage = lazy(() =>
  import('./pages/deployment-credential-administration-page.js').then(
    (module) => ({
      default: module.DeploymentCredentialAdministrationPage,
    }),
  ),
);
const ClassCredentialAdministrationPage = lazy(() =>
  import('./pages/class-credential-administration-page.js').then((module) => ({
    default: module.ClassCredentialAdministrationPage,
  })),
);
const CredentialWalletPage = lazy(() =>
  import('./pages/award-records-page.js').then((module) => ({
    default: module.CredentialWalletPage,
  })),
);
const LearnerRecordsPage = lazy(() =>
  import('./pages/learner-records-page.js').then((module) => ({
    default: module.LearnerRecordsPage,
  })),
);
const SurveyInvitationPage = lazy(() =>
  import('./pages/survey-invitation-page.js').then((module) => ({
    default: module.SurveyInvitationPage,
  })),
);
const LearnerWorkPage = lazy(() =>
  import('./pages/learner-work-page.js').then((module) => ({
    default: module.LearnerWorkPage,
  })),
);
const FamilyClassGradesPage = lazy(() =>
  import('./pages/learner-work-page.js').then((module) => ({
    default: module.FamilyClassGradesPage,
  })),
);
const InternalMessagesPage = lazy(() =>
  import('./pages/internal-messages-page.js').then((module) => ({
    default: module.InternalMessagesPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('./pages/notifications-page.js').then((module) => ({
    default: module.NotificationsPage,
  })),
);
const SurveyAdministrationPage = lazy(() =>
  import('./pages/survey-administration-page.js').then((module) => ({
    default: module.SurveyAdministrationPage,
  })),
);
const OrganizationPage = lazy(() =>
  import('./pages/organization-page.js').then((module) => ({
    default: module.OrganizationPage,
  })),
);
const OrganizationsPage = lazy(() =>
  import('./pages/organizations-page.js').then((module) => ({
    default: module.OrganizationsPage,
  })),
);
const OverviewPage = lazy(() =>
  import('./pages/overview.js').then((module) => ({
    default: module.OverviewPage,
  })),
);
const PlatformAccountsPage = lazy(() =>
  import('./pages/platform-accounts-page.js').then((module) => ({
    default: module.PlatformAccountsPage,
  })),
);
const RegistrationPage = lazy(() =>
  import('./pages/registration-page.js').then((module) => ({
    default: module.RegistrationPage,
  })),
);
const RegistrarPage = lazy(() =>
  import('./pages/registrar-page.js').then((module) => ({
    default: module.RegistrarPage,
  })),
);
const StaffClassWorkspacePage = lazy(() =>
  import('./pages/staff-class-workspace-page.js').then((module) => ({
    default: module.StaffClassWorkspacePage,
  })),
);
const StudentServicesPage = lazy(() =>
  import('./pages/student-services-page.js').then((module) => ({
    default: module.StudentServicesPage,
  })),
);
const SafeguardingWorkspacePage = lazy(() =>
  import('./pages/safeguarding-workspace-page.js').then((module) => ({
    default: module.SafeguardingWorkspacePage,
  })),
);
const PersonalStudentCarePage = lazy(() =>
  import('./pages/student-care-page.js').then((module) => ({
    default: module.PersonalStudentCarePage,
  })),
);
const StaffStudentCarePage = lazy(() =>
  import('./pages/student-care-page.js').then((module) => ({
    default: module.StaffStudentCarePage,
  })),
);
const TeachingDashboardPage = lazy(() =>
  import('./pages/teaching-dashboard-page.js').then((module) => ({
    default: module.TeachingDashboardPage,
  })),
);
const PersonalActivityPage = lazy(() =>
  import('./pages/personal-activity-page.js').then((module) => ({
    default: module.PersonalActivityPage,
  })),
);
const PersonalEventsPage = lazy(() =>
  import('./pages/personal-events-page.js').then((module) => ({
    default: module.PersonalEventsPage,
  })),
);
const PersonalCalendarPage = lazy(() =>
  import('./pages/personal-calendar-page.js').then((module) => ({
    default: module.PersonalCalendarPage,
  })),
);
const ProfessionalProfilePage = lazy(() =>
  import('./pages/professional-profile-page.js').then((module) => ({
    default: module.ProfessionalProfilePage,
  })),
);

function modifiedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { error } = useSession();
  const { signIn, acceptInvitation } = useAuthentication();
  const [mode, setMode] = useState<'existing' | 'invitation'>('existing');
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      if (mode === 'invitation') {
        await acceptInvitation(email, invitationCode, accessCode);
      } else {
        await signIn(email, accessCode);
      }
      const fragment = classroomFragmentAfterSignIn(
        location.pathname,
        location.hash,
      );
      await navigate(`${location.pathname}${location.search}${fragment}`, {
        replace: true,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <div className="sign-in-panel">
        <Typography as="p" variant="caption" tone="muted">
          Becomuna
        </Typography>
        <h1 tabIndex={-1}>Sign in to your workspace</h1>
        <p>
          Native access establishes the same canonical session, roles, and
          workspace context used by every application workstream.
        </p>
        <SegmentedControl
          label="Access method"
          value={mode}
          disabled={pending}
          options={[
            { value: 'existing', label: 'Sign in' },
            { value: 'invitation', label: 'Accept invitation' },
          ]}
          onValueChange={(value) => {
            if (value === 'existing' || value === 'invitation') setMode(value);
          }}
        />
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <Field label="Email" required>
            <Input
              autoComplete="email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          {mode === 'invitation' ? (
            <Field label="Invitation code" required>
              <Input
                autoComplete="one-time-code"
                required
                minLength={24}
                maxLength={128}
                value={invitationCode}
                onChange={(event) => setInvitationCode(event.target.value)}
              />
            </Field>
          ) : null}
          <Field label="Private access code" required>
            <Input
              autoComplete={
                mode === 'invitation' ? 'new-password' : 'current-password'
              }
              type="password"
              required
              minLength={12}
              maxLength={256}
              value={accessCode}
              onChange={(event) => setAccessCode(event.target.value)}
            />
          </Field>
          {error ? (
            <Notice tone="danger" announcement="assertive">
              {error.message}
            </Notice>
          ) : null}
          <Button type="submit" loading={pending}>
            {mode === 'invitation' ? 'Accept access invitation' : 'Sign in'}
          </Button>
        </form>
      </div>
    </PageFrame>
  );
}

/** Accept only an assignment already issued to the authenticated actor. */
function RoleInvitationPage() {
  const { client, session, reload } = useScopedSdk();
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
      <p>
        Enter the assignment reference supplied by your authorized administrator.
        Accepting an invitation does not create a new role or grant.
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
          return unwrap(
            await client.POST(
              '/api/v1/role-assignments/{assignmentId}/acceptance',
              { params: { path: { assignmentId } } },
            ),
          );
        }}
        onSuccess={async () => {
          await reload();
          await navigate('/', { replace: true });
        }}
      />
    </PageFrame>
  );
}

function RouteFocus() {
  const location = useLocation();
  useEffect(() => {
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('#main-content h1')?.focus();
    });
  }, [location.pathname]);
  return null;
}

function ContextControls() {
  const {
    session,
    contexts,
    operations,
    contextPending,
    selectContext,
    selectOrganization,
    selectOperation,
    operationId,
    error,
  } = useSession();
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState<{
    action: () => void | Promise<void>;
    label: string;
  }>();
  const [confirming, setConfirming] = useState(false);
  if (!session) return null;

  function confirmChange(action: () => void | Promise<void>, label: string) {
    setConfirmation({ action, label });
  }

  async function applyChange() {
    if (!confirmation || confirming) return;
    setConfirming(true);
    try {
      await confirmation.action();
      setConfirmation(undefined);
      await navigate('/', { replace: true });
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className="context-controls">
      <ProductContextSwitcher
        label="Workspace"
        kind="workspace"
        options={session.organizations.map((item) => ({
          id: item.organizationId,
          label: item.name,
        }))}
        value={session.workspace.organizationId || ''}
        disabled={contextPending || session.organizations.length < 2}
        state={
          error
            ? { kind: 'failed', detail: error.message }
            : contextPending
              ? { kind: 'pending' }
              : { kind: 'idle' }
        }
        onChange={(id) => {
          const option = session.organizations.find(
            (item) => item.organizationId === id,
          );
          if (option) {
            confirmChange(() => selectOrganization(id), option.name);
          }
        }}
      />
      {operations.length ? (
        <ProductContextSwitcher
          label="Operation"
          kind="workspace"
          options={operations.map((item) => ({
            id: item.id,
            label: item.name,
          }))}
          value={operationId}
          disabled={contextPending || operations.length < 2}
          state={contextPending ? { kind: 'pending' } : { kind: 'idle' }}
          onChange={(id) => {
            const option = operations.find((item) => item.id === id);
            if (option) {
              confirmChange(() => selectOperation(id), option.name);
            }
          }}
        />
      ) : null}
      <ProductContextSwitcher
        label="Account context"
        kind="account"
        options={contexts.map((item) => ({
          id: item.grantId,
          label: `${item.givenName} ${item.familyName}`,
          detail: item.purpose || item.grantKind,
        }))}
        value={session.context.grantId}
        disabled={contextPending || contexts.length < 2}
        state={contextPending ? { kind: 'pending' } : { kind: 'idle' }}
        onChange={(id) => {
          const option = contexts.find((item) => item.grantId === id);
          if (option) {
            confirmChange(
              () => selectContext(id),
              `${option.givenName} ${option.familyName}`,
            );
          }
        }}
      />
      <ActionDialog
        open={Boolean(confirmation)}
        title="Switch workspace context?"
        description={`Switch to ${confirmation?.label ?? ''}? Unfinished work on this page will be left behind.`}
        confirmLabel="Switch context"
        pending={confirming}
        onConfirm={() => void applyChange()}
        onClose={() => {
          if (!confirming) setConfirmation(undefined);
        }}
      />
    </div>
  );
}

function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { session, signOut } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  if (!session) return null;
  const canManageOrganizations = session.workspace.capabilities.includes(
    'manage_organization',
  );
  const canReadFinance =
    session.workspace.capabilities.includes('read_finance');
  const canRequestServices =
    session.workspace.capabilities.includes('write_enrollment');
  const canWriteFinance =
    session.workspace.capabilities.includes('write_finance');
  const canAdministerAccounts = session.workspace.capabilities.includes(
    'administer_accounts',
  );
  const canLearn = session.workspace.capabilities.includes('read_learner');
  const canViewPersonalActivity = isPersonalContext(session);
  const canTeach = session.workspace.roles.some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  const canScore = session.workspace.roles.some((role) =>
    /teacher|scorer|assessor/i.test(role),
  );
  const instructional = session.workspace.roles.some((role) =>
    /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
      role,
    ),
  );
  const canUseFamily = session.workspace.capabilities.includes(
    'guardian_relationship',
  );
  const canAdministerPrograms =
    session.workspace.capabilities.includes('write_catalog') ||
    session.workspace.capabilities.includes('write_enrollment');
  const canUseConferences =
    canUseFamily || session.workspace.capabilities.includes('write_conference');
  const canUseRegistrarRecords = session.workspace.capabilities.some(
    (capability) =>
      /^(read|write|issue)_academic_record$/.test(capability) ||
      /^(read|write)_attendance$/.test(capability),
  );
  const canUseStudentServices = session.workspace.capabilities.some(
    (capability) =>
      /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/.test(
        capability,
      ),
  );
  const canUseCalendar =
    Boolean(session.workspace.organizationId) &&
    calendarSources(session.workspace.capabilities, session.workspace.roles)
      .length > 0;
  const groups = useMemo<ProductNavigationGroup[]>(
    () => [
      {
        id: 'workspace',
        label: 'Workspace',
        items: [
          {
            id: 'home',
            label: 'Home',
            icon: <ProductIcon name="home" />,
            href: '/',
            current: location.pathname === '/',
          },
          ...(canViewPersonalActivity && session.workspace.organizationId
            ? [
                {
                  id: 'messages',
                  label: 'Messages',
                  icon: <ProductIcon name="overview" />,
                  href: '/messages',
                  current: location.pathname === '/messages',
                },
              ]
            : []),
          {
            id: 'notifications',
            label: 'Notifications',
            icon: <ProductIcon name="overview" />,
            href: '/notifications',
            current: location.pathname === '/notifications',
          },
          {
            id: 'intelligence',
            label: 'My intelligence',
            icon: <ProductIcon name="evidence" />,
            href: '/intelligence',
            current: location.pathname.startsWith('/intelligence'),
          },
          {
            id: 'reports',
            label: 'My reports',
            icon: <ProductIcon name="evidence" />,
            href: '/reports',
            current: location.pathname.startsWith('/reports'),
          },
          ...(canViewPersonalActivity
            ? [
                {
                  id: 'professional-profile',
                  label: 'My professional profile',
                  icon: <ProductIcon name="overview" />,
                  href: '/me/professional-profile',
                  current: location.pathname === '/me/professional-profile',
                },
                {
                  id: 'personal-activity',
                  label: 'My Activity',
                  icon: <ProductIcon name="evidence" />,
                  href: '/me/activity',
                  current: location.pathname === '/me/activity',
                },
                {
                  id: 'personal-events',
                  label: 'My Events',
                  icon: <ProductIcon name="calendar" />,
                  href: '/me/events',
                  current: location.pathname === '/me/events',
                },
                {
                  id: 'personal-calendar',
                  label: 'My Calendar',
                  icon: <ProductIcon name="calendar" />,
                  href: '/me/calendar',
                  current: location.pathname === '/me/calendar',
                },
              ]
            : []),
          ...(canUseCalendar
            ? [
                {
                  id: 'calendar',
                  label: 'Calendar',
                  icon: <ProductIcon name="calendar" />,
                  href: '/calendar',
                  current:
                    location.pathname === '/calendar' ||
                    location.pathname.startsWith('/calendar/'),
                },
              ]
            : []),
          ...(canLearn
            ? [
                {
                  id: 'learning',
                  label: 'My Learning',
                  icon: <ProductIcon name="class" />,
                  href: '/learning',
                  current:
                    location.pathname === '/learning' ||
                    location.pathname.startsWith('/learning/classes/'),
                },
                {
                  id: 'classroom-connect',
                  label: 'Classroom Connect',
                  icon: <ProductIcon name="class" />,
                  href: '/learning/classroom-connect',
                  current: location.pathname === '/learning/classroom-connect',
                },
                {
                  id: 'learning-assignments',
                  label: 'Assignments',
                  icon: <ProductIcon name="assessment" />,
                  href: '/learning/assignments',
                  current: location.pathname === '/learning/assignments',
                },
                {
                  id: 'learning-grades',
                  label: 'Released grades',
                  icon: <ProductIcon name="evidence" />,
                  href: '/learning/grades',
                  current: location.pathname === '/learning/grades',
                },
              ]
            : []),
          ...(canUseFamily
            ? [
                {
                  id: 'family',
                  label: 'Family',
                  icon: <ProductIcon name="people" />,
                  href: '/family',
                  current: location.pathname.startsWith('/family'),
                },
              ]
            : []),
          ...(canUseConferences
            ? [
                {
                  id: 'conferences',
                  label: 'Conferences',
                  icon: <ProductIcon name="calendar" />,
                  href: '/conferences',
                  current: location.pathname.startsWith('/conferences'),
                },
              ]
            : []),
          ...(session.workspace.organizationId
            ? [
                {
                  id: 'discover',
                  label: 'Discover',
                  icon: <ProductIcon name="search" />,
                  href: '/discover',
                  current: location.pathname.startsWith('/discover'),
                },
              ]
            : []),
          ...((canWriteFinance || canManageOrganizations) &&
          session.workspace.organizationId
            ? [
                {
                  id: 'funding',
                  label: 'Funding',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/funding`,
                  current: location.pathname.includes('/funding'),
                },
              ]
            : []),
          ...(canRequestServices && session.workspace.organizationId
            ? [
                {
                  id: 'professional-services',
                  label: 'Professional services',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/professional-services`,
                  current: location.pathname.includes('/professional-services'),
                },
              ]
            : []),
          ...(canWriteFinance && session.workspace.organizationId
            ? [
                {
                  id: 'purchasing',
                  label: 'Purchasing and licensing',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/purchasing`,
                  current: location.pathname.includes('/purchasing'),
                },
              ]
            : []),
          ...(canReadFinance && session.workspace.organizationId
            ? [
                {
                  id: 'billing',
                  label: 'Billing',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/billing`,
                  current: location.pathname.includes('/billing'),
                },
              ]
            : []),
          ...(canAdministerAccounts
            ? [
                {
                  id: 'platform-accounts',
                  label: 'Platform accounts',
                  icon: <ProductIcon name="organization" />,
                  href: '/platform/accounts',
                  current: location.pathname === '/platform/accounts',
                },
              ]
            : []),
          ...(canManageOrganizations && session.workspace.organizationId
            ? [
                {
                  id: 'surveys',
                  label: 'Surveys',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/surveys`,
                  current: location.pathname.includes('/surveys'),
                },
                {
                  id: 'campaigns',
                  label: 'Campaigns',
                  icon: <ProductIcon name="overview" />,
                  href: `/organizations/${session.workspace.organizationId}/campaigns`,
                  current: location.pathname.includes('/campaigns'),
                },
                {
                  id: 'website-templates',
                  label: 'Website templates',
                  icon: <ProductIcon name="site" />,
                  href: '/website-templates',
                  current: location.pathname === '/website-templates',
                },
              ]
            : []),
          ...(canManageOrganizations
            ? [
                {
                  id: 'organizations',
                  label: 'Organizations',
                  icon: <ProductIcon name="organization" />,
                  href: '/organizations',
                  current: location.pathname.startsWith('/organizations'),
                },
              ]
            : []),
        ],
      },
      ...(instructional
        ? [
            {
              id: 'instructional',
              label: 'Instructional workspace',
              items: [
                ...(canTeach
                  ? [
                      {
                        id: 'teaching',
                        label: 'Teaching Classes',
                        icon: <ProductIcon name="class" />,
                        href: '/teaching',
                        current:
                          location.pathname === '/teaching' ||
                          location.pathname.startsWith('/teaching/classes/'),
                      },
                    ]
                  : []),
                ...(canScore
                  ? [
                      {
                        id: 'teaching-grades',
                        label: 'Gradebook',
                        icon: <ProductIcon name="assessment" />,
                        href: '/teaching/gradebook',
                        current: location.pathname === '/teaching/gradebook',
                      },
                    ]
                  : []),
                {
                  id: 'facilitation',
                  label: 'Sessions and room duties',
                  icon: <ProductIcon name="calendar" />,
                  href: '/facilitation',
                  current:
                    location.pathname === '/facilitation' ||
                    location.pathname.startsWith('/sessions/'),
                },
              ],
            },
          ]
        : []),
      ...(canAdministerPrograms
        ? [
            {
              id: 'programs',
              label: 'Program administration',
              items: [
                {
                  id: 'program-overview',
                  label: 'APP-02 overview',
                  icon: <ProductIcon name="overview" />,
                  href: '/programs',
                  current: location.pathname.startsWith('/programs'),
                },
                {
                  id: 'catalog',
                  label: 'Catalog',
                  icon: <ProductIcon name="program" />,
                  href: '/catalog',
                  current: location.pathname.startsWith('/catalog'),
                },
                {
                  id: 'curriculum',
                  label: 'Curriculum',
                  icon: <ProductIcon name="evidence" />,
                  href: '/curriculum',
                  current: location.pathname.startsWith('/curriculum'),
                },
                {
                  id: 'deployments',
                  label: 'Deployments',
                  icon: <ProductIcon name="site" />,
                  href: '/deployments',
                  current: location.pathname.startsWith('/deployments'),
                },
                {
                  id: 'classes',
                  label: 'Classes',
                  icon: <ProductIcon name="class" />,
                  href: '/classes',
                  current: location.pathname === '/classes',
                },
                {
                  id: 'enrollments',
                  label: 'Admissions and capacity',
                  icon: <ProductIcon name="people" />,
                  href: '/enrollments',
                  current: location.pathname.startsWith('/enrollments'),
                },
                {
                  id: 'completion',
                  label: 'Completion policy',
                  icon: <ProductIcon name="assessment" />,
                  href: '/completion',
                  current: location.pathname.startsWith('/completion'),
                },
              ],
            },
          ]
        : []),
      ...(canUseRegistrarRecords || canUseStudentServices
        ? [
            {
              id: 'student-records',
              label: 'Student records',
              items: [
                ...(canUseRegistrarRecords
                  ? [
                      {
                        id: 'registrar',
                        label: 'Registrar records',
                        icon: <ProductIcon name="evidence" />,
                        href: '/registrar',
                        current: location.pathname.startsWith('/registrar'),
                      },
                      {
                        id: 'attendance',
                        label: 'Official attendance',
                        icon: <ProductIcon name="calendar" />,
                        href: '/attendance',
                        current: location.pathname.startsWith('/attendance'),
                      },
                    ]
                  : []),
                ...(canUseStudentServices
                  ? [
                      {
                        id: 'student-services',
                        label: 'Restricted services',
                        icon: <ProductIcon name="people" />,
                        href: '/student-services',
                        current:
                          location.pathname.startsWith('/student-services'),
                      },
                    ]
                  : []),
              ],
            },
          ]
        : []),
    ],
    [
      canAdministerAccounts,
      canAdministerPrograms,
      canLearn,
      canViewPersonalActivity,
      canTeach,
      canScore,
      instructional,
      canManageOrganizations,
      canReadFinance,
      canWriteFinance,
      canRequestServices,
      canUseConferences,
      canUseCalendar,
      canUseFamily,
      canUseRegistrarRecords,
      canUseStudentServices,
      location.pathname,
      session.workspace.organizationId,
    ],
  );

  function navigateApp(
    item: ProductNavigationItem,
    event: MouseEvent<HTMLAnchorElement>,
  ) {
    if (modifiedClick(event)) return;
    event.preventDefault();
    void navigate(item.href);
  }

  return (
    <ProductShell
      groups={groups}
      onNavigate={navigateApp}
      context={<ContextControls />}
      account={
        <div className="account-summary">
          <strong>{`${session.actor.givenName} ${session.actor.familyName}`}</strong>
          <span>
            {session.workspace.roles.join(', ') || 'No workspace role'}
          </span>
          {canViewPersonalActivity ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void navigate('/me/role-invitation')}
            >
              Accept role invitation
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void signOut()}
          >
            Sign out
          </Button>
        </div>
      }
    >
      {children}
    </ProductShell>
  );
}

function RoleWorkspaceRoute({
  kind,
  children,
}: {
  kind: 'learner' | 'family' | 'instructional' | 'teacher' | 'scorer';
  children: ReactNode;
}) {
  const { session } = useSession();
  const roles = session?.workspace.roles ?? [];
  const capabilities = session?.workspace.capabilities ?? [];
  const allowed =
    kind === 'learner'
      ? capabilities.includes('read_learner')
      : kind === 'family'
        ? capabilities.includes('guardian_relationship')
        : kind === 'teacher'
          ? roles.some((role) => /teacher|instructor|educator/i.test(role))
          : kind === 'scorer'
            ? roles.some((role) => /teacher|scorer|assessor/i.test(role))
            : roles.some((role) =>
                /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
                  role,
                ),
              );
  return allowed ? (
    <>{children}</>
  ) : (
    <PageFrame id="main-content" tabIndex={-1}>
      <h1 tabIndex={-1}>Workspace unavailable</h1>
      <Notice tone="info">
        Switch to an authorized account context to open this workspace.
      </Notice>
    </PageFrame>
  );
}

function DashboardRoute() {
  const { session } = useSession();
  const instructional = session?.workspace.roles.some((role) =>
    /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
      role,
    ),
  );
  return instructional ? <TeachingDashboardPage /> : <DashboardPage />;
}

/** Retained CAN OS compact Class links use the canonical Class workspace. */
function LegacyClassLink() {
  const { classId = '' } = useParams();
  const id = decodeUuidPathParam(classId);
  return id ? <Navigate to={`/classes/${id}`} replace /> : <NotFoundPage />;
}

function SharedClassPage() {
  const { session } = useSession();
  const administrative = session?.workspace.roles.some((role) =>
    /admin|registrar|operator/i.test(role),
  );
  const instructional = session?.workspace.roles.some((role) =>
    /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
      role,
    ),
  );
  if (administrative) return <ClassDetailPage />;
  return instructional ? <StaffClassWorkspacePage /> : <ClassWorkspacePage />;
}

export function App() {
  const { session, restoring, scopeKey } = useSession();
  const location = useLocation();

  if (matchPath('/go/:code', location.pathname)) {
    return (
      <Routes>
        <Route path="/go/:code" element={<GoLinkPage />} />
      </Routes>
    );
  }

  if (matchPath('/public/websites/:hostname', location.pathname)) {
    return (
      <Routes>
        <Route
          path="/public/websites/:hostname"
          element={<PublicWebsitePage />}
        />
      </Routes>
    );
  }

  if (restoring) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <h1 tabIndex={-1}>Restoring your session</h1>
        <Spinner label="Checking your authorized workspace." />
      </PageFrame>
    );
  }
  if (!session) {
    return (
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="*" element={<SignInPage />} />
      </Routes>
    );
  }

  if (matchPath('/classroom/display/:runId', location.pathname)) {
    return (
      <Routes key={scopeKey}>
        <Route
          path="/classroom/display/:runId"
          element={
            <RoleWorkspaceRoute kind="instructional">
              <ClassroomDisplayPage />
            </RoleWorkspaceRoute>
          }
        />
      </Routes>
    );
  }

  return (
    <AuthenticatedShell key={scopeKey}>
      <Suspense fallback={<Spinner label="Loading workspace…" />}>
        <RouteFocus />
        <Routes>
          <Route path="/" element={<DashboardRoute />} />
          <Route
            path="/me/role-invitation"
            element={<RoleInvitationPage />}
          />
          <Route path="/intelligence" element={<IntelligencePage />} />
          <Route path="/intelligence/:domain" element={<IntelligencePage />} />
          <Route path="/reports" element={<ReportCenterPage />} />
          <Route path="/reports/:reportKey" element={<StandardReportPage />} />
          <Route
            path="/me/professional-profile"
            element={<ProfessionalProfilePage />}
          />
          <Route path="/me/activity" element={<PersonalActivityPage />} />
          <Route path="/me/events" element={<PersonalEventsPage />} />
          <Route path="/me/calendar" element={<PersonalCalendarPage />} />
          <Route
            path="/learning"
            element={
              <RoleWorkspaceRoute kind="learner">
                <MyLearningPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/classroom-connect"
            element={
              <RoleWorkspaceRoute kind="learner">
                <ClassroomConnectPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/assignments"
            element={
              <RoleWorkspaceRoute kind="learner">
                <LearnerWorkPage view="assignments" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/grades"
            element={
              <RoleWorkspaceRoute kind="learner">
                <LearnerWorkPage view="grades" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/attendance"
            element={
              <RoleWorkspaceRoute kind="learner">
                <LearnerRecordsPage view="attendance" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/report-cards"
            element={
              <RoleWorkspaceRoute kind="learner">
                <ReportCardsPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/credentials"
            element={
              <RoleWorkspaceRoute kind="learner">
                <CredentialWalletPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/credentials"
            element={
              <RoleWorkspaceRoute kind="family">
                <CredentialWalletPage family />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/report-cards"
            element={
              <RoleWorkspaceRoute kind="family">
                <ReportCardsPage family />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/learning/records"
            element={
              <RoleWorkspaceRoute kind="learner">
                <LearnerRecordsPage view="transcripts" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/attendance"
            element={
              <RoleWorkspaceRoute kind="family">
                <LearnerRecordsPage family view="attendance" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/records"
            element={
              <RoleWorkspaceRoute kind="family">
                <LearnerRecordsPage family view="transcripts" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/guardian/attendance"
            element={<Navigate to="/family/attendance" replace />}
          />
          <Route
            path="/learning/classes/:classId"
            element={
              <RoleWorkspaceRoute kind="learner">
                <ClassWorkspacePage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/classes/:classId/study-groups"
            element={
              <RoleWorkspaceRoute kind="family">
                <StudyGroupGuardianPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/family/classes/:classId/grades"
            element={
              <RoleWorkspaceRoute kind="family">
                <FamilyClassGradesPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/teaching"
            element={
              <RoleWorkspaceRoute kind="teacher">
                <TeachingDashboardPage view="classes" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/teaching/gradebook"
            element={
              <RoleWorkspaceRoute kind="scorer">
                <TeachingDashboardPage view="grades" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/teaching/classes/:classId"
            element={
              <RoleWorkspaceRoute kind="instructional">
                <StaffClassWorkspacePage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/facilitation"
            element={
              <RoleWorkspaceRoute kind="instructional">
                <TeachingDashboardPage view="sessions" />
              </RoleWorkspaceRoute>
            }
          />
          <Route path="/student" element={<Navigate to="/" replace />} />
          <Route
            path="/student/courses"
            element={<Navigate to="/learning" replace />}
          />
          <Route
            path="/student/assignments"
            element={<Navigate to="/learning/assignments" replace />}
          />
          <Route
            path="/student/notifications"
            element={<Navigate to="/notifications" replace />}
          />
          <Route
            path="/guardian/students"
            element={<Navigate to="/family" replace />}
          />
          <Route
            path="/teacher/gradebook"
            element={<Navigate to="/teaching/gradebook" replace />}
          />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route
            path="/calendar/:source/:eventId"
            element={<CalendarEventPage />}
          />
          <Route path="/messages" element={<InternalMessagesPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route
            path="/surveys/:invitationId"
            element={<SurveyInvitationPage />}
          />
          <Route path="/website-templates" element={<WebsiteTemplatesPage />} />
          <Route
            path="/organizations/:organizationId/operations/:operationId/sites/:siteId/website"
            element={<WebsiteBrandPage />}
          />
          <Route
            path="/organizations/:organizationId/sites/:siteId/launch"
            element={<LaunchEntryPage />}
          />
          <Route
            path="/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId"
            element={<LaunchWorkspacePage />}
          />
          <Route
            path="/organizations/:organizationId/surveys"
            element={<SurveyAdministrationPage />}
          />
          <Route
            path="/organizations/:organizationId/campaigns"
            element={<CampaignsPage />}
          />
          <Route
            path="/organizations/:organizationId/campaigns/:campaignId"
            element={<CampaignDetailPage />}
          />
          <Route
            path="/family"
            element={
              <RoleWorkspaceRoute kind="family">
                <FamilyPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route path="/conferences" element={<ConferencesPage />} />
          <Route path="/discover" element={<DiscoveryPage />} />
          <Route
            path="/discover/:deploymentId"
            element={<DiscoveryDetailPage />}
          />
          <Route path="/register/:classId" element={<RegistrationPage />} />
          <Route
            path="/sessions/:occurrenceId"
            element={
              <RoleWorkspaceRoute kind="instructional">
                <FacilitatorSessionPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/assessment-scoring/:scoringAssignmentId"
            element={
              <RoleWorkspaceRoute kind="scorer">
                <AssessmentScoringPage />
              </RoleWorkspaceRoute>
            }
          />
          <Route path="/programs" element={<OverviewPage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/curriculum" element={<CurriculumPage />} />
          <Route path="/deployments" element={<DeploymentsPage />} />
          <Route
            path="/deployments/:deploymentId"
            element={<DeploymentDetailPage />}
          />
          <Route
            path="/deployments/:deploymentId/credentials"
            element={<DeploymentCredentialAdministrationPage />}
          />
          <Route path="/classes" element={<ClassesPage />} />
          <Route path="/classes/:classId" element={<SharedClassPage />} />
          <Route
            path="/classes/:classId/credentials"
            element={<ClassCredentialAdministrationPage />}
          />
          <Route path="/class/:classId" element={<LegacyClassLink />} />
          <Route path="/enrollments" element={<EnrollmentsPage />} />
          <Route path="/registrar" element={<RegistrarPage />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route
            path="/learning/support"
            element={<PersonalStudentCarePage />}
          />
          <Route
            path="/family/support"
            element={<PersonalStudentCarePage family />}
          />
          <Route
            path="/teaching/classes/:classId/support/:personId"
            element={
              <RoleWorkspaceRoute kind="instructional">
                <StaffStudentCarePage source="class" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/sessions/:occurrenceId/support/:personId"
            element={
              <RoleWorkspaceRoute kind="instructional">
                <StaffStudentCarePage source="session" />
              </RoleWorkspaceRoute>
            }
          />
          <Route
            path="/student/support"
            element={<Navigate to="/learning/support" replace />}
          />
          <Route
            path="/guardian/health"
            element={<Navigate to="/family/support" replace />}
          />
          <Route path="/student-services" element={<StudentServicesPage />} />
          <Route
            path="/student-services/safeguarding"
            element={<SafeguardingWorkspacePage />}
          />
          <Route
            path="/student-services/safeguarding/:caseId/:personId"
            element={<SafeguardingWorkspacePage />}
          />
          <Route path="/completion" element={<CompletionPage />} />
          <Route path="/organizations" element={<OrganizationsPage />} />
          <Route path="/platform/accounts" element={<PlatformAccountsPage />} />
          <Route
            path="/organizations/:organizationId/professional-services"
            element={<ProfessionalServicesPage />}
          />
          <Route
            path="/organizations/:organizationId/funding"
            element={<FundingWorkspacePage />}
          />
          <Route
            path="/organizations/:organizationId/purchasing"
            element={<InstitutionalPurchasingPage />}
          />
          <Route
            path="/organizations/:organizationId/billing"
            element={<OrganizationBillingPage />}
          />
          <Route
            path="/organizations/:organizationId/billing/:invoiceId"
            element={<OrganizationInvoicePage />}
          />
          <Route
            path="/organizations/:organizationId"
            element={<OrganizationPage />}
          />
          <Route
            path="/organizations/:organizationId/people"
            element={<InstitutionalPeoplePage />}
          />
          <Route
            path="/organizations/:organizationId/relationships"
            element={<InstitutionalRelationshipsPage />}
          />
          <Route
            path="/organizations/:organizationId/classification"
            element={<InstitutionalTagsPage />}
          />
          <Route
            path="/organizations/:organizationId/settings"
            element={<InstitutionalSettingsPage />}
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AuthenticatedShell>
  );
}
