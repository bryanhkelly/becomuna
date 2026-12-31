import type { Principal } from './context.js';
import type { Sql } from './database.js';

/**
 * What the files of these assignments were called when they were sent, by
 * asset. The database answers only for files the caller may see: as the class's
 * teaching staff, as a learner given the assignment, or as whoever handed the
 * file in (which needs no class). Files sent before names were kept have none.
 */
export async function assignmentFileNames(
  sql: Sql,
  principal: Principal,
  classId: string | null,
  assignmentIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!assignmentIds.length) return new Map();
  const { rows } = await sql.query<{ asset_id: string; file_name: string }>(
    'SELECT * FROM becomuna_auth.assignment_file_names($1,$2,$3,$4::uuid[])',
    [principal.sessionId, principal.digest, classId, assignmentIds],
  );
  return new Map(rows.map((row) => [row.asset_id, row.file_name]));
}

const extensions: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip',
  'audio/mpeg': 'mp3',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'video/mp4': 'mp4',
};

/**
 * What a person's saved copy is called: the name it was sent with, or a plain
 * one its device can open. Without it, storage offers its own identifier.
 */
export function savedFileName(
  contentType: string,
  sentName?: string | null,
): string {
  const sent = sentName?.replace(/[\p{Cc}/\\]/gu, ' ').trim();
  if (sent) return sent;
  const extension = extensions[contentType];
  return extension ? `document.${extension}` : 'document';
}
