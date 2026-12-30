import {
  BackNavigation,
  Button,
  DashboardPanel,
  DisclosureSection,
  Notice,
  Stack,
} from '@becomuna/brentwood';
import { GuardianDashboardPage as GuardianDashboardView } from '@becomuna/brentwood/pages';
import { useEffect } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AddChild } from '../components/family/add-child.js';
import { MinorAccountRequests } from '../components/family/minor-accounts.js';
import { ChildAccess } from '../components/family/child-access.js';
import { ChildCare } from '../components/family/child-care.js';
import { ChildClasses } from '../components/family/child-classes.js';
import { ChildFunding } from '../components/my-funding.js';
import { ChildTutoring } from '../components/my-tutoring.js';
import { ChildConferences } from '../components/family/child-conferences.js';
import { ChildEmergencyContacts } from '../components/family/child-emergency-contacts.js';
import { ChildHealthRecord } from '../components/family/child-health-record.js';
import { ChildPickup } from '../components/family/child-pickup.js';
import { ChildMessages } from '../components/family/child-messages.js';
import { ChildRecords } from '../components/family/child-records.js';
import { ChildRequests } from '../components/family/child-requests.js';
import { FamilyApplications } from '../components/my-applications.js';
import { ProgramProgress } from '../components/program-requirements/program-progress.js';
import { queryFailure } from '../lib/collection-view.js';
import {
  useEnrollmentPlacements,
  useMyProgramEnrollments,
} from '../lib/enrollment-queries.js';
import {
  childClasses,
  childSectionLabels,
  childSections,
  chooseChild,
  familyChildren,
  familyPath,
  holdsAuthority,
  mayReadChildMessages,
  type Child,
  type ChildClass,
  type ChildSection,
} from '../lib/family.js';
import {
  useDependents,
  useFamilyClasses,
  useGuardianAuthorities,
} from '../lib/family-queries.js';
import { scheduleEntries } from '../lib/home-tasks.js';
import { useHomeCalendar } from '../lib/home-work.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { useUrlChoice } from '../lib/url-state.js';

/** The classes of every child, from the reads that name or link them. */
function useChildClasses() {
  const current = useFamilyClasses();
  const placements = useEnrollmentPlacements();
  const enrollments = useMyProgramEnrollments();
  return {
    query: current,
    of: (learnerId: string): ChildClass[] =>
      childClasses(
        learnerId,
        current.data?.items ?? [],
        placements.data?.items ?? [],
        enrollments.data?.items ?? [],
      ),
  };
}

const frame = { frameId: 'main-content' } as const;

/** My Family: choose a child, then see their classes, records and requests. */
export function FamilyPage() {
  const { session } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [section] = useUrlChoice('section', childSections, 'overview');
  const dependents = useDependents();
  const learnerId = params.get('learnerId');
  const failure = queryFailure(dependents);
  if (failure !== undefined || !dependents.data)
    return (
      <GuardianDashboardView
        {...frame}
        heading="My Family"
        directory
        state={
          failure !== undefined
            ? { kind: 'error', message: failure }
            : { kind: 'loading' }
        }
        onRetry={() => void dependents.refetch().catch(() => undefined)}
      />
    );
  const children = familyChildren(dependents.data.items);
  const choice = chooseChild(
    children,
    { learnerId, section },
    session?.context.representedPersonId,
  );
  if (choice.kind === 'unavailable')
    return (
      <GuardianDashboardView
        {...frame}
        heading="My Family"
        directory
        navigation={
          <BackNavigation
            label="Back to My Family"
            onBack={() => void navigate(familyPath())}
          />
        }
        state={{
          kind: 'restricted',
          message: 'This learner is not available in My Family.',
        }}
      />
    );
  if (choice.kind === 'child')
    return choice.implied ? (
      <Navigate to={familyPath(choice.child.personId, section)} replace />
    ) : (
      <ChildPage key={choice.child.personId} child={choice.child} />
    );
  return (
    <FamilyDirectory
      learners={children}
      section={section}
      refresh={dependents.refetch}
    />
  );
}

function FamilyDirectory({
  learners,
  section,
  refresh,
}: {
  learners: readonly Child[];
  /** The part of a child's page an address asked for before a child. */
  section: ChildSection;
  refresh: () => Promise<void>;
}) {
  const { session } = useSession();
  const classes = useChildClasses();
  return (
    <GuardianDashboardView
      {...frame}
      heading="My Family"
      directory
      quickActions={
        section !== 'overview' && learners.length ? (
          <Notice tone="info">
            Choose a student to see their {childSectionLabels[section]}.
          </Notice>
        ) : undefined
      }
      learners={learners.map((child) => {
        const titles = classes
          .of(child.personId)
          .filter((item) => item.current)
          .map((item) => item.title);
        return {
          id: child.personId,
          name: child.name,
          href: familyPath(child.personId, section),
          upcoming: [],
          ...(titles.length ? { currentLearning: titles.join(', ') } : {}),
        };
      })}
      state={{ kind: 'ready', learner: { name: 'Your family', upcoming: [] } }}
      tasks={
        <Stack gap="relaxed">
          {isPersonalContext(session) ? (
            <>
              <MinorAccountRequests refresh={refresh} />
              <AddChild open={!learners.length} onAdded={refresh} />
            </>
          ) : null}
          <FamilyApplications />
        </Stack>
      }
    />
  );
}

