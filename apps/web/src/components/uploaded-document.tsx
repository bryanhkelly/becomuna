import {
  Button,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { messageOf } from '../lib/error-message.js';
import { fileName } from '../lib/file-label.js';
import { formatDate } from '../lib/format.js';
import { openUploadedDocument } from '../lib/my-documents.js';
import { scopedResourceKey, useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DocumentUploadForm } from './document-choice.js';

/** Opens one version of an uploaded document, and says so when it cannot. */
export function useOpenUploadedDocument() {
  const { client, headers } = useScopedSdk();
  const [problem, setProblem] = useState('');
  const open = async (versionId: string) => {
    setProblem('');
    try {
      await openUploadedDocument(versionId, { client, headers });
    } catch (cause) {
      setProblem(
        messageOf(cause, 'The document could not be opened. Try again.'),
      );
    }
  };
  return { open, problem };
}

/** Every version of a document the reader uploaded, newest first. */
export function useUploadedDocumentVersions(versionId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    versionId !== undefined,
    scopedResourceKey(scopeKey, 'uploaded-document', [versionId ?? '']),
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/files/document-versions/{versionId}', {
          headers,
          signal,
          params: { path: { versionId: versionId ?? '' } },
        }),
      ),
  );
}

/** The versions of a document the reader uploaded, and a way to add one. */
export function UploadedDocumentVersions({
  versionId,
  organizationId,
  onAdded,
}: {
  versionId: string;
  organizationId: string;
  onAdded: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const { open, problem } = useOpenUploadedDocument();
  const versions = useUploadedDocumentVersions(versionId);
  const { data, refetch } = versions;
  const newest = data?.items[0];
  return (
    <QueryState
      loading={versions.loading && !data ? 'Loading versions.' : undefined}
      error={
        versions.error instanceof Error ? versions.error.message : undefined
      }
      onRetry={() => void refetch().catch(() => undefined)}
    >
      <Stack>
        <RecordList label="Versions" presentation="plain">
          {(data?.items ?? []).map((item) => (
            <RecordRow
              key={item.versionId}
              title={`Version ${item.revision}`}
              detail={`${fileName(item, 'File')}. Added ${formatDate(item.addedAt)}`}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Open version ${item.revision}`}
                  onClick={() => void open(item.versionId)}
                >
                  Open
                </Button>
              }
            />
          ))}
        </RecordList>
        {data && !data.complete ? (
          <Notice tone="info">Only the newest 100 versions are shown.</Notice>
        ) : null}
        {problem ? <Notice tone="danger">{problem}</Notice> : null}
        {data?.canAddVersion && newest ? (
          adding ? (
            <DocumentUploadForm
              key={newest.versionId}
              organizationId={organizationId}
              relatedId={data.operationId}
              value={newest.versionId}
              startAsVersion
              submitLabel="Add this version"
              onAdded={() => {
                setAdding(false);
                void refetch().catch(() => undefined);
                onAdded();
              }}
            />
          ) : (
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setAdding(true)}
              >
                Add a newer version
              </Button>
            </div>
          )
        ) : null}
      </Stack>
    </QueryState>
  );
}
