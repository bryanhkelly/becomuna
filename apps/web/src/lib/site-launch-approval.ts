import type {
  LaunchApprovalPanelProps,
  LaunchApprovalStatus,
} from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { commandState, queryView } from './page-state.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkMutation } from './use-sdk-mutation.js';

const approvalPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-approval' as const;

export type SiteLaunchApproval =
  paths[typeof approvalPath]['get']['responses'][200]['content']['application/json'];

const siteKindLabels: Record<string, string> = {
  physical: 'In person',
  virtual: 'Online',
  hybrid: 'Hybrid',
};

/** The approval as Brentwood shows it. Timestamps stay ISO 8601: Brentwood
 * renders them in the viewer's time zone. */
export function launchApprovalStatus(
  approval: SiteLaunchApproval,
): LaunchApprovalStatus {
  return {
    state: approval.state,
    siteName: approval.siteName,
    organizationName: approval.organizationName,
    siteKind: siteKindLabels[approval.siteKind] ?? approval.siteKind,
    timezone: approval.timezone,
    requestedAt: approval.requestedAt,
    requestedBy: approval.requestedBy,
    decidedAt: approval.decidedAt,
    decidedBy: approval.decidedBy,
    note: approval.note,
    authorization: approval.authorization
      ? {
          issuer: approval.authorization.issuer,
          validFrom: approval.authorization.validFrom,
          validTo: approval.authorization.validTo,
        }
      : null,
  };
}

/** One site's launch approval for its own leaders: the read, and asking a
 * platform administrator to approve. Only organization managers ask. */
export function useSiteLaunchApproval(
  organizationId: string,
  operationId: string,
  siteId: string,
  options: { enabled: boolean; canRequest: boolean },
): LaunchApprovalPanelProps {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, operationId, siteId };
  const ready = options.enabled && Boolean(operationId);
  const approval = useSdkQuery(
    `${scopeKey}:site-launch-approval:${organizationId}:${operationId}:${siteId}:${ready}`,
    async (signal) => {
      if (!ready) return null;
      return unwrap(
        await client.GET(approvalPath, { headers, signal, params: { path } }),
      );
    },
  );
  const mutation = useSdkMutation<SiteLaunchApproval>();
  const onRequest = () => {
    void mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(`${approvalPath}/requests`, {
            headers,
            params: { path },
            body: { idempotencyKey },
          }),
        ),
      { refresh: [approval.refetch], intent: `launch-approval:${siteId}` },
    );
  };
  return {
    state: queryView(approval, 'Loading launch approval.'),
    onRetry: () => void approval.refetch(),
    ...(approval.data ? { status: launchApprovalStatus(approval.data) } : {}),
    canRequest: options.canRequest,
    request: commandState(
      mutation,
      'Your request was sent to a Becomuna administrator.',
      'The request could not be sent.',
    ),
    onRequest,
  };
}
