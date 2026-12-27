import { useAddressNames } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Button, Inline, Link, PageSection } from '@becomuna/brentwood';
import { MyLearningPage as BrentwoodMyLearningPage } from '@becomuna/brentwood/pages';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { LearnerDailyAgenda } from '../components/learner-daily-agenda.js';
import { ProgramProgress } from '../components/program-requirements/program-progress.js';
import {
  collectLearningClasses,
  collectPersonalClassPlacements,
} from '../lib/learner-data.js';
import { projectMyLearning } from '../lib/my-learning-presentation.js';
import { queryFailure } from '../lib/collection-view.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useUrlChoice } from '../lib/url-state.js';
import { MyApplications } from '../components/my-applications.js';

const sections = ['overview', 'classes', 'programs', 'applications'] as const;

export function MyLearningPage() {
  const { client, context, scopeKey, session } = useScopedSdk();
  const personal = isPersonalContext(session);
  const learning = useSdkQuery(`${scopeKey}:my-learning`, async (signal) => {
    const read = { api: context, client };
    const [classes, placements] = await Promise.all([
      collectLearningClasses(read, signal),
      personal
        ? collectPersonalClassPlacements(read, signal).catch(
            (cause: unknown) => {
              if (signal.aborted) throw cause;
              // Class states are unknown without placements; the page says
              // the list is partial instead of showing no state.
              return { items: [], complete: false };
            },
          )
        : Promise.resolve(undefined),
    ]);
    const projected = projectMyLearning(classes, placements);
    return placements && !placements.complete
      ? { ...projected, complete: false }
      : projected;
  });

  const [section, setSection] = useUrlChoice('section', sections, 'overview');
  const failure = queryFailure(learning);
  const navigate = useNavigate();
  const items = learning.data?.items ?? [];
  useAddressNames(learning.data?.items);
  const destination = (item: (typeof items)[number]) =>
    item.status.category === 'active'
      ? `${item.href}?view=curriculum`
      : item.href;

  return (
    <BrentwoodMyLearningPage
      frameId="main-content"
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void learning.refetch()}
        >
          Refresh
        </Button>
      }
      relatedNavigation={
        <Inline>
          {[
            { href: '/learning/support', label: 'Support and wellbeing' },
            { href: '/learning/attendance', label: 'Attendance' },
            { href: '/learning/classroom-connect', label: 'Classroom Connect' },
            { href: '/learning/assignments', label: 'Assignments' },
            { href: '/learning/grades', label: 'Released grades' },
            { href: '/learning/records', label: 'Issued academic records' },
            { href: '/learning/report-cards', label: 'Report cards' },
            { href: '/learning/credentials', label: 'Certificates and badges' },
            { href: '/learning/course-changes', label: 'Course changes' },
            { href: '/learning/school', label: 'My school' },
            { href: '/enrichment', label: 'Summer and after-school' },
          ].map((item) => (
            <Link asChild key={item.href}>
              <RouterLink to={item.href}>{item.label}</RouterLink>
            </Link>
          ))}
        </Inline>
      }
      overview={<LearnerDailyAgenda />}
      sections={[
        {
          id: 'programs',
          label: 'Program progress',
          // Program progress reads only while its section is open.
          content:
            section === 'programs' ? (
              <PageSection
                title="Program progress"
                description="Your program requirements and enrollment history."
                headingLevel="h3"
              >
                <ProgramProgress />
              </PageSection>
            ) : null,
        },
        {
          id: 'applications',
          label: 'Applications',
          // Applications read only while their section is open.
          content:
            section === 'applications' ? (
              <PageSection
                title="Applications"
                description="Your applications to learning opportunities and what each one needs next."
                headingLevel="h3"
              >
                <MyApplications />
              </PageSection>
            ) : null,
        },
      ]}
      section={section}
      onSectionChange={(id) =>
        setSection(sections.find((item) => item === id) ?? 'overview')
      }
      loading={learning.loading && learning.data === undefined}
      {...(failure !== undefined ? { error: failure } : {})}
      partial={learning.data?.complete === false}
      onRetry={() => void learning.refetch().catch(() => undefined)}
      classes={items.map((item) => ({
        ...item,
        href: destination(item),
        openLabel:
          item.status.category === 'active'
            ? 'Continue learning'
            : 'Open class',
        relatedActions: (
          <Inline>
            {[
              { view: 'curriculum', label: 'Curriculum' },
              { view: 'assignments', label: 'Assignments' },
              { view: 'grades', label: 'Released grades' },
              { view: 'schedule', label: 'Schedule' },
              { view: 'messages', label: 'Messages' },
            ].map((action) => (
              <Link asChild key={action.view}>
                <RouterLink to={`${item.href}?view=${action.view}`}>
                  {action.label}
                </RouterLink>
              </Link>
            ))}
          </Inline>
        ),
      }))}
      onOpen={(id) => {
        const item = items.find((entry) => entry.id === id);
        if (item) void navigate(destination(item));
      }}
    />
  );
}
