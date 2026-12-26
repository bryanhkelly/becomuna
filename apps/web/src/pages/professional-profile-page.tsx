import {
  ProfessionalProfilePage as ProfessionalProfileView,
  type ProfessionalProfileDraft,
} from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useAdministrationForm } from '../lib/administration-form.js';
import { queryView } from '../lib/page-state.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useUrlChoice } from '../lib/url-state.js';
import { ProfessionalProfilePublication } from '../components/professional-profile-publication.js';

const tabs = ['overview', 'edit', 'publication'] as const;

const noTab = () => {};

export function ProfessionalProfilePage() {
  const { session, scopeKey } = useSession();
  return isPersonalContext(session) ? (
    <ProfileEditor key={scopeKey} />
  ) : (
    <ProfessionalProfileView
      frameId="main-content"
      presentation="editor"
      state={{
        kind: 'restricted',
        message:
          'Restore your own account context to manage your professional profile.',
      }}
      selectedTab="edit"
      onTabChange={noTab}
    />
  );
}

function ProfileEditor() {
  const { client, scopeKey } = useScopedSdk();
  const [tab, setTab] = useUrlChoice('tab', tabs, 'overview');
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
  const form = useAdministrationForm<ProfessionalProfileDraft>({
    initial: {
      displayName: current?.displayName ?? '',
      title: current?.title ?? '',
      biography: current?.biography ?? '',
      expertise: current?.expertise.join('\n') ?? '',
    },
    // A saved version starts a new draft from the stored profile.
    draftKey: current?.id ?? 'new',
    // The page checks required fields and topic limits before saving.
    validate: () => ({}),
    accepted: 'Professional profile saved.',
    submit: async (draft, idempotencyKey) => {
      const displayName = draft.displayName.trim();
      const title = draft.title.trim();
      const expertise = draft.expertise
        .split('\n')
        .map((topic) => topic.trim())
        .filter(Boolean);
      if (
        !displayName ||
        displayName.length > 200 ||
        !title ||
        title.length > 200 ||
        draft.biography.length > 4000 ||
        expertise.length > 20 ||
        expertise.some((topic) => topic.length > 100)
      ) {
        throw new Error(
          'Check the name, title, biography and expertise limits.',
        );
      }
      return unwrap(
        await client.POST('/api/v1/me/professional-profile/versions', {
          body: {
            expectedVersionId: current?.id ?? null,
            displayName,
            title,
            biography: draft.biography,
            expertise,
            idempotencyKey,
          },
        }),
      );
    },
    refresh: [profile.refetch],
  });
  const view = queryView(profile, 'Loading your profile.');
  const command = form.command;
  return (
    <ProfessionalProfileView
      frameId="main-content"
      state={
        view.kind === 'ready'
          ? current
            ? {
                kind: 'ready',
                profile: {
                  name: current.displayName,
                  subtitle: current.title,
                  biography: current.biography,
                  expertise: current.expertise,
                  status: { label: 'Private version', tone: 'neutral' },
                },
              }
            : { kind: 'ready' }
          : view.kind === 'loading'
            ? { kind: 'loading' }
            : {
                kind: 'error',
                message: requestErrorMessage(
                  profile.error,
                  'This information could not be loaded.',
                ),
              }
      }
      onRetry={() => void profile.refetch()}
      draft={form.draft}
      onDraftChange={form.onDraftChange}
      onSave={form.onSubmit}
      saving={command.kind === 'pending'}
      dirty={Boolean(form.dirty)}
      {...(current
        ? { revisionLabel: `Current saved version: ${current.revision}.` }
        : {})}
      {...(command.kind === 'failed' ? { saveError: command.detail } : {})}
      {...(command.kind === 'accepted' ? { savedMessage: command.detail } : {})}
      {...(current
        ? {
            publication: (
              <ProfessionalProfilePublication
                profileVersionId={current.id}
                revision={current.revision}
              />
            ),
          }
        : {})}
      selectedTab={tab}
      onTabChange={(id) => {
        const next = tabs.find((item) => item === id);
        if (next) setTab(next);
      }}
    />
  );
}
