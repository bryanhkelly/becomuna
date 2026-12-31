import type { paths } from '@becomuna/sdk';
import type { apiHeaders, createApi } from './api.js';
import { unwrap } from './api-error.js';
import { documentType } from './application-record.js';
import { runDocumentUpload, type UploadTarget } from './document-upload.js';
import { openInNewTab } from './open-in-new-tab.js';

export type MessageFile =
  paths['/api/v1/me/communication-threads/{threadId}/files']['get']['responses'][200]['content']['application/json']['items'][number];

/** A file waiting for its message. The key lets a second try resume it. */
export interface ChosenFile {
  key: string;
  file: File;
}

export const maximumMessageFiles = 5;

/** What is wrong with a chosen file, or nothing. */
export const messageFileError = (file: File) =>
  !documentType(file.type) || file.size < 1 || file.size > 26_214_400
    ? 'Choose a PDF, PNG, JPEG or WebP up to 25 MB.'
    : undefined;

/** A name that fits a phone, with its beginning and its end. */
export function shortFileName(name: string) {
  const letters = [...name];
  return letters.length > 32
    ? `${letters.slice(0, 20).join('')}…${letters.slice(-10).join('')}`
    : name;
}

interface FileAccess {
  client: ReturnType<typeof createApi>;
  headers: ReturnType<typeof apiHeaders>;
  threadId: string;
}

/** Uploads and checks the chosen files, one after another, for one message. */
export async function sendMessageFiles(
  files: readonly ChosenFile[],
  { client, headers, threadId }: FileAccess,
  transfer: (target: UploadTarget, file: Blob) => Promise<void>,
): Promise<string[]> {
  const sent: string[] = [];
  for (const { key, file } of files) {
    const contentType = documentType(file.type);
    if (!contentType) throw new Error(messageFileError(file));
    const { fileId } = await runDocumentUpload(
      file,
      {
        transfer,
        reserve: async (sha256) =>
          unwrap(
            await client.POST(
              '/api/v1/me/communication-threads/{threadId}/files/uploads',
              {
                headers,
                params: { path: { threadId } },
                body: {
                  fileName: file.name,
                  contentType,
                  size: file.size,
                  sha256,
                  idempotencyKey: key,
                },
              },
            ),
          ),
        finish: async ({ uploadId }) =>
          unwrap(
            await client.POST(
              '/api/v1/me/communication-threads/{threadId}/files/{fileId}/finish',
              {
                headers,
                params: { path: { threadId, fileId: uploadId } },
              },
            ),
          ),
      },
      () => undefined,
    );
    sent.push(fileId);
  }
  return sent;
}

/** Opens a sent file. Call it from the click. */
export const openMessageFile = (
  fileId: string,
  { client, headers, threadId }: FileAccess,
) =>
  openInNewTab(
    async () =>
      unwrap(
        await client.GET(
          '/api/v1/me/communication-threads/{threadId}/files/{fileId}/file',
          { headers, params: { path: { threadId, fileId } } },
        ),
      ).url,
  );
