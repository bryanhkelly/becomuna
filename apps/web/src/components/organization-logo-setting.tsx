import {
  Button,
  DocumentUploadField,
  Inline,
  Notice,
  Panel,
  QueryState,
  Stack,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { putToStorage, unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { runDocumentUpload, uploadFailed } from '../lib/document-upload.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const logoPath = '/api/v1/organizations/{organizationId}/logo' as const;
const types = ['image/png', 'image/jpeg'] as const;
const maxBytes = 1_048_576;

/** Why a chosen file cannot be a logo, before anything is sent. */
export function logoFileError(file: File | null): string | undefined {
  if (!file) return 'Choose a picture.';
  if (!types.some((type) => type === file.type))
    return 'Choose a PNG or JPEG picture.';
  return file.size > maxBytes ? 'Choose a picture up to 1 MB.' : undefined;
}

/** The logo that new certificates carry. */
export function OrganizationLogoSetting({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId };
  const read = async (signal?: AbortSignal) =>
    unwrap(
      await client.GET(logoPath, {
        headers,
        ...(signal ? { signal } : {}),
        params: { path },
      }),
    );
  const saved = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:logo`,
    read,
  );
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const upload = useSdkMutation<unknown>(`${organizationId}:logo`);
  const remove = useSdkMutation<unknown>(`${organizationId}:logo-removal`);
  const [openError, setOpenError] = useState<string>();
  const busy = upload.pending || remove.pending;
  const logo = saved.data?.logo;

  const choose = (next: File | null) => {
    setFile(next);
    setFileError(undefined);
    setProgress({ kind: 'idle' });
  };
  const save = () => {
    const problem = logoFileError(file);
    setFileError(problem);
    if (problem || !file) return;
    void upload.execute(
      async (idempotencyKey) => {
        try {
          return await runDocumentUpload(
            file,
            {
              transfer: putToStorage,
              reserve: async (sha256) =>
                unwrap(
                  await client.POST(`${logoPath}/uploads`, {
                    headers,
                    params: { path },
                    body: {
                      idempotencyKey,
                      fileName: file.name.trim(),
                      contentType: file.type as (typeof types)[number],
                      size: file.size,
                      sha256,
                    },
                  }),
                ),
              finish: async (reserved) =>
                unwrap(
                  await client.POST(`${logoPath}/uploads/{uploadId}/finish`, {
                    headers,
                    params: { path: { ...path, uploadId: reserved.uploadId } },
                  }),
                ),
            },
            setProgress,
          );
        } catch (error) {
          setProgress(uploadFailed(error));
          throw error;
        }
      },
      {
        intent: `${file.name}:${file.size}:${file.lastModified}`,
        onAccepted: () => setFile(null),
        refresh: [saved.refetch],
      },
    );
  };
  // The link lasts a minute, so each opening asks for a new one. The tab opens
  // first so a popup blocker allows it.
  const open = () => {
    setOpenError(undefined);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    void read()
      .then((fresh) => {
        const url = fresh.logo?.url;
        if (!url) throw new Error('The logo could not be opened.');
        if (tab) tab.location.href = url;
        else window.location.assign(url);
      })
      .catch((error: unknown) => {
        tab?.close();
        setOpenError(
          requestErrorMessage(error, 'The logo could not be opened.'),
        );
      });
  };
  return (
    <Panel
      title="Certificate logo"
      description="Appears at the top of certificates issued from now on. Certificates already issued keep the logo they were issued with."
    >
      <QueryState
        state={queryView(saved, 'Loading the logo.')}
        onRetry={() => void saved.refetch()}
      >
        <Stack>
          <DocumentUploadField
            label={logo ? 'Replace the logo' : 'Logo'}
            file={file}
            onFileChange={choose}
            accept={types.join(',')}
            fileDescription="A PNG or JPEG picture, up to 1 MB. It is checked for malware before it is used."
            fileError={fileError}
            currentFile={logo ? { name: logo.name } : undefined}
            progress={progress}
            disabled={busy}
          />
          {remove.error ? (
            <Notice tone="danger">
              {requestErrorMessage(
                remove.error,
                'The logo could not be removed.',
              )}
            </Notice>
          ) : null}
          {openError ? <Notice tone="danger">{openError}</Notice> : null}
          <Inline>
            <Button onClick={save} disabled={busy || !file}>
              Save logo
            </Button>
            {logo ? (
              <>
                <Button variant="outline" onClick={open} disabled={busy}>
                  Open logo
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void remove.execute(
                      async () =>
                        unwrap(
                          await client.DELETE(logoPath, {
                            headers,
                            params: { path },
                          }),
                        ),
                      {
                        onAccepted: () => setProgress({ kind: 'idle' }),
                        refresh: [saved.refetch],
                      },
                    )
                  }
                >
                  Remove logo
                </Button>
              </>
            ) : null}
          </Inline>
        </Stack>
      </QueryState>
    </Panel>
  );
}
