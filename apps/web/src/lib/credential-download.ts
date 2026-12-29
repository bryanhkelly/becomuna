import { useState } from 'react';
import { downloadVerifiedArtifact } from './artifact-download.js';
import { unwrap } from './api.js';
import type { LearnerCredential as Credential } from './learner-record-queries.js';
import { isQueryEpochCurrent, useQueryEpoch } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Downloads one current credential at a time, checking its integrity. */
export function useCredentialDownload(
  issuerId: string,
  operationId: string | undefined,
  refresh: () => Promise<void>,
  learnerId?: string,
) {
  const { client, headers } = useScopedSdk();
  const epoch = useQueryEpoch();
  const [downloadingId, setDownloadingId] = useState<string>();
  const [downloadError, setDownloadError] = useState<string>();

  async function download(item: Credential) {
    if (downloadingId || item.status !== 'current') return;
    setDownloadingId(item.id);
    setDownloadError(undefined);
    try {
      const artifact = unwrap(
        await client.GET(
          '/api/v1/issuers/{issuerId}/credentials/{issuanceId}/artifact',
          {
            headers,
            params: {
              path: { issuerId, issuanceId: item.id },
              query: {
                ...(operationId ? { operationId } : {}),
                ...(learnerId ? { learnerId } : {}),
              },
            },
          },
        ),
      );
      if (artifact.issuanceId !== item.id)
        throw new Error('Credential artifact mismatch.');
      await downloadVerifiedArtifact(artifact, () =>
        isQueryEpochCurrent(epoch),
      );
    } catch (error) {
      setDownloadError(
        error instanceof Error
          ? error.message
          : 'Unable to download the credential.',
      );
      void refresh();
    } finally {
      setDownloadingId(undefined);
    }
  }
  return { download, downloadingId, downloadError };
}
