import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

import type {
  CredentialEligible,
  CredentialIssuance,
  CredentialPermission,
  CredentialScope,
  CredentialStatement,
  CredentialVersion,
  RequiredClass,
} from './credential-administration-model.js';

export * from './credential-administration-model.js';

export function useCredentialDefinitions(
  scope: CredentialScope,
  permission: CredentialPermission,
  enabled = true,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:credential-definitions:${scope.kind}:${scope.id}:${permission}`,
    (signal) =>
      iterateCollection<CredentialVersion>(
        async (cursor) => {
          const query = {
            permission,
            limit: 50,
            ...(cursor ? { cursor } : {}),
          };
          return scope.kind === 'class'
            ? unwrap(
                await client.GET(
                  '/api/v1/classes/{classId}/credential-versions',
                  {
                    headers,
                    signal,
                    params: { path: { classId: scope.id }, query },
                  },
                ),
              )
            : unwrap(
                await client.GET(
                  '/api/v1/deployments/{deploymentId}/credential-versions',
                  {
                    headers,
                    signal,
                    params: { path: { deploymentId: scope.id }, query },
                  },
                ),
              );
        },
        { maxPages: 20, signal },
      ),
  );
}

export function useCredentialIssuances(
  scope: CredentialScope,
  permission: 'issue_learning_credential' | 'revoke_learning_credential',
  enabled = true,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:credential-issuances:${scope.kind}:${scope.id}:${permission}`,
    (signal) =>
      iterateCollection<CredentialIssuance>(
        async (cursor) => {
          const query = {
            permission,
            limit: 50,
            ...(cursor ? { cursor } : {}),
          };
          return scope.kind === 'class'
            ? unwrap(
                await client.GET(
                  '/api/v1/classes/{classId}/credential-issuances',
                  {
                    headers,
                    signal,
                    params: { path: { classId: scope.id }, query },
                  },
                ),
              )
            : unwrap(
                await client.GET(
                  '/api/v1/deployments/{deploymentId}/credential-issuances',
                  {
                    headers,
                    signal,
                    params: { path: { deploymentId: scope.id }, query },
                  },
                ),
              );
        },
        { maxPages: 20, signal },
      ),
  );
}

export function useCredentialEligibility(
  scope: CredentialScope,
  versionId: string | undefined,
  enabled = true,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:credential-eligibility:${scope.kind}:${scope.id}:${versionId ?? ''}`,
    (signal) =>
      iterateCollection<CredentialEligible>(
        async (cursor) => {
          const query = { limit: 50, ...(cursor ? { cursor } : {}) };
          if (scope.kind === 'class')
            return unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/credential-eligible-outcomes',
                {
                  headers,
                  signal,
                  params: { path: { classId: scope.id }, query },
                },
              ),
            );
          if (!versionId) throw new Error('Select a published credential.');
          return unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-eligible-enrollments',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId: scope.id },
                  query: { ...query, versionId },
                },
              },
            ),
          );
        },
        { maxPages: 20, signal },
      ),
  );
}

export function useDeploymentCredentialClasses(
  deploymentId: string,
  enabled = true,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:credential-classes:${deploymentId}`,
    (signal) =>
      iterateCollection<RequiredClass>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-classes',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId },
                  query: {
                    permission: 'author_learning_credential',
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
}

type Draft = {
  definitionId?: string;
  title: string;
  revision: number;
  kind: 'completion_certificate' | 'digital_badge';
  idempotencyKey: string;
} & CredentialStatement;
type Evidence = {
  requiredClassIds: string[];
  minimumVerifiedMinutes: number | null;
};
type Issue = {
  versionId: string;
  eligibleId: string;
  priorIssuanceId: string | null;
  idempotencyKey: string;
};

/** Scope-specific transport only: server-side eligibility and authorization remain authoritative. */
export function useCredentialCommands(scope: CredentialScope) {
  const { client, headers } = useScopedSdk();
  return {
    async createDraft(body: Draft, evidence?: Evidence) {
      if (scope.kind === 'class')
        return unwrap(
          await client.POST('/api/v1/classes/{classId}/credential-versions', {
            headers,
            params: { path: { classId: scope.id } },
            body,
          }),
        );
      if (!evidence) throw new Error('Select the required program evidence.');
      return unwrap(
        await client.POST(
          '/api/v1/deployments/{deploymentId}/credential-versions',
          {
            headers,
            params: { path: { deploymentId: scope.id } },
            body: { ...body, ...evidence },
          },
        ),
      );
    },
    async transition(versionId: string, state: 'published' | 'retired') {
      return scope.kind === 'class'
        ? unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
              {
                headers,
                params: { path: { classId: scope.id, versionId } },
                body: { state },
              },
            ),
          )
        : unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/credential-versions/{versionId}/transition',
              {
                headers,
                params: { path: { deploymentId: scope.id, versionId } },
                body: { state },
              },
            ),
          );
    },
    async issue({ eligibleId, ...body }: Issue) {
      return scope.kind === 'class'
        ? unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/credential-issuances',
              {
                headers,
                params: { path: { classId: scope.id } },
                body: { ...body, outcomeId: eligibleId },
              },
            ),
          )
        : unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/credential-issuances',
              {
                headers,
                params: { path: { deploymentId: scope.id } },
                body: { ...body, enrollmentId: eligibleId },
              },
            ),
          );
    },
    async revoke(issuanceId: string, reason: string) {
      return scope.kind === 'class'
        ? unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/credential-issuances/{issuanceId}/revoke',
              {
                headers,
                params: { path: { classId: scope.id, issuanceId } },
                body: { reason },
              },
            ),
          )
        : unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/credential-issuances/{issuanceId}/revoke',
              {
                headers,
                params: { path: { deploymentId: scope.id, issuanceId } },
                body: { reason },
              },
            ),
          );
    },
  };
}
