import {
  Button,
  Notice,
  RecordFacts,
  Stack,
  TextAnnotationPanel,
  type TextAnnotationDraft,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { fileName } from '../lib/file-label.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { commentPlace } from '../lib/comment-text.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import type { StaffComment } from '../lib/submission-comments.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';
import { FeedbackInput } from './saved-comments.js';

const path =
  '/api/v1/classes/{classId}/submission-revisions/{revisionId}/comments';
const emptyDraft: TextAnnotationDraft = { range: null, comment: '' };

/** Comments on parts of one submission: words of the answer, or a file's page. */
export function SubmissionComments({
  classId,
  revisionId,
  responseText,
  attachments,
}: {
  classId: string;
  revisionId: string;
  responseText: string | null;
  attachments: readonly {
    assetId: string;
    contentType: string;
    fileName: string | null;
  }[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { classId, revisionId } };
  const [draft, setDraft] = useState(emptyDraft);
  const [owner] = useState(() => Symbol('submission-comment'));
  useUnsavedChangesRegistration(owner, Boolean(draft.comment.trim()));
  const mutation = useSdkMutation<{ commentId: string }>();
  const comments = useSdkQuery(
    `${scopeKey}:submission-comments:${classId}:${revisionId}`,
    (signal) =>
      iterateCollection<StaffComment>(
        async (cursor) =>
          unwrap(
            await client.GET(path, {
              headers,
              signal,
              params: {
                ...params,
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const items = comments.data?.items ?? [];
  const send = async (
    anchor: StaffComment['anchor'],
    comment: string,
    idempotencyKey: string,
  ) =>
    unwrap(
      await client.POST(path, {
        headers,
        params,
        body: { anchor, comment, idempotencyKey },
      }),
    );
  const range = draft.range;
  const fileComments = items.filter((item) => item.anchor.kind === 'file');
  const own = items.filter((item) => item.own);
  return (
    <Stack>
      {responseText ? (
        <TextAnnotationPanel
          text={responseText}
          items={items.flatMap((item) =>
            item.anchor.kind === 'text'
              ? [
                  {
                    id: item.id,
                    range: item.anchor,
                    comment: item.comment,
                    authorLabel: item.authorName,
                    recordedLabel: formatDateTime(item.createdAt),
                  },
                ]
              : [],
          )}
          value={draft}
          onChange={setDraft}
          canAnnotate
          pending={mutation.pending}
          loading={comments.loading && !comments.data}
          {...(comments.error
            ? {
                error: requestErrorMessage(
                  comments.error,
                  'Comments could not be loaded.',
                ),
              }
            : {})}
          onRetry={() => void comments.refetch()}
          onSave={() => {
            if (!range) return;
            void mutation.execute(
              (key) =>
                send({ kind: 'text', ...range }, draft.comment.trim(), key),
              {
                intent: JSON.stringify(draft),
                onAccepted: () => setDraft(emptyDraft),
                refresh: [comments.refetch],
              },
            );
          }}
        />
      ) : comments.error ? (
        <Notice tone="attention">
          Comments could not be loaded.{' '}
          <Button
            size="sm"
            type="button"
            variant="secondary"
            onClick={() => void comments.refetch()}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      {fileComments.length ? (
        <RecordFacts
          items={fileComments.map((item) => ({
            label: `${commentPlace(item.anchor)} · ${item.authorName}`,
            value: item.comment,
          }))}
        />
      ) : null}
      {attachments.length ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'assetId',
              label: 'File',
              type: 'select',
              required: true,
              options: attachments.map((file, index) => ({
                value: file.assetId,
                label: fileName(file, `Attachment ${String(index + 1)}`),
              })),
              initialValue: attachments[0]?.assetId ?? '',
            },
            {
              name: 'page',
              label: 'Page',
              type: 'number',
              description: 'Leave empty to comment on the whole file.',
              validate: (value) =>
                value === '' ||
                (Number.isInteger(value) &&
                  Number(value) >= 1 &&
                  Number(value) <= 10000)
                  ? undefined
                  : 'Enter a page number.',
            },
            {
              name: 'comment',
              label: 'Comment on the file',
              type: 'textarea',
              required: true,
              wide: true,
              validate: (value) =>
                formText(value).trim().length > 2000
                  ? 'Use 2,000 characters or fewer.'
                  : undefined,
              renderControl: ({ id, value, onChange, disabled }) => (
                <FeedbackInput
                  id={id}
                  value={formText(value)}
                  onChange={onChange}
                  disabled={disabled}
                />
              ),
            },
          ]}
          submitLabel="Add comment"
          successLabel="Comment added."
          renderResult={() => null}
          refresh={[comments.refetch]}
          onSubmit={(values) =>
            send(
              {
                kind: 'file',
                assetId: formText(values.assetId),
                ...(values.page === '' ? {} : { page: Number(values.page) }),
              },
              formText(values.comment).trim(),
              values.idempotencyKey,
            )
          }
        />
      ) : null}
      {own.length ? (
        <div className="action-row">
          {own.map((item) => (
            <Button
              key={item.id}
              size="sm"
              type="button"
              variant="outline"
              disabled={mutation.pending}
              onClick={() =>
                void mutation.execute(
                  async () =>
                    unwrap(
                      await client.DELETE(
                        '/api/v1/classes/{classId}/submission-comments/{commentId}',
                        {
                          headers,
                          params: { path: { classId, commentId: item.id } },
                        },
                      ),
                    ),
                  { intent: item.id, refresh: [comments.refetch] },
                )
              }
            >
              Remove “
              {item.comment.length > 40
                ? `${item.comment.slice(0, 39)}…`
                : item.comment}
              ”
            </Button>
          ))}
        </div>
      ) : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
      <Notice tone="info">
        {items.some((item) => item.shownToLearner)
          ? 'The learner and their guardians can see these comments.'
          : 'The learner and their guardians see comments once you release the grade or return the work.'}
      </Notice>
    </Stack>
  );
}
