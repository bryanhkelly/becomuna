import { Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { formText, OperationForm } from '../operation-form.js';

/** Says why a message is being reported, or hidden by a moderator. */
export function MessageReasonForm({
  command,
  threadId,
  messageId,
  onDone,
}: {
  command: 'report' | 'hide';
  threadId: string;
  messageId: string;
  onDone?: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const hide = command === 'hide';
  return (
    <Stack>
      <OperationForm
        compact
        fields={[
          {
            name: 'reason',
            label: hide
              ? 'Moderation reason'
              : 'What is wrong with this message?',
            type: 'textarea',
            required: true,
          },
        ]}
        submitLabel={hide ? 'Hide message' : 'Send report'}
        {...(hide
          ? { submitTone: 'danger' as const }
          : {
              successLabel:
                'Reported. People who manage your organization will review it.',
            })}
        onSubmit={async (values) => {
          const reason = formText(values['reason']).trim();
          const params = { path: { threadId, messageId } };
          return hide
            ? unwrap(
                await client.POST(
                  '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/moderation',
                  {
                    headers,
                    params,
                    body: {
                      reason,
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            : unwrap(
                await client.POST(
                  '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/report',
                  { headers, params, body: { reason } },
                ),
              );
        }}
        onSuccess={() => onDone?.()}
      />
    </Stack>
  );
}
