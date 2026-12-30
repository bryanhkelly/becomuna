import { Notice, RecordFacts } from '@becomuna/brentwood';
import { commentPlace } from '../lib/comment-text.js';
import type {
  LearnerComment,
  useLearnerComments,
} from '../lib/submission-comments.js';

/** Teachers' comments on one piece of handed-in work, once they are shown. */
export function LearnerComments({
  comments,
  matches,
}: {
  comments: ReturnType<typeof useLearnerComments>;
  matches: (comment: LearnerComment) => boolean;
}) {
  const shown = comments.data?.items.filter(matches) ?? [];
  if (comments.error)
    return (
      <Notice tone="attention">
        Comments on this work could not be loaded. Reload to try again.
      </Notice>
    );
  if (!shown.length) return null;
  return (
    <>
      <h5>Comments from the teacher</h5>
      <RecordFacts
        items={shown.map((comment) => ({
          label: `${commentPlace(comment.anchor)} · ${comment.authorName}`,
          value: comment.comment,
        }))}
      />
    </>
  );
}
