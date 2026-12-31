import { awardDate } from '../lib/credential-sharing.js';
import {
  EmptyState,
  Notice,
  PageSection,
  ProgressBar,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
  Inline,
  Link,
} from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { timeThere } from '../lib/calendar-span.js';
import { formatDateTimeRange } from '../lib/format.js';
import {
  cannotWait,
  classToResume,
  dueLine,
  learningTime,
  shownOf,
  workHref,
  workStatus,
  type MyLearning,
} from '../lib/my-learning.js';
import { queryView } from '../lib/page-state.js';
import { credentialLine, pathwaySummary } from '../lib/program-pathway.js';
import { useMyProgramPathways } from '../lib/program-pathway-queries.js';

/**
 * The one thing that cannot wait, above every section of My Learning, unless
 * the page already offers to go on with exactly that.
 */
export function NextNotice({
  summary,
  resumeHref,
}: {
  summary: MyLearning;
  resumeHref: string | undefined;
}) {
  const first = cannotWait(summary);
  if (!first) return null;
  const { overdue } = summary.totals;
  const href = workHref(first);
  if (!overdue && href === resumeHref) return null;
  const status = workStatus(first)?.label;
  return (
    <Notice tone="attention">
      {overdue > 1
        ? `${overdue} things are overdue. The first is ${first.title}. `
        : first.overdue
          ? `${first.title} is overdue. `
          : status && first.need !== 'started'
            ? `${first.title}: ${status.toLowerCase()}. `
            : `${first.title} is due today. `}
      <Link asChild>
        <RouterLink to={href}>Open {first.title}</RouterLink>
      </Link>
    </Notice>
  );
}

function ToDo({ summary }: { summary: MyLearning }) {
  const { work, totals } = summary;
  return (
    <PageSection
      title="To do"
      description={shownOf(work.length, totals.work)}
      headingLevel="h2"
    >
      <RecordList
        label="To do"
        empty={
          <EmptyState
            title="Nothing to hand in"
            description="Assignments and quizzes that wait for you appear here."
          />
        }
      >
        {work.map((item) => {
          const status = workStatus(item);
          return (
            <RecordRow
              key={item.id}
              title={item.title}
              href={workHref(item)}
              context={`${item.classTitle} · ${item.organizationName}`}
              detail={dueLine(item)}
              status={
                status ? (
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                ) : undefined
              }
            />
          );
        })}
      </RecordList>
    </PageSection>
  );
}

