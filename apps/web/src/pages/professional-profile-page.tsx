import {
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function ProfileEditor() {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const profile = useSdkQuery(
    `${scopeKey}:professional-profile`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/professional-profile', {
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const current = profile.data?.profile;
  return (
    <WorkspacePanel
      title="Professional information"
      description="Maintain one personal profile across your institutional relationships."
    >
      <QueryState
        loading={profile.loading ? 'Loading your profile.' : undefined}
        error={
          profile.error instanceof Error ? profile.error.message : undefined
        }
        onRetry={() => void profile.refetch()}
      >
        {!profile.loading && !profile.error && profile.data ? (
          <>
            <WorkspaceNotice tone="info">
              {current
                ? `Current saved version: ${current.revision}.`
                : 'You have not created a professional profile yet.'}{' '}
              Saving creates a private version. It does not publish this
              information or change your teaching assignments.
            </WorkspaceNotice>
            <OperationForm
              key={current?.id ?? 'new'}
              fields={[
                {
                  name: 'displayName',
                  label: 'Professional name',
                  initialValue: current?.displayName ?? '',
                  required: true,
                },
                {
                  name: 'title',
                  label: 'Professional title',
                  initialValue: current?.title ?? '',
                  required: true,
                },
                {
                  name: 'biography',
                  label: 'Biography',
                  type: 'textarea',
                  description: 'Up to 4,000 characters.',
                  initialValue: current?.biography ?? '',
                },
                {
                  name: 'expertise',
                  label: 'Areas of expertise',
                  type: 'textarea',
                  description: 'One per line, up to 20 topics.',
                  initialValue: current?.expertise.join('\n') ?? '',
                },
              ]}
              submitLabel="Save profile version"
              successLabel="Professional profile saved."
              renderResult={() => null}
              onSubmit={async (values) => {
                const displayName = formText(values['displayName']).trim();
                const title = formText(values['title']).trim();
                const biography = formText(values['biography']);
                const expertise = formText(values['expertise'])
                  .split('\n')
                  .map((topic) => topic.trim())
                  .filter(Boolean);
                if (
                  !displayName ||
                  displayName.length > 200 ||
                  !title ||
                  title.length > 200 ||
                  biography.length > 4000 ||
                  expertise.length > 20 ||
                  expertise.some((topic) => topic.length > 100)
                ) {
                  throw new Error(
                    'Check the name, title, biography and expertise limits.',
                  );
                }
                return unwrap(
                  await client.POST(
                    '/api/v1/me/professional-profile/versions',
                    {
                      body: {
                        expectedVersionId: current?.id ?? null,
                        displayName,
                        title,
                        biography,
                        expertise,
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                );
              }}
              onSuccess={() => void profile.refetch()}
            />
          </>
        ) : null}
      </QueryState>
    </WorkspacePanel>
  );
}

export function ProfessionalProfilePage() {
  const { session, scopeKey } = useSession();
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="My professional profile"
        subtitle="Your reusable professional identity, independent of teaching assignments."
      />
      {isPersonalContext(session) ? (
        <ProfileEditor key={scopeKey} />
      ) : (
        <WorkspaceNotice tone="info">
          Restore your own account context to manage your professional profile.
        </WorkspaceNotice>
      )}
    </PageFrame>
  );
}
