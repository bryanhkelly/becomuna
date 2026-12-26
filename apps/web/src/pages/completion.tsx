import { CompletionPolicyPage } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { withReceipt } from '../lib/command-receipt';
import { useAdministrationForm } from '../lib/administration-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';

export function CompletionPage() {
  const { context, configured, client: api } = useApiContext();
  const [published, setPublished] = useState<unknown>();
  const [adopted, setAdopted] = useState<unknown>();
  const publication = useAdministrationForm({
    initial: {
      ownerId: context.organizationId,
      code: '',
      revision: '1',
      requiresCourseCompletion: false,
      requiresVerifiedTime: false,
      minimumVerifiedMinutes: '',
      rules: '{}',
    },
    draftKey: context.organizationId,
    validate: () => ({}),
    onAccepted: setPublished,
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/completion-policies', {
          headers: apiHeaders(context),
          body: {
            ownerId: draft.ownerId,
            code: draft.code,
            revision: Number(draft.revision),
            requiresCourseCompletion: draft.requiresCourseCompletion,
            requiresVerifiedTime: draft.requiresVerifiedTime,
            minimumVerifiedMinutes:
              Number(draft.minimumVerifiedMinutes) || null,
            rules: JSON.parse(draft.rules) as Record<string, unknown>,
            idempotencyKey,
          },
        }),
      ),
  });
  const adoption = useAdministrationForm({
    initial: { classId: '', policyId: '', validFrom: '' },
    validate: () => ({}),
    onAccepted: setAdopted,
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST(
          '/api/v1/classes/{classId}/completion-policy-adoptions',
          {
            params: { path: { classId: draft.classId } },
            headers: apiHeaders(context),
            body: {
              policyId: draft.policyId,
              ...(draft.validFrom
                ? { validFrom: new Date(draft.validFrom).toISOString() }
                : {}),
              idempotencyKey,
            },
          },
        ),
      ),
  });
  return (
    <CompletionPolicyPage
      frameId="main-content"
      connected={configured}
      publication={{
        ...publication,
        command: withReceipt(publication.command, published),
      }}
      adoption={{
        ...adoption,
        command: withReceipt(adoption.command, adopted),
      }}
    />
  );
}
