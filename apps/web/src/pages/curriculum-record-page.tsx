import { useAddressName } from '../lib/use-address-name.js';
import {
  Button,
  Grid,
  MetricCard,
  ReportChart,
  Stack,
} from '@becomuna/brentwood';
import {
  CourseProfilePage,
  type CourseProfilePageProps,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CurriculumVersionStepDrawer,
  type CurriculumStepTarget,
  type CurriculumVersionStep,
} from '../components/curriculum-version-actions.js';
import { CurriculumRevisionDrawer } from '../components/curriculum-revision.js';
import { LessonContentDrawer } from '../components/lesson-content.js';
import { historyTab } from '../components/record-history.js';
import { RelatedRecords } from '../components/related-records.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import {
  curriculumCreatePath,
  curriculumStateLabel,
  useCurriculumMeasures,
  useCurriculumRecord,
} from '../lib/organization-curriculum.js';
import { percent } from '../lib/program-detail.js';
import { recordPath } from '../lib/record-routes.js';
import { requestStatus } from '../lib/request-status.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type CurriculumMeasures = NonNullable<
  ReturnType<typeof useCurriculumMeasures>['data']
>;

/** How the curriculum is used; a measure without a basis is unavailable, not zero. */
function CurriculumIntelligence({
  measures,
}: {
  measures: CurriculumMeasures;
}) {
  const completion = measures.completion
    ? percent(measures.completion.completed, measures.completion.ended)
    : null;
  return (
    <Stack gap="relaxed">
      <Grid columns={3}>
        <MetricCard
          label="Classes using it"
          value={measures.classCount}
          hint="Current adoptions in your operations"
        />
        <MetricCard
          label="Learners reached"
          value={measures.learners}
          hint="Enrolled in those Classes"
        />
        <MetricCard
          label="Completion"
          value={completion === null ? 'Unavailable' : completion + '%'}
          hint={
            measures.completion
              ? `${measures.completion.completed} of ${measures.completion.ended} learners in ended Classes`
              : 'No Class using it has ended'
          }
        />
      </Grid>
      {measures.adoptionsByVersion.length > 0 && (
        <ReportChart
          headingLevel="h2"
          spec={{
            kind: 'comparison',
            title: 'Classes by version',
            description: 'Classes currently adopting each version.',
            valueLabel: 'Classes',
            format: 'count',
            points: measures.adoptionsByVersion.map((version) => ({
              id: version.courseVersionId,
              label: 'Version ' + String(version.revision),
              value: version.classes,
            })),
          }}
        />
      )}
    </Stack>
  );
}

