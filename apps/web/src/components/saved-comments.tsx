import { Button, Select, Textarea } from '@becomuna/brentwood';
import { useState, type ComponentProps } from 'react';
import { unwrap } from '../lib/api.js';
import { withSavedComment } from '../lib/comment-text.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** Feedback a teacher writes, with the comments they keep to use again. */
export function FeedbackInput({
  value,
  onChange,
  disabled = false,
  ...field
}: Omit<ComponentProps<typeof Textarea>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosen, setChosen] = useState('');
  const mutation = useSdkMutation<{ id: string }>();
  const saved = useSdkQuery(`${scopeKey}:saved-comments`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/saved-comments', { headers, signal })),
  );
  const items = saved.data?.items ?? [];
  const comment = items.find((item) => item.id === chosen);
  const body = value.trim();
  const kept = items.some((item) => item.body === body);
  return (
    <div className="form-stack">
      <Textarea
        {...field}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="action-row">
        {items.length ? (
          <>
            <Select
              aria-label="Saved comments"
              value={comment?.id ?? ''}
              disabled={disabled || mutation.pending}
              onChange={(event) => setChosen(event.target.value)}
            >
              <option value="">Choose a saved comment</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.body.length > 80
                    ? `${item.body.slice(0, 79)}…`
                    : item.body}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              type="button"
              variant="secondary"
              disabled={!comment || disabled}
              onClick={() => {
                if (comment) onChange(withSavedComment(value, comment.body));
              }}
            >
              Insert
            </Button>
            <Button
              size="sm"
              type="button"
              variant="outline"
              disabled={!comment || disabled || mutation.pending}
              onClick={() =>
                void mutation.execute(
                  async () =>
                    unwrap(
                      await client.DELETE(
                        '/api/v1/me/saved-comments/{commentId}',
                        { headers, params: { path: { commentId: chosen } } },
                      ),
                    ),
                  { intent: `remove:${chosen}`, refresh: [saved.refetch] },
                )
              }
            >
              Forget this comment
            </Button>
          </>
        ) : null}
        <Button
          size="sm"
          type="button"
          variant="outline"
          disabled={
            !body ||
            body.length > 2000 ||
            kept ||
            !saved.data ||
            disabled ||
            mutation.pending
          }
          onClick={() =>
            void mutation.execute(
              async (idempotencyKey) =>
                unwrap(
                  await client.POST('/api/v1/me/saved-comments', {
                    headers,
                    body: { body, idempotencyKey },
                  }),
                ),
              { intent: `save:${body}`, refresh: [saved.refetch] },
            )
          }
        >
          {kept ? 'Kept to use again' : 'Keep to use again'}
        </Button>
      </div>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
    </div>
  );
}