function ComingUp({ summary }: { summary: MyLearning }) {
  const { sessions, totals } = summary;
  return (
    <PageSection
      title="Coming up"
      description={shownOf(sessions.length, totals.sessions)}
      headingLevel="h2"
      actions={
        <Inline>
          <Link asChild>
            <RouterLink to="/learning/classroom-connect">
              Join a live class
            </RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/calendar">Calendar</RouterLink>
          </Link>
        </Inline>
      }
    >
      <RecordList
        label="Coming up"
        empty={
          <EmptyState
            title="No sessions are scheduled"
            description="Classes that meet at a set time appear here."
          />
        }
      >
        {sessions.map((item) => (
          <RecordRow
            key={item.id}
            title={item.title}
            href={`/learning/classes/${item.classId}?view=schedule`}
            context={
              item.title.startsWith(item.classTitle)
                ? item.organizationName
                : `${item.classTitle} · ${item.organizationName}`
            }
            detail={[
              formatDateTimeRange(item.startsAt, item.endsAt),
              timeThere(item.startsAt, item.endsAt, item.timezone),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ))}
      </RecordList>
    </PageSection>
  );
}

/** Each program with the progress its school's requirements give. */
function Programs() {
  const pathways = useMyProgramPathways();
  const items = (pathways.data?.items ?? []).filter(
    (item) => item.isSelf && item.state !== 'cancelled',
  );
  return (
    <PageSection title="Your programs" headingLevel="h2">
      <QueryState
        state={queryView(pathways, 'Loading your programs.')}
        onRetry={() => void pathways.refetch().catch(() => undefined)}
      >
        <RecordList
          label="Your programs"
          empty={
            <EmptyState
              title="No programs yet"
              description="A program you join appears here with what it asks for."
            />
          }
        >
          {items.map((item) => (
            <RecordRow
              key={item.enrollmentId}
              title={item.deploymentName}
              href="/learning?section=programs"
              detail={item.credentials.map(credentialLine).join('. ')}
            >
              {item.needed ? (
                <ProgressBar
                  label="Program progress"
                  value={item.met}
                  max={item.needed}
                  valueText={pathwaySummary(item)}
                />
              ) : (
                pathwaySummary(item)
              )}
            </RecordRow>
          ))}
        </RecordList>
      </QueryState>
    </PageSection>
  );
}

function Earned({ summary }: { summary: MyLearning }) {
  const { awards, totals, classes } = summary;
  const finished = classes.filter((item) => item.state === 'completed');
  return (
    <PageSection
      title="Finished and earned"
      description={
        [
          totals.confirmedMinutes
            ? `${learningTime(totals.confirmedMinutes)} of learning confirmed by your schools.`
            : '',
          awards.length < totals.awards
            ? `The latest ${awards.length} of ${totals.awards} certificates and badges.`
            : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      headingLevel="h2"
      actions={
        <Link asChild>
          <RouterLink to="/learning/credentials">
            All certificates and badges
          </RouterLink>
        </Link>
      }
    >
      <RecordList
        label="Finished and earned"
        empty={
          <EmptyState
            title="Nothing finished yet"
            description="Classes you finish and certificates you earn appear here."
          />
        }
      >
        {awards.map((item) => (
          <RecordRow
            key={item.issuanceId}
            title={
              item.title ??
              (item.kind === 'digital_badge' ? 'Badge' : 'Certificate')
            }
            href="/learning/credentials"
            context={item.issuerName}
            detail={`Earned ${awardDate(item.issuedAt, item.timeZone)}${item.expiresAt ? `. Valid until ${awardDate(item.expiresAt, item.timeZone)}` : ''}`}
          />
        ))}
        {finished.map((item) => (
          <RecordRow
            key={item.classId}
            title={item.title}
            href={`/learning/classes/${item.classId}`}
            context={item.organizationName}
            detail={
              item.confirmedMinutes
                ? `Class finished. ${learningTime(item.confirmedMinutes)} confirmed.`
                : 'Class finished.'
            }
          />
        ))}
      </RecordList>
    </PageSection>
  );
}

/** Says why there is no lesson to go on with, and what to do instead. */
function NothingToResume({ summary }: { summary: MyLearning }) {
  const { totals } = summary;
  if (classToResume(summary)) return null;
  const find = (
    <Link asChild>
      <RouterLink to="/discover">Find a program or class</RouterLink>
    </Link>
  );
  if (!totals.classes)
    return (
      <EmptyState
        kind="first-use"
        title="You are not in a class yet"
        description="Your classes, what is due and what you earn appear here once you join one."
        actions={
          <Inline>
            {find}
            <Link asChild>
              <RouterLink to="/learning?section=applications">
                See your applications
              </RouterLink>
            </Link>
          </Inline>
        }
      />
    );
  return (
    <Notice tone="info">
      {totals.active
        ? 'You are up to date. Nothing waits for you to open right now. '
        : 'You have no class in progress. '}
      {totals.active ? null : find}
    </Notice>
  );
}

/** What waits for a learner, when they meet, how far they are, what they earned. */
export function MyLearningOverview({ summary }: { summary: MyLearning }) {
  return (
    <Stack gap="relaxed">
      <NothingToResume summary={summary} />
      <ToDo summary={summary} />
      <ComingUp summary={summary} />
      <Programs />
      <Earned summary={summary} />
    </Stack>
  );
}
