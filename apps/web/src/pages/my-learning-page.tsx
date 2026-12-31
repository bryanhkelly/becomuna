import { useAddressNames } from '../lib/use-address-name.js';
import { Button, Inline, Link, PageSection } from '@becomuna/brentwood';
import { MyLearningPage as BrentwoodMyLearningPage } from '@becomuna/brentwood/pages';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { MyLearningOverview } from '../components/my-learning-overview.js';
import { ProgramProgress } from '../components/program-requirements/program-progress.js';
import { LearnerRecordsSection } from '../components/learner-records-section.js';
import { nextTask, resumeCard } from '../lib/my-learning-presentation.js';
import { useMyLearningClasses } from '../lib/my-learning-queries.js';
import { queryFailure } from '../lib/collection-view.js';
import { useUrlChoice } from '../lib/url-state.js';
import { MyApplications } from '../components/my-applications.js';

const sections = [
  'overview',
  'classes',
  'programs',
  'applications',
  'records',
] as const;

export function MyLearningPage() {
  const learning = useMyLearningClasses();

  const [section, setSection] = useUrlChoice('section', sections, 'overview');
  const failure = queryFailure(learning);
  const navigate = useNavigate();
  const items = learning.data?.items ?? [];
  const summary = learning.data?.summary;
  const resume = summary && resumeCard(summary);
  const task = summary && nextTask(summary, resume?.resumeHref);
  useAddressNames(learning.data?.items);
  const destination = (item: (typeof items)[number]) =>
    item.status.category === 'active'
      ? (item.resumeHref ?? `${item.href}?view=curriculum`)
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
      {...(task ? { nextTask: task } : {})}
      {...(resume ? { resume } : {})}
      {...(summary
        ? {
            totals: summary.totals,
            overview: <MyLearningOverview summary={summary} />,
          }
        : {})}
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
        {
          id: 'records',
          label: 'Records',
          // Records read only while their section is open.
          content: section === 'records' ? <LearnerRecordsSection /> : null,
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
            {item.status.category === 'active' ? (
              <Link asChild>
                <RouterLink to="/learning/course-changes">
                  Request a class change
                </RouterLink>
              </Link>
            ) : null}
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
