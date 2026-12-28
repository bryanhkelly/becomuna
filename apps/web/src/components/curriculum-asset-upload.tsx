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
import {
  curriculumManifestMaximumBytes,
  inspectCurriculumManifest,
} from '../lib/curriculum-import-preview.js';

export function CurriculumAssetUpload({
  onActivated,
  manifest = false,
}: {
  onActivated: (assetId: string) => void;
  manifest?: boolean;
}) {
  const { context, client: api } = useApiContext();
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const [error, setError] = useState('');
  const [assetId, setAssetId] = useState('');
  const [preview, setPreview] =
    useState<ReturnType<typeof inspectCurriculumManifest>>();
  const command = useRef<string>('');
  const busy = useRef(false);
  const uploadController = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => uploadController.current?.abort(),
    [context.operationId],
  );

  async function inspect() {
    if (!file || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    setPreview(undefined);
    try {
      if (
        file.size < 1 ||
        file.size > curriculumManifestMaximumBytes ||
        !file.name.toLowerCase().endsWith('.json')
      ) {
        throw new Error('Select a nonempty JSON plan up to 8 MB.');
      }
      setPreview(inspectCurriculumManifest(await file.text()));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Inspection failed.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function upload() {
    if (
      !file ||
      !context.operationId ||
      busy.current ||
      (manifest && !preview)
    ) {
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    setAssetId('');
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      const contentType = manifest ? 'application/json' : file.type;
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
        label={manifest ? 'Curriculum plan JSON' : 'Curriculum file'}
        file={file ?? null}
        disabled={pending}
        progress={progress}
        accept={manifest ? 'application/json,.json' : undefined}
        fileDescription={
          manifest
            ? 'A JSON plan up to 8 MB.'
            : 'Up to 100 MB. Files are checked for malware before they are kept.'
        }
        onFileChange={(selected) => {
          setFile(selected ?? undefined);
          command.current = '';
          setPreview(undefined);
          setAssetId('');
          setError('');
          setProgress({ kind: 'idle' });
        }}
      />
      {manifest ? (
        <>
          <Button
            type="button"
            disabled={!file || pending || Boolean(assetId)}
            onClick={() => void inspect()}
          >
            Inspect plan
          </Button>
          {preview ? (
            <Stack>
              <strong>{preview.title}</strong>
              <p>
                Package {preview.packageKey} · Revision {preview.revision}
              </p>
              <p>
                {preview.courses.length} courses · {preview.moduleCount} modules
                · {preview.lessonCount} lessons · {preview.sessionCount}{' '}
                sessions · {preview.assetCount} planned assets
              </p>
              <ul>
                {preview.courses.map((course, index) => (
                  <li key={index}>
                    {course.title} ({course.sessions} scheduled sessions)
                  </li>
                ))}
              </ul>
              <Notice tone="info">
                This is a local file inventory, not server validation or an
                imported curriculum.
              </Notice>
            </Stack>
          ) : null}
        </>
      ) : null}
      <Button
        type="button"
        disabled={
          !file ||
          !context.operationId ||
          pending ||
          Boolean(assetId) ||
          (manifest && !preview)
        }
        loading={pending}
        onClick={() => void upload()}
      >
        {manifest ? 'Upload plan file' : 'Upload and activate'}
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
      {!context.operationId ? <p>Choose a workspace first.</p> : null}
      {assetId ? (
        <Notice tone="success" announcement="polite">
          {manifest
            ? 'Plan file uploaded. Confirm the rights to it to create the course drafts.'
            : 'Asset activated. Grant content rights separately before use.'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      ) : null}
      {assetId && !manifest ? <p>Activated asset: {assetId}</p> : null}
    </Stack>
  );
}
