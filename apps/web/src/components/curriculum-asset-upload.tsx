import {
  Button,
  Notice,
  FileSelectionField,
  Spinner,
  Stack,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { apiHeaders, unwrap } from '../lib/api.js';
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
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [assetId, setAssetId] = useState('');
  const [preview, setPreview] =
    useState<ReturnType<typeof inspectCurriculumManifest>>();
  const command = useRef<string>('');
  const busy = useRef(false);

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
    try {
      const contentType = manifest ? 'application/json' : file.type;
      if (file.size < 1 || file.size > 104857600 || !contentType) {
        throw new Error(
          'Select a nonempty file with a recognized type, up to 100 MiB.',
        );
      }
      const headers = apiHeaders(context);
      const operationId = context.operationId;
      setStatus('Calculating file digest.');
      const digest = await crypto.subtle.digest(
        'SHA-256',
        await file.arrayBuffer(),
      );
      const sha256 = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      if (!command.current) command.current = crypto.randomUUID();
      setStatus('Requesting private upload.');
      const begun = unwrap(
        await api.POST('/api/v1/files/uploads', {
          headers,
          body: {
            operationId,
            contentType,
            size: file.size,
            sha256,
            idempotencyKey: command.current,
          },
        }),
      );
      const params = { path: { operationId, uploadId: begun.uploadId } };
      if (begun.state === 'expired' || begun.state === 'cancelled') {
        throw new Error(
          'Upload is no longer active. Reselect the file to start a new upload.',
        );
      }
      if (begun.state === 'pending') {
        if (!begun.upload || new URL(begun.upload.url).protocol !== 'https:') {
          throw new Error('Private upload target unavailable.');
        }
        setStatus('Uploading file.');
        const response = await fetch(begun.upload.url, {
          method: 'PUT',
          headers: begun.upload.headers,
          body: file,
          credentials: 'omit',
          redirect: 'error',
        });
        // A prior successful PUT may return 412 on retry. Only server
        // verification can establish that the stored bytes are correct.
        if (!response.ok && response.status !== 412) {
          throw new Error('Private file upload failed. Retry the same file.');
        }
      }
      setStatus('Verifying stored bytes.');
      const verified = unwrap(
        await api.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
          { headers, params },
        ),
      );
      if (verified.state !== 'verified') {
        throw new Error('The file has not been verified.');
      }
      setStatus('Checking quarantine clearance.');
      const activated = unwrap(
        await api.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
          { headers, params },
        ),
      );
      setAssetId(activated.assetId);
      setStatus('Asset activated. Grant content rights separately before use.');
      onActivated(activated.assetId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Upload failed.');
      setStatus('');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Stack>
      <FileSelectionField
        label={manifest ? 'Curriculum plan JSON' : 'Curriculum file'}
        file={file ?? null}
        disabled={pending}
        onChange={(selected) => {
          setFile(selected ?? undefined);
          command.current = '';
          setPreview(undefined);
          setAssetId('');
          setError('');
          setStatus('');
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
      {!context.operationId ? (
        <p>Select an authorized operation first.</p>
      ) : null}
      {pending && status ? <Spinner label={status} /> : null}
      {!pending && status ? (
        <Notice tone="success" announcement="polite">
          {status}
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
