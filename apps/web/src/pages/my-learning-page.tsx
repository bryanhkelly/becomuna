import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Grid,
  Inline,
  Link,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { CollectionState } from '../components/collection-state.js';
import {
  collectLearningClasses,
  collectPersonalClassPlacements,
} from '../lib/learner-data.js';
import { projectMyLearning } from '../lib/my-learning-presentation.js';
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learner workspace"
        title="My Learning"
        subtitle="Current and historical native Class placements returned for this exact account context."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void learning.refetch()}
          >
            Refresh
          </Button>
        }
      />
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
        ].map((item) => (
          <Link asChild key={item.href}>
            <RouterLink to={item.href}>{item.label}</RouterLink>
          </Link>
        ))}
      </Inline>
      <Notice tone="info">
        Resume means the next incomplete curriculum activity. The server does
        not provide a persisted media playback position, so this workspace does
        not claim one.
      </Notice>
      <CollectionState
        query={learning}
        itemCount={learning.data?.items.length ?? 0}
        loadingLabel="Loading your authorized Classes."
        emptyLabel="No learning Classes"
        emptyDescription="Authorized Class placements will appear here after enrollment is confirmed."
        incompleteLabel="Additional authorized Classes exist beyond the bounded read. Narrow the current operation or context before relying on this as an exhaustive history."
      >
        <Grid columns={3}>
          {learning.data?.items.map((item) => (
            <Panel key={item.id} title={item.title}>
              <Inline>
                <StatusBadge tone={item.status.tone}>
                  {item.status.label}
                </StatusBadge>
                <StatusBadge>{item.delivery}</StatusBadge>
              </Inline>
              <p>{item.dates}</p>
              <Button asChild variant="default">
                <RouterLink to={item.href}>Open Class</RouterLink>
              </Button>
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
            </Panel>
          ))}
        </Grid>
        <Panel
          title="Learning history"
          description="Attempt, completion, and prior placement state are read separately in each Class workspace. This list does not merge or infer those facts."
        >
          <p>
            Open a Class to inspect its pinned curriculum, server-computed
            progress, study evidence, and released outcomes.
          </p>
        </Panel>
      </CollectionState>
    </PageFrame>
  );
}
