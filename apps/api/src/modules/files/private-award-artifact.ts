import { verifiedChild } from '../../foundation/child-records.js';
import { createHash, randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import {
  classInWorkspace,
  withWorkspacePrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import {
  escapeDocumentText,
  type DocumentContent,
  type RenderedDocument,
} from './document-renderer.js';
import {
  createPdfDocumentRenderer,
  type PdfDocumentRenderer,
} from './pdf-renderer.js';

import {
  requireCleanObject,
  type FileScanner,
  type ScanDecision,
} from './quarantine.js';
import type { FileStorage, StoredObject } from './storage.js';

interface AwardSnapshot extends QueryResultRow {
  issuance_id: string;
  award_kind: 'completion_certificate' | 'digital_badge';
  title: string;
  issuer_name: string;
  class_title: string;
  recipient_name: string;
  issued_at: Date;
  award_source:
    'class_completion' | 'program_completion' | 'verified_activity_time';
  verified_minutes: string | null;
}

const pdfRenderer = createPdfDocumentRenderer();

function xmlText(value: string) {
  return escapeDocumentText(
    // Strip C0 control characters that are not valid in XML text.
    // eslint-disable-next-line no-control-regex
    value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''),
  );
}

export function badgeDocument(award: AwardSnapshot): RenderedDocument {
  const title = xmlText(award.title);
  const learner = xmlText(award.recipient_name);
  const issuer = xmlText(award.issuer_name);
  const date = award.issued_at.toISOString().slice(0, 10);
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520" role="img" aria-labelledby="title desc">' +
    '<title id="title">' +
    title +
    '</title><desc id="desc">Private digital badge for ' +
    learner +
    ', issued by ' +
    issuer +
    '</desc>' +
    '<rect width="800" height="520" rx="16" fill="#fff"/>' +
    '<rect x="20" y="20" width="760" height="480" rx="10" fill="none" stroke="#101d39" stroke-width="3"/>' +
    '<g text-anchor="middle" font-family="sans-serif" fill="#101d39">' +
    '<text x="400" y="85" font-size="22">Digital badge</text>' +
    '<path d="M400 115l46 26v52l-46 26-46-26v-52z" fill="#101d39"/>' +
    '<path d="M378 166l15 15 30-34" fill="none" stroke="#fff" stroke-width="7"/>' +
    '<text x="400" y="268" font-size="30" textLength="640" lengthAdjust="spacingAndGlyphs">' +
    title +
    '</text>' +
    '<text x="400" y="323" font-size="24" textLength="580" lengthAdjust="spacingAndGlyphs">' +
    learner +
    '</text>' +
    '<text x="400" y="375" font-size="19" textLength="580" lengthAdjust="spacingAndGlyphs">' +
    issuer +
    '</text>' +
    '<text x="400" y="422" font-size="17">Issued ' +
    date +
    '</text>' +
    '<text x="400" y="465" font-size="12">Record ' +
    xmlText(award.issuance_id) +
    '</text></g></svg>';
  const bytes = Buffer.from(markup, 'utf8');
  return {
    bytes,
    contentType: 'image/svg+xml',
    renderer: 'private-badge-svg-v1',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

export function certificateContent(award: AwardSnapshot): DocumentContent {
  return {
    title:
      award.award_source === 'verified_activity_time'
        ? 'Certificate of participation'
        : 'Certificate of completion',
    issuer: award.issuer_name,
    accentColor: '#101d39',
    sections: [
      {
        heading: award.recipient_name,
        paragraphs: [
          award.award_source === 'verified_activity_time'
            ? 'Has completed independently verified learning activity.'
            : 'Has completed the learning experience identified below.',
          award.title,
          award.class_title,
          ...(award.verified_minutes
            ? ['Verified learning minutes: ' + award.verified_minutes]
            : []),
          'Issued ' + award.issued_at.toISOString().slice(0, 10),
          'Credential record: ' + award.issuance_id,
          'This document recognizes the stated achievement; it does not independently confer academic credit.',
          'Current validity is determined by the issuer record, not possession of this file.',
        ],
      },
    ],
  };
}

interface ArtifactRow extends QueryResultRow {
  asset_id: string;
  organization_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
}

const maxArtifactBytes = 10 * 1024 * 1024;

function storedObject(row: ArtifactRow): StoredObject {
  return {
    assetId: row.asset_id,
    organizationId: row.organization_id,
    contentType: row.content_type,
    size: row.byte_size,
    sha256: row.sha256,
  };
}

async function retrieveArtifact(
  storage: FileStorage,
  object: StoredObject,
): Promise<Uint8Array> {
  const response = await fetch(storage.createDownload(object, 60), {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined =
    response.body?.getReader();
  if (!reader) throw new Error('Artifact storage returned no bytes');
  try {
    if (
      !response.ok ||
      object.size < 1 ||
      object.size > maxArtifactBytes ||
      response.headers.get('content-length') !== String(object.size) ||
      response.headers.get('content-type') !== object.contentType ||
      response.headers.has('content-encoding')
    )
      throw new Error('Artifact metadata mismatch');
    const bytes = new Uint8Array(object.size);
    let offset = 0;
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (offset + result.value.length > object.size)
        throw new Error('Artifact exceeds declared size');
      bytes.set(result.value, offset);
      offset += result.value.length;
    }
    if (
      offset !== object.size ||
      createHash('sha256').update(bytes).digest('hex') !== object.sha256
    ) {
      throw new Error('Artifact integrity check failed');
    }
    return bytes;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createPrivateAwardArtifactService(
  database: Database,
  storage?: FileStorage,
  scanner?: FileScanner,
  renderer: PdfDocumentRenderer = pdfRenderer,
) {
  async function contextFor<T>(
    credential: string,
    issuerId: string,
    issuanceId: string,
    operationId: string | undefined,
    learnerId: string | undefined,
    readOnly: boolean,
    work: (
      sql: Sql,
      principal: Principal,
      args: readonly (string | null)[],
    ) => Promise<T>,
  ): Promise<T> {
    return withWorkspacePrincipal(
      database,
      credential,
      readOnly,
      async (sql, principal) => {
        const child = await verifiedChild(
          sql,
          principal,
          learnerId,
          operationId,
          'credentials',
          issuerId,
        );
        const subject = child ?? principal.representedPersonId;
        const dependent = subject !== principal.actorPersonId;
        if (
          !child &&
          (principal.workspace.organizationId !== issuerId ||
            principal.workspace.siteScoped ||
            (operationId &&
              !classInWorkspace(principal, {
                organization_id: issuerId,
                operation_id: operationId,
              })) ||
            (dependent &&
              (!operationId ||
                !principal.workspace.capabilities.includes(
                  'guardian_relationship',
                ))))
        ) {
          throw new ApiError(
            404,
            'not_found',
            'The current credential was not found.',
          );
        }
        const args = [
          principal.sessionId,
          principal.digest,
          issuerId,
          issuanceId,
          subject,
          operationId ?? principal.workspace.operationId ?? null,
        ] as const;
        return work(sql, principal, args);
      },
    );
  }

  async function snapshot(
    credential: string,
    issuerId: string,
    issuanceId: string,
    operationId?: string,
    learnerId?: string,
  ) {
    return contextFor(
      credential,
      issuerId,
      issuanceId,
      operationId,
      learnerId,
      true,
      async (sql, _principal, args) => {
        const result = await sql.query<AwardSnapshot>(
          `SELECT issuance_id,award_kind,title,issuer_name,class_title,recipient_name,issued_at,award_source,verified_minutes
         FROM becomuna_auth.my_source_backed_credentials($1,1,NULL,$2,$3,$4)
         WHERE status='current' AND award_kind IN ('completion_certificate','digital_badge')`,
          [issuerId, issuanceId, args[4], args[5]],
        );
        return requireVisibleResult(
          result.rows,
          new ApiError(
            404,
            'not_found',
            'The current credential was not found.',
          ),
        );
      },
    );
  }

  function readStored(
    credential: string,
    issuerId: string,
    issuanceId: string,
    operationId?: string,
    learnerId?: string,
  ) {
    return contextFor(
      credential,
      issuerId,
      issuanceId,
      operationId,
      learnerId,
      true,
      async (sql, _principal, args) => {
        const result = await sql.query<ArtifactRow>(
          'SELECT * FROM becomuna_auth.read_current_credential_artifact($1,$2,$3,$4,$5,$6)',
          [...args],
        );
        return result.rows[0];
      },
    );
  }

  return {
    async download(
      credential: string,
      issuerId: string,
      issuanceId: string,
      operationId?: string,
      learnerId?: string,
    ) {
      const award = await snapshot(
        credential,
        issuerId,
        issuanceId,
        operationId,
        learnerId,
      );
      if (!storage)
        throw new ApiError(
          503,
          'unavailable',
          'Credential artifact storage is unavailable.',
        );
      let artifact = await readStored(
        credential,
        issuerId,
        issuanceId,
        operationId,
        learnerId,
      );
      if (!artifact) {
        if (!scanner)
          throw new ApiError(
            503,
            'unavailable',
            'Credential artifact clearance is unavailable.',
          );
        let rendered: RenderedDocument;
        try {
          rendered =
            award.award_kind === 'completion_certificate'
              ? await renderer.render(certificateContent(award), {
                  footerText: 'Private learning credential',
                  pageNumbers: false,
                  fontFamily: 'serif',
                })
              : badgeDocument(award);
        } catch {
          throw new ApiError(
            503,
            'unavailable',
            'The credential artifact could not be rendered.',
          );
        }
        const object: StoredObject = {
          organizationId: issuerId,
          assetId: randomUUID(),
          contentType: rendered.contentType,
          size: rendered.bytes.byteLength,
          sha256: rendered.sha256,
        };
        if (object.size < 1 || object.size > maxArtifactBytes) {
          throw new ApiError(
            503,
            'unavailable',
            'Credential artifact exceeds its supported size.',
          );
        }
        const reserved = await contextFor(
          credential,
          issuerId,
          issuanceId,
          operationId,
          learnerId,
          false,
          async (sql, _principal, args) => {
            const result = await sql.query<{ reserved: boolean }>(
              'SELECT becomuna_auth.reserve_credential_artifact($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS reserved',
              [
                ...args,
                object.assetId,
                randomUUID(),
                randomUUID(),
                object.contentType,
                object.size,
                object.sha256,
              ],
            );
            return result.rows[0]?.reserved === true;
          },
        );
        if (reserved) {
          let scan: ScanDecision;
          try {
            const target = storage.createUpload(object);
            const upload = await fetch(target.url, {
              method: 'PUT',
              headers: target.headers,
              body: Buffer.from(rendered.bytes),
              redirect: 'error',
              signal: AbortSignal.timeout(30_000),
            });
            await upload.body?.cancel();
            if (!upload.ok)
              throw new Error('Credential artifact upload failed');
            await storage.verifyUpload(object);
            scan = await requireCleanObject(scanner, object);
          } catch {
            // Pending intent remains under canonical expired-upload maintenance.
            throw new ApiError(
              503,
              'unavailable',
              'Credential artifact storage or clearance failed.',
            );
          }
          await contextFor(
            credential,
            issuerId,
            issuanceId,
            operationId,
            learnerId,
            false,
            async (sql, _principal, args) => {
              await sql.query(
                'SELECT becomuna_auth.finish_credential_artifact($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
                [
                  ...args,
                  object.assetId,
                  scan.provider,
                  scan.reference,
                  scan.sha256,
                ],
              );
            },
          );
        }
        artifact = await readStored(
          credential,
          issuerId,
          issuanceId,
          operationId,
          learnerId,
        );
      }
      if (!artifact)
        throw new ApiError(
          503,
          'unavailable',
          'Credential artifact is not ready.',
        );
      const object = storedObject(artifact);
      let bytes: Uint8Array;
      try {
        bytes = await retrieveArtifact(storage, object);
      } catch {
        throw new ApiError(
          503,
          'unavailable',
          'Credential artifact integrity could not be verified.',
        );
      }
      const current = await readStored(
        credential,
        issuerId,
        issuanceId,
        operationId,
        learnerId,
      );
      if (
        !current ||
        current.asset_id !== artifact.asset_id ||
        current.sha256 !== artifact.sha256
      ) {
        throw new ApiError(
          404,
          'not_found',
          'The current credential was not found.',
        );
      }
      return {
        issuanceId,
        filename:
          award.award_kind === 'completion_certificate'
            ? `certificate-${issuanceId}.pdf`
            : `badge-${issuanceId}.svg`,
        contentType: object.contentType,
        sha256: object.sha256,
        contentBase64: Buffer.from(bytes).toString('base64'),
      };
    },
  };
}
