import {
  Button,
  CheckboxField,
  Notice,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { formatDateTime } from '../lib/format.js';
import {
  blockerText,
  releaseStatus,
  type ImportedCourse,
} from '../lib/curriculum-plan-import.js';

const blockersShown = 10;

interface ReleaseActions {
  pending: boolean;
  onReview: (course: ImportedCourse, decision: 'approved' | 'rejected') => void;
  onPublish: (course: ImportedCourse) => void;
}

/** Review each course of an import, then publish the approved ones. */
export function CourseReleases({
  courses,
  ...actions
}: { courses: readonly ImportedCourse[] } & ReleaseActions) {
  return (
    <RecordList label="Review and publish">
      {courses.map((course) => {
        const status = releaseStatus(course);
        return (
          <RecordRow
            key={course.courseVersionId}
            title={course.title}
            status={
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            }
          >
            {course.state === 'draft' ? (
              <DraftRelease
                // A confirmation covers only the content it was given for.
                key={course.release.contentDigest}
                course={course}
                {...actions}
              />
            ) : null}
          </RecordRow>
        );
      })}
    </RecordList>
  );
}

function DraftRelease({
  course,
  pending,
  onReview,
  onPublish,
}: { course: ImportedCourse } & ReleaseActions) {
  const [reviewed, setReviewed] = useState(false);
  const { blockers, ready, review, reviewedAt } = course.release;
  const approved = ready && review === 'approved';
  const hidden = blockers.length - blockersShown;
  return (
    <Stack>
      {blockers.slice(0, blockersShown).map((blocker) => (
        <p key={`${blocker.assetKey ?? ''}:${blocker.reason}`}>
          {blockerText(blocker)}
        </p>
      ))}
      {hidden > 0 ? <p>And {hidden} more.</p> : null}
      {review === 'outdated' && ready ? (
        <Notice tone="attention">
          The content changed after the last review. Review it again before
          publishing.
        </Notice>
      ) : null}
      {approved ? (
        <>
          <p>
            Approved{reviewedAt ? ` ${formatDateTime(reviewedAt)}` : ''}. A
            published course cannot be changed, and content that is not loaded
            now cannot be added to it.
          </p>
          <Button
            type="button"
            aria-label={`Publish ${course.title}`}
            disabled={pending}
            onClick={() => onPublish(course)}
          >
            Publish course
          </Button>
        </>
      ) : null}
      {ready && !approved ? (
        <>
          <CheckboxField
            label={`I have reviewed the lessons and files of ${course.title}.`}
            checked={reviewed}
            disabled={pending}
            onChange={(event) => setReviewed(event.target.checked)}
          />
          <Button
            type="button"
            aria-label={`Approve ${course.title}`}
            disabled={!reviewed || pending}
            onClick={() => onReview(course, 'approved')}
          >
            Approve
          </Button>
        </>
      ) : null}
      {ready && review !== 'rejected' ? (
        <Button
          type="button"
          variant="outline"
          aria-label={`Decline ${course.title}`}
          disabled={pending}
          onClick={() => onReview(course, 'rejected')}
        >
          Decline
        </Button>
      ) : null}
    </Stack>
  );
}
