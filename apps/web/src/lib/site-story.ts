import type { PageCommandState } from '@becomuna/brentwood';
import type { LaunchSiteStory } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { unwrap } from './api.js';
import { commandState } from './page-state.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkMutation } from './use-sdk-mutation.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

const storyPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story' as const;
const consentPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story-consent' as const;

/** Whether the site's Site Story may be reused as website copy (0179). */
export function useSiteStoryConsent(scope: SiteScope, enabled: boolean) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const consent = useSdkQuery(
    `${scopeKey}:site-story-consent:${scope.siteId}:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(consentPath, {
              headers,
              signal,
              params: { path: scope },
            }),
          )
        : null,
  );
  const granted = consent.data?.granted === true;
  const record = useSdkMutation<{ granted: boolean }>();
  const onChange = (next: boolean) =>
    void record.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(consentPath, {
            headers,
            params: { path: scope },
            body: { granted: next, idempotencyKey },
          }),
        ),
      {
        // Each decision follows the one it changes, so returning to an
        // earlier choice records a new decision instead of replaying it.
        intent: JSON.stringify([consent.data?.consentId ?? null, next]),
        refresh: [consent.refetch],
      },
    );
  const state: PageCommandState = commandState(
    record,
    granted ? 'Site Story reuse recorded.' : 'Site Story reuse revoked.',
  );
  return { loaded: !!consent.data, granted, onChange, state };
}

/** The site's story in its own words (0181), or '' when none is saved. */
export function useSavedSiteStory(scope: SiteScope, enabled: boolean) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const story = useSdkQuery(
    `${scopeKey}:site-story:${scope.siteId}:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(storyPath, {
              headers,
              signal,
              params: { path: scope },
            }),
          )
        : null,
  );
  return { loaded: !!story.data, saved: story.data?.story ?? '', story };
}

/** Launch Studio's Site Story panel: the story, its save and its reuse consent. */
export function useLaunchSiteStory(
  scope: SiteScope,
  enabled: boolean,
): LaunchSiteStory | undefined {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const { loaded, saved, story } = useSavedSiteStory(scope, enabled);
  const consent = useSiteStoryConsent(scope, enabled);
  const [draft, setDraft] = useState<{ base: string; value: string }>();
  const value = draft && draft.base === saved ? draft.value : saved;
  const save = useSdkMutation<unknown>();
  if (!loaded || !consent.loaded) return undefined;
  return {
    value,
    onChange: (next) => setDraft({ base: saved, value: next }),
    canSave: value.trim() !== saved && value.trim().length <= 2000,
    onSave: () =>
      void save.execute(
        async () =>
          unwrap(
            await client.PUT(storyPath, {
              headers,
              params: { path: scope },
              body: { story: value.trim() || null },
            }),
          ),
        { intent: value.trim(), refresh: [story.refetch] },
      ),
    save: commandState(save, 'Site story saved.'),
    consent: consent.granted,
    onConsentChange: consent.onChange,
    consentState: consent.state,
  };
}
