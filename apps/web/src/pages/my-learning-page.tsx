import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Inline,
  Link,
  MyLearningPage as BrentwoodMyLearningPage,
} from '@becomuna/brentwood';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { LearnerDailyAgenda } from '../components/learner-daily-agenda.js';
import {
  collectLearningClasses,
  collectPersonalClassPlacements,
} from '../lib/learner-data.js';
import { projectMyLearning } from '../lib/my-learning-presentation.js';
import { queryFailure } from '../lib/collection-view.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';

export function MyLearningPage() {
  const { client, context, scopeKey, session } = useScopedSdk();
  const personal = isPersonalContext(session);
  const learning = useSdkQuery(`${scopeKey}:my-learning`, async (signal) => {
    const read = { api: context, client };
    const [classes, placements] = await Promise.all([
      collectLearningClasses(read, signal),
      personal
        ? collectPersonalClassPlacements(read, signal).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
    return projectMyLearning(classes, placements);
  });

  const failure = queryFailure(learning);
  const navigate = useNavigate();
  const items = learning.data?.items ?? [];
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
            { href: '/learning/programs', label: 'Program progress' },
            { href: '/learning/records', label: 'Issued academic records' },
            { href: '/learning/report-cards', label: 'Report cards' },
            { href: '/learning/credentials', label: 'Certificates and badges' },
          ].map((item) => (
            <Link asChild key={item.href}>
              <RouterLink to={item.href}>{item.label}</RouterLink>
            </Link>
          ))}
        </Inline>
      }
      overview={<LearnerDailyAgenda />}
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
