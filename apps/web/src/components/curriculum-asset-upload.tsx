import {
  Button,
  DocumentUploadField,
  Notice,
  Stack,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { apiHeaders, putToStorage } from '../lib/api.js';
import { uploadDocument, uploadFailed } from '../lib/document-upload.js';
import { useApiContext } from '../lib/api-context.js';

export function CurriculumAssetUpload({
  onActivated,
}: {
  onActivated: (assetId: string) => void;
}) {
  const { context, client: api } = useApiContext();
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const [error, setError] = useState('');
  const [assetId, setAssetId] = useState('');
  const command = useRef<string>('');
  const busy = useRef(false);
  const uploadController = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => uploadController.current?.abort(),
    [context.operationId],
  );

  async function upload() {
    if (!file || !context.operationId || busy.current) {
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    setAssetId('');
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      const contentType = file.type;
      if (file.size < 1 || file.size > 104857600 || !contentType) {
        throw new Error(
          'Select a nonempty file with a recognized type, up to 100 MiB.',
        );
      }
      const headers = apiHeaders(context);
      const operationId = context.operationId;
      if (!command.current) command.current = crypto.randomUUID();
      const idempotencyKey = command.current;
      const activated = await uploadDocument(api, headers, {
        operationId,
        file,
        idempotencyKey,
        contentType,
        purpose: {},
        scans: true,
        transfer: putToStorage,
        signal: controller.signal,
        onProgress: (value) => {
          if (!controller.signal.aborted) setProgress(value);
        },
      });
      controller.signal.throwIfAborted();
      if (!activated.assetId) throw new Error('The file was not activated.');
      setAssetId(activated.assetId);
      onActivated(activated.assetId);
    } catch (caught) {
      setProgress(
        controller.signal.aborted ? { kind: 'idle' } : uploadFailed(caught),
      );
      setError(
        controller.signal.aborted
          ? 'Upload stopped. Retry the same file to recover any accepted steps.'
          : caught instanceof Error
            ? caught.message
            : 'Upload failed.',
      );
    } finally {
      if (uploadController.current === controller)
        uploadController.current = undefined;
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Stack>
      <DocumentUploadField
        label="Curriculum file"
        file={file ?? null}
        disabled={pending}
        progress={progress}
        fileDescription="Up to 100 MB. Files are checked for malware before they are kept."
        onFileChange={(selected) => {
          setFile(selected ?? undefined);
          command.current = '';
          setAssetId('');
          setError('');
          setProgress({ kind: 'idle' });
        }}
      />
      <Button
        type="button"
        disabled={!file || !context.operationId || pending || Boolean(assetId)}
        loading={pending}
        onClick={() => void upload()}
      >
        Upload and activate
      </Button>
      {pending &&
      (progress.kind === 'preparing' || progress.kind === 'uploading') ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => uploadController.current?.abort()}
        >
          Cancel upload
        </Button>
      ) : null}
      {!context.operationId ? <p>Choose a school or program first.</p> : null}
      {assetId ? (
        <Notice tone="success" announcement="polite">
          Asset activated. Grant content rights separately before use.
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      ) : null}
      {assetId ? <p>Activated asset: {assetId}</p> : null}
    </Stack>
  );
}
