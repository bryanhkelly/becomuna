import {
  Button,
  CourseProfilePage,
  type CourseProfilePageProps,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import {
  curriculumCreatePath,
  curriculumStateLabel,
  useCurriculumRecord,
} from '../lib/organization-curriculum.js';
import { recordPath } from '../lib/record-routes.js';

/** One of the organization's curriculum: versions, units and Class adoptions. */
export function CurriculumRecordPage() {
  const { courseId = '' } = useParams();
  const query = useCurriculumRecord(courseId);
  const [tab, setTab] = useState('overview');
  const record = query.data;
  const latest = record?.versions[0];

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
              value: String(record.adoptions.length),
            },
          ],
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
      selectedTab={tab}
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