/** One of the organization's curriculum: versions, units, Class adoptions and measures. */
export function CurriculumRecordPage() {
  const { courseId = '' } = useParams();
  const query = useCurriculumRecord(courseId);
  const measures = useCurriculumMeasures(courseId);
  const [tab, setTab] = useUrlChoice<string>(
    'tab',
    ['overview', 'units', 'versions', 'adoptions', 'intelligence', 'history'],
    'overview',
  );
  const record = query.data;
  const { session, operationId } = useScopedSdk();
  const [writing, setWriting] = useState<{
    courseVersionId: string;
    revision: number;
  } | null>(null);
  const [revising, setRevising] = useState<{
    courseVersionId: string;
    revision: number;
  } | null>(null);
  const [target, setTarget] = useState<CurriculumStepTarget | null>(null);
  const manages =
    Boolean(operationId) &&
    session?.workspace.capabilities.includes('write_catalog') === true;
  const versionOf = (id: string) =>
    record?.versions.find((version) => version.courseVersionId === id);
  /** A step in a version's menu, offered while the version is in that state. */
  const versionStep = (
    kind: CurriculumVersionStep['kind'],
    label: string,
    allowed: (version: NonNullable<ReturnType<typeof versionOf>>) => boolean,
  ) => ({
    id: kind,
    label,
    ...(kind === 'withdraw' ? { destructive: true } : {}),
    allowed: (row: { id: string }) => {
      const version = versionOf(row.id);
      return manages && version !== undefined && allowed(version);
    },
    onClick: (row: { id: string }) => {
      const version = versionOf(row.id);
      if (version)
        setTarget({
          step: { kind },
          courseVersionId: version.courseVersionId,
          revision: version.revision,
        });
    },
  });
  useAddressName(courseId, record?.title);
  const latest = record?.versions[0];
  const published = record?.versions.find(
    (version) => version.state === 'published',
  );

  const state: CourseProfilePageProps['state'] = record
    ? {
        kind: 'ready',
        record: {
          name: record.title,
          subtitle: record.publisherName,
          ...(latest
            ? {
                status: {
                  label: curriculumStateLabel(latest.state),
                  tone: latest.state === 'published' ? 'success' : 'neutral',
                },
              }
            : {}),
          facts: [
            { label: 'Code', value: record.code ?? 'None' },
            { label: 'Publisher', value: record.publisherName },
            {
              label: 'Latest version',
              value: latest ? String(latest.revision) : 'None',
            },
            { label: 'Units', value: String(record.units.length) },
            {
              label: 'Classes using it',
              value:
                record.adoptions.length >= 200
                  ? '200 or more'
                  : String(record.adoptions.length),
            },
          ],
          ...(latest && latest.state === 'draft'
            ? {
                readiness: {
                  title: 'Before you publish',
                  description:
                    "Classes can't adopt version " +
                    String(latest.revision) +
                    ' until it is reviewed and published.',
                  items: [
                    {
                      id: 'units',
                      label: 'At least one unit',
                      state:
                        record.units.length > 0
                          ? ('ready' as const)
                          : ('blocked' as const),
                    },
                    {
                      id: 'review',
                      label: 'Review approved',
                      state:
                        latest.reviewDecision === 'approved'
                          ? ('ready' as const)
                          : ('pending' as const),
                    },
                  ],
                },
              }
            : {}),
          ...(latest && published && latest.revision !== published.revision
            ? {
                attention: [
                  {
                    id: 'unpublished-revision',
                    title:
                      'Version ' +
                      String(latest.revision) +
                      ' is not published',
                    detail:
                      'Classes adopt version ' +
                      String(published.revision) +
                      ' until it is.',
                  },
                ],
              }
            : {}),
          ...(measures.data
            ? {
                intelligence: (
                  <CurriculumIntelligence measures={measures.data} />
                ),
              }
            : {}),
          units: {
            rows: record.units.map((unit) => ({
              id: unit.unitId,
              name: unit.title,
              detail: `Unit ${unit.position}`,
              lessons: String(unit.lessonCount),
              activities: String(unit.activityCount),
            })),
            description: 'Units of the latest version, in order.',
          },
          versions: {
            rows: record.versions.map((version) => ({
              id: version.courseVersionId,
              name: version.title,
              detail: version.publishedAt
                ? 'Published ' + formatDateTime(version.publishedAt)
                : 'Created ' + formatDateTime(version.createdAt),
              status: {
                label: curriculumStateLabel(version.state),
                tone: version.state === 'published' ? 'success' : 'neutral',
              },
              revision: String(version.revision),
              review: version.reviewDecision
                ? requestStatus(version.reviewDecision).label
                : 'Not reviewed',
            })),
            description:
              'Published versions are immutable; a change makes a new version.',
            rowActions: [
              {
                id: 'lessons',
                label: 'Write lessons',
                allowed: () => manages,
                onClick: (row: { id: string }) => {
                  const version = versionOf(row.id);
                  if (version) setWriting(version);
                },
              },
              {
                id: 'revise',
                label: 'Start a new version',
                // From the newest version, once it is published.
                allowed: (row: { id: string }) =>
                  manages &&
                  row.id === latest?.courseVersionId &&
                  latest.state !== 'draft',
                onClick: (row: { id: string }) => {
                  const version = versionOf(row.id);
                  if (version) setRevising(version);
                },
              },
              versionStep(
                'review',
                'Record a review',
                (version) =>
                  version.state === 'draft' &&
                  version.reviewDecision !== 'approved',
              ),
              versionStep(
                'publish',
                'Publish',
                (version) =>
                  version.state === 'draft' &&
                  version.reviewDecision === 'approved',
              ),
              versionStep(
                'adopt',
                'Use in a class',
                (version) => version.state === 'published',
              ),
              versionStep(
                'withdraw',
                'Withdraw',
                (version) => version.state === 'published',
              ),
            ],
            ...(record.versions.length >= 200
              ? { partial: 'Showing up to 200 versions. More may exist.' }
              : {}),
          },
          adoptions: {
            rows: record.adoptions.map((adoption) => ({
              id: adoption.classId + ':' + adoption.courseVersionId,
              name: adoption.className,
              pinned: 'Version ' + String(adoption.revision),
              adoption: 'Adopted',
              openAllowed: true,
              href: recordPath({ kind: 'class', classId: adoption.classId }),
            })),
            description: 'Classes teaching from this curriculum.',
            ...(record.adoptions.length >= 200
              ? { partial: 'Showing up to 200 adoptions. More may exist.' }
              : {}),
          },
        },
      }
    : query.error != null
      ? {
          kind: 'error',
          message: requestErrorMessage(
            query.error,
            'This curriculum could not be loaded.',
          ),
        }
      : { kind: 'loading', message: 'Loading curriculum.' };

  return (
    <>
      <CourseProfilePage
        frameId="main-content"
        state={state}
        selectedTab={
          tab === 'intelligence' && !measures.data ? 'overview' : tab
        }
        onTabChange={setTab}
        onRetry={() => void query.refetch()}
        breadcrumbs={
          <>
            <Link to="/curriculum">Curriculum</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">{record?.title ?? 'Curriculum'}</span>
          </>
        }
        rail={<RelatedRecords kind="curriculum" recordId={courseId} />}
        additionalTabs={record ? [historyTab('curriculum', courseId, tab)] : []}
        actions={
          <Button asChild variant="outline">
            <Link to={curriculumCreatePath}>Create curriculum</Link>
          </Button>
        }
      />
      <LessonContentDrawer version={writing} onClose={() => setWriting(null)} />
      <CurriculumRevisionDrawer
        version={revising}
        onClose={() => setRevising(null)}
        refresh={[query.refetch, measures.refetch]}
        onWriteLessons={(version) => {
          setRevising(null);
          setWriting(version);
        }}
      />
      <CurriculumVersionStepDrawer
        target={target}
        onClose={() => setTarget(null)}
        refresh={[query.refetch, measures.refetch]}
      />
    </>
  );
}