function ChildPage({ child }: { child: Child }) {
  const { session, contexts, selectContext, contextPending } = useSession();
  const navigate = useNavigate();
  const [section, setSection] = useUrlChoice(
    'section',
    childSections,
    'overview',
  );
  const authorities = useGuardianAuthorities();
  const dependents = useDependents();
  const classes = useChildClasses();
  const calendar = useHomeCalendar(0, 14);
  const self = isPersonalContext(session);
  const acting =
    !self && session?.context.representedPersonId === child.personId;
  const ownGrant = contexts.find(
    (entry) =>
      entry.personId === session?.actor.personId && entry.grantKind === 'self',
  );
  const held = authorities.data?.items ?? [];
  const may = (purpose: string) =>
    holdsAuthority(held, child.personId, purpose);
  // Requests are made by the guardian, never in the child's name.
  const mayRequest = self && may('enrollment');
  const mayReadMessages = mayReadChildMessages(held, child.personId);
  const items = classes.of(child.personId);
  const current = items.filter((item) => item.current);
  const classIds = new Set(current.map((item) => item.classId));
  const upcoming = scheduleEntries(
    (calendar.data?.items ?? []).filter(
      (item) =>
        item.source === 'family' &&
        item.sourceId !== null &&
        classIds.has(item.sourceId),
    ),
    calendar.range,
  ).slice(0, 5);

  // An address that names a part of the page brings that part into view.
  const ready = authorities.data !== undefined;
  useEffect(() => {
    if (ready && section !== 'overview')
      document.getElementById(section)?.scrollIntoView({ block: 'center' });
    // Only when the page opens: opening a part by hand must not move it.
  }, [ready]);

  const failure = queryFailure(authorities);
  return (
    <GuardianDashboardView
      {...frame}
      profile
      navigation={
        <BackNavigation
          label="Back to My Family"
          onBack={() => void navigate(familyPath())}
        />
      }
      state={
        failure !== undefined
          ? { kind: 'error', message: failure }
          : !ready
            ? { kind: 'loading' }
            : {
                kind: 'ready',
                learner: {
                  name: child.name,
                  upcoming,
                  ...(classes.query.data ? { classes: current.length } : {}),
                },
              }
      }
      onRetry={() => void authorities.refetch().catch(() => undefined)}
      related={
        <Stack gap="relaxed">
          {self ? null : (
            <Notice tone="info">
              <Stack>
                <span>
                  {`You are acting for ${session?.context.givenName ?? 'someone else'} ${session?.context.familyName ?? ''}. Requests and permissions are made in your own name.`}
                </span>
                {ownGrant ? (
                  <span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      loading={contextPending}
                      onClick={() => void selectContext(ownGrant.grantId)}
                    >
                      Return to my own account
                    </Button>
                  </span>
                ) : null}
              </Stack>
            </Notice>
          )}
          {self ? (
            <ChildRequests
              learnerId={child.personId}
              childName={child.name}
              tripsAsked={section === 'field-trips'}
            />
          ) : null}
          <ChildClasses
            learnerId={child.personId}
            childName={child.name}
            classes={items}
            query={classes.query}
            mayReadGrades={acting || may('gradebook')}
            mayRequest={mayRequest}
            requestsOpen={self && section === 'course-changes'}
          />
          {self && mayReadMessages ? (
            <ChildMessages
              learnerId={child.personId}
              childName={child.name}
              open={section === 'messages'}
              onOpenChange={(next) =>
                setSection(next ? 'messages' : 'overview')
              }
            />
          ) : null}
          <ChildRecords
            learnerId={child.personId}
            childName={child.name}
            acting={acting}
            mayReadAttendance={self && may('attendance')}
            mayShare={self && may('instruction')}
            classes={items}
            mayRequest={mayRequest}
            section={section}
            onSection={setSection}
          />
          <DashboardPanel title="Programs">
            <DisclosureSection
              id="programs"
              title="Program progress"
              description="Requirements met and still to do."
              headingLevel="h3"
              open={section === 'programs'}
              onOpenChange={(next) =>
                setSection(next ? 'programs' : 'overview')
              }
            >
              {section === 'programs' ? (
                <ProgramProgress
                  learnerId={child.personId}
                  mayReadGrades={acting || may('gradebook')}
                />
              ) : null}
            </DisclosureSection>
          </DashboardPanel>
          {self ? <ChildTutoring learnerId={child.personId} /> : null}
          {self ? <ChildFunding learnerId={child.personId} /> : null}
          <ChildConferences
            learnerId={child.personId}
            mayBook={self && may('conference')}
          />
          {self ? (
            <ChildCare
              learnerId={child.personId}
              childName={child.name}
              mayRequest={mayRequest}
            />
          ) : null}
          {self && may('health') ? (
            <ChildHealthRecord
              learnerId={child.personId}
              childName={child.name}
            />
          ) : null}
          {self ? (
            <ChildPickup learnerId={child.personId} childName={child.name} />
          ) : null}
          {self ? (
            <ChildEmergencyContacts
              learnerId={child.personId}
              childName={child.name}
            />
          ) : null}
          {self ? (
            <ChildAccess
              childName={child.name}
              authorities={held.filter(
                (item) => item.personId === child.personId,
              )}
              refresh={[dependents.refetch, authorities.refetch]}
            />
          ) : null}
        </Stack>
      }
    />
  );
}
