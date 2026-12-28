import { Button, Notice } from '@becomuna/brentwood';
import { useState } from 'react';
import {
  downloadVerifiedArtifact,
  type VerifiedArtifact,
} from '../lib/artifact-download.js';
import { unwrap } from '../lib/api.js';
import { isQueryEpochCurrent, useQueryEpoch } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

function FileButton({
  label,
  load,
}: {
  label: string;
  load: () => Promise<VerifiedArtifact>;
}) {
  const epoch = useQueryEpoch();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  async function download() {
    if (loading) return;
    setLoading(true);
    setError(undefined);
    try {
      await downloadVerifiedArtifact(await load(), () =>
        isQueryEpochCurrent(epoch),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The file could not be downloaded.',
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          loading={loading}
          onClick={() => void download()}
        >
          {label}
        </Button>
      </span>
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </>
  );
}

/** An issued transcript or diploma as a PDF. */
export function RecordFileButton({
  issuanceId,
  label,
}: {
  issuanceId: string;
  label: string;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <FileButton
      label={label}
      load={async () =>
        unwrap(
          await client.GET('/api/v1/academic-records/{issuanceId}/file', {
            headers,
            params: { path: { issuanceId } },
          }),
        )
      }
    />
  );
}

/** A released copy as a PDF. The school sees that it was opened. */
export function ReleasedFileButton({
  releaseId,
  label,
}: {
  releaseId: string;
  label: string;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <FileButton
      label={label}
      load={async () =>
        unwrap(
          await client.POST('/api/v1/credential-releases/{releaseId}/file', {
            headers,
            params: { path: { releaseId } },
            body: {},
          }),
        )
      }
    />
  );
}
