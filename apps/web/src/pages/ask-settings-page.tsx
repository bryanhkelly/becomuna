import {
  AskSettingsPage as AskSettingsView,
  type AskSettingsDraft,
} from '@becomuna/brentwood/pages';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { askProviderName, type AskSettings } from '../lib/ask.js';
import { refreshAskStatus } from '../lib/ask-resources.js';
import { formatDateTime } from '../lib/format.js';
import {
  invalidateSdkResource,
  scopedResourceKey,
  useSdkQuery,
} from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const nothing: AskSettingsDraft = {
  provider: '',
  model: '',
  childDetails: false,
};

function savedModel(settings: AskSettings | undefined, provider: string) {
  return (
    settings?.providers.find((row) => row.provider === provider)?.model ?? ''
  );
}

/** Platform administrators choose the AI provider behind Ask. */
export function AskSettingsPage() {
  const { client, scopeKey } = useScopedSdk();
  const query = useSdkQuery(
    scopedResourceKey(scopeKey, 'ask-settings', []),
    async (signal) =>
      unwrap(await client.GET('/api/v1/platform/ask-settings', { signal })),
  );
  const saved = query.data;
  const form = useAdministrationForm<AskSettingsDraft>({
    initial: saved
      ? {
          provider: saved.provider,
          model: savedModel(saved, saved.provider),
          childDetails: saved.childDetails,
        }
      : nothing,
    draftKey: `ask-settings:${saved?.version ?? ''}`,
    // A new version is the result of saving, not another form.
    commandScope: 'ask-settings',
    accepted: 'Ask settings saved.',
    validate: (draft) =>
      formErrors({
        provider: requiredError(draft.provider),
        model:
          requiredError(draft.model.trim()) ??
          (/\s/.test(draft.model.trim())
            ? 'Enter the model name without spaces.'
            : undefined),
        childDetails: undefined,
      }),
    submit: async (draft) => {
      if (!saved) throw new Error('Load the settings first.');
      return unwrap(
        await client.PUT('/api/v1/platform/ask-settings', {
          body: {
            expectedVersion: saved.version,
            provider: draft.provider,
            childDetails: draft.childDetails,
            models: [{ provider: draft.provider, model: draft.model.trim() }],
          },
        }),
      );
    },
    refresh: [
      () => invalidateSdkResource(scopeKey, 'ask-settings'),
      () => refreshAskStatus(scopeKey),
    ],
  });
  const latest = saved?.changes[0];
  return (
    <AskSettingsView
      frameId="main-content"
      providers={(saved?.providers ?? []).map((row) => ({
        id: row.provider,
        name: askProviderName(row.provider),
        connected: row.connected,
        ...(row.model ? { model: row.model } : {}),
      }))}
      {...(saved ? { activeProvider: saved.provider } : {})}
      settings={{
        ...form,
        onDraftChange: (next) =>
          form.onDraftChange(
            next.provider === form.draft.provider
              ? next
              : { ...next, model: savedModel(saved, next.provider) },
          ),
      }}
      {...(latest?.changedBy
        ? {
            lastChanged: `Last changed by ${latest.changedBy}, ${formatDateTime(latest.changedAt)}`,
          }
        : {})}
      loading={query.loading && !saved}
      {...(query.error != null && !saved
        ? {
            loadFailure: {
              message: requestErrorMessage(
                query.error,
                'Ask settings did not load.',
              ),
              onRetry: () => void query.refetch(),
            },
          }
        : {})}
    />
  );
}
