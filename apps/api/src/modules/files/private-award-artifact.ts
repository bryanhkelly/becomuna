import { awardTimeZones } from '../../foundation/award-time-zones.js';
import { verifiedChild } from '../../foundation/child-records.js';
import { createHash, randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import {
  classInWorkspace,
  withCommandAttributionBoundary,
  withSessionPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import {
  badgeDocument,
  certificateMarkup,
  verificationUrl,
  type AwardDocument,
  type EmbeddedImage,
} from './award-document.js';
import type { RenderedDocument } from './document-renderer.js';
import {
  createPdfDocumentRenderer,
  type PdfDocumentRenderer,
} from './pdf-renderer.js';

import {
  requireCleanObject,
  type FileScanner,
  type ScanDecision,
} from './quarantine.js';
import { logoImage } from './logo-image.js';
import { bakeBadge, signBadge, type BadgeSigning } from './open-badge.js';
import { retrieveObject } from './retrieve-object.js';
import type { FileStorage, StoredObject } from './storage.js';

interface AwardSnapshot extends AwardDocument, QueryResultRow {
  verification_code?: string | null;
  has_logo?: boolean;
  credential_version_id: string;
  shows_name?: boolean;
  summary?: string | null;
  criteria?: string | null;
}

const pdfRenderer = createPdfDocumentRenderer();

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

export function createPrivateAwardArtifactService(
  database: Database,
  storage?: FileStorage,
  scanner?: FileScanner,
  publicOrigin?: string,
  signing?: BadgeSigning,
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
    return withSessionPrincipal(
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
          dependent &&
          (principal.workspace.organizationId !== issuerId ||
            principal.workspace.siteScoped ||
            (operationId &&
              !classInWorkspace(principal, {
                organization_id: issuerId,
                operation_id: operationId,
              })) ||
            !operationId ||
            !principal.workspace.capabilities.includes('guardian_relationship'))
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
          operationId ?? null,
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
          `SELECT *
         FROM becomuna_auth.my_source_backed_credentials($1,1,NULL,$2,$3,$4)
         WHERE status='current' AND award_kind IN ('completion_certificate','digital_badge')`,
          [issuerId, issuanceId, args[4], args[5]],
        );
        const award = requireVisibleResult(
          result.rows,
          new ApiError(
            404,
            'not_found',
            'The current credential was not found.',
          ),
        );
        const zones = await awardTimeZones(sql, [issuanceId]);
        return { ...award, time_zone: zones.get(issuanceId) ?? null };
      },
    );
  }

  async function readLogo(from: FileStorage, row: ArtifactRow | undefined) {
    const bytes = row
      ? await retrieveObject(from, storedObject(row), maxArtifactBytes).catch(
          () => undefined,
        )
      : undefined;
    const image = bytes && logoImage(bytes);
    if (!image)
      throw new ApiError(
        503,
        'unavailable',
        "The issuer's logo could not be read. Try again.",
      );
    return image;
  }

  async function render(
    award: AwardSnapshot,
    logo: EmbeddedImage | null,
  ): Promise<RenderedDocument> {
    try {
      const url = verificationUrl(publicOrigin, award.verification_code);
      return award.award_kind === 'completion_certificate'
        ? await renderer.renderSheet(certificateMarkup(award, url, logo))
        : badgeDocument(award, url);
    } catch {
      throw new ApiError(
        503,
        'unavailable',
        'The credential artifact could not be rendered.',
      );
    }
  }

  /** The stored file is kept for good, so a logo that cannot be read now stops
   * the certificate from being made without it. */
  async function awardLogo(
    from: FileStorage,
    credential: string,
    issuerId: string,
    issuanceId: string,
    operationId?: string,
    learnerId?: string,
  ) {
    const row = await contextFor(
      credential,
      issuerId,
      issuanceId,
      operationId,
      learnerId,
      true,
      async (sql, _principal, args) =>
        (
          await sql.query<ArtifactRow>(
            'SELECT * FROM becomuna_auth.award_logo($1,$2,$3,$4)',
            [issuerId, issuanceId, args[4], args[5]],
          )
        ).rows[0],
    );
    return readLogo(from, row);
  }

  /** The stored image with the signed credential in it. Signed at each
   * download, so it follows the current name choice and signing key. */
  async function openBadge(
    image: Uint8Array,
    award: AwardSnapshot,
    credential: string,
    issuerId: string,
    issuanceId: string,
    operationId?: string,
    learnerId?: string,
  ) {
    if (!signing || !award.verification_code) return image;
    const url =
      verificationUrl(publicOrigin, award.verification_code) ??
      `${signing.origin}/api/v1/public/credentials/${encodeURIComponent(award.verification_code)}`;
    const recipient = await contextFor(
      credential,
      issuerId,
      issuanceId,
      operationId,
      learnerId,
      true,
      async (sql, _principal, args) =>
        requireVisibleResult(
          (
            await sql.query<{
              issuer_organization_id: string;
              recipient_email: string | null;
            }>('SELECT * FROM becomuna_auth.badge_recipient($1,$2,$3,$4)', [
              issuerId,
              issuanceId,
              args[4],
              args[5],
            ])
          ).rows,
          new ApiError(
            404,
            'not_found',
            'The current credential was not found.',
          ),
        ),
    );
    return bakeBadge(
      image,
      await signBadge(
        signing,
        {
          ...award,
          ...recipient,
          verification_code: award.verification_code,
          shows_name: award.shows_name === true,
        },
        url,
      ),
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
    /**
     * The same file for staff who may list the award (migration 0315). Before
     * the learner first opens it there is none, so it is made and not kept. A
     * badge comes without the credential signed for its learner.
     */
    async downloadIssued(credential: string, issuanceId: string) {
      const { award, files } = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (
            !(await hasDatabaseFunction(
              sql,
              'becomuna_auth.staff_award(uuid,text,uuid)',
            ))
          )
            throw new ApiError(
              503,
              'unavailable',
              'Certificates cannot be opened here yet. Try again later.',
            );
          const args = [principal.sessionId, principal.digest, issuanceId];
          const award = requireVisibleResult(
            (
              await sql.query<AwardSnapshot>(
                'SELECT * FROM becomuna_auth.staff_award($1,$2,$3)',
                args,
              )
            ).rows,
          );
          const { rows } = await sql.query<
            ArtifactRow & { kind: 'file' | 'logo' }
          >('SELECT * FROM becomuna_auth.staff_award_files($1,$2,$3)', args);
          return { award, files: rows };
        },
      );
      const certificate = award.award_kind === 'completion_certificate';
      const stored = files.find(({ kind }) => kind === 'file');
      if (!storage && (stored || award.has_logo))
        throw new ApiError(
          503,
          'unavailable',
          'Credential artifact storage is unavailable.',
        );
      let file: { bytes: Uint8Array; contentType: string };
      if (stored && storage) {
        const bytes = await retrieveObject(
          storage,
          storedObject(stored),
          maxArtifactBytes,
        ).catch(() => {
          throw new ApiError(
            503,
            'unavailable',
            'Credential artifact integrity could not be verified.',
          );
        });
        file = { bytes, contentType: stored.content_type };
      } else {
        file = await render(
          award,
          certificate && award.has_logo && storage
            ? await readLogo(
                storage,
                files.find(({ kind }) => kind === 'logo'),
              )
            : null,
        );
      }
      return {
        issuanceId,
        filename: certificate
          ? `certificate-${issuanceId}.pdf`
          : `badge-${issuanceId}.svg`,
        contentType: file.contentType,
        sha256: createHash('sha256').update(file.bytes).digest('hex'),
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      };
    },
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
        const logo =
          award.has_logo && award.award_kind === 'completion_certificate'
            ? await awardLogo(
                storage,
                credential,
                issuerId,
                issuanceId,
                operationId,
                learnerId,
              )
            : null;
        const rendered = await render(award, logo);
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
        bytes = await retrieveObject(storage, object, maxArtifactBytes);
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
      const file =
        award.award_kind === 'digital_badge'
          ? await openBadge(
              bytes,
              award,
              credential,
              issuerId,
              issuanceId,
              operationId,
              learnerId,
            )
          : bytes;
      return {
        issuanceId,
        filename:
          award.award_kind === 'completion_certificate'
            ? `certificate-${issuanceId}.pdf`
            : `badge-${issuanceId}.svg`,
        contentType: object.contentType,
        sha256: createHash('sha256').update(file).digest('hex'),
        contentBase64: Buffer.from(file).toString('base64'),
      };
    },
  };
}
