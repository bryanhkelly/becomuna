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
import { Link, useParams } from 'react-router-dom';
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
import { useUrlChoice } from '../lib/url-state.js';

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
    ['overview', 'units', 'versions', 'adoptions', 'intelligence'],
    'overview',
  );
  const record = query.data;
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
              review: version.reviewDecision ?? 'Not reviewed',
            })),
            description:
              'Published versions are immutable; a change makes a new version.',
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
    <CourseProfilePage
      frameId="main-content"
      state={state}
      selectedTab={tab === 'intelligence' && !measures.data ? 'overview' : tab}
      onTabChange={setTab}
      onRetry={() => void query.refetch()}
      breadcrumbs={
        <>
          <Link to="/curriculum">Curriculum</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{record?.title ?? 'Curriculum'}</span>
        </>
      }
      actions={
        <Button asChild variant="outline">
          <Link to={curriculumCreatePath}>Open Curriculum Studio</Link>
        </Button>
      }
    />
  );
}
