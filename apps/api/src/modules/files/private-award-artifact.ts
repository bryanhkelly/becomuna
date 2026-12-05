import { createHash } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { classInWorkspace, requireWorkspaceSelection, withPrincipal } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { escapeDocumentText, type DocumentContent, type RenderedDocument } from './document-renderer.js';
import { createPdfDocumentRenderer, type PdfDocumentRenderer } from './pdf-renderer.js';

interface AwardSnapshot extends QueryResultRow {
  issuance_id: string;
  award_kind: 'completion_certificate' | 'digital_badge';
  title: string;
  issuer_name: string;
  class_title: string;
  recipient_name: string;
  issued_at: Date;
  award_source: 'class_completion' | 'program_completion' | 'verified_activity_time';
  verified_minutes: string | null;
}

const pdfRenderer = createPdfDocumentRenderer();

function xmlText(value: string) {
  return escapeDocumentText(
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
    '<title id="title">' + title + '</title><desc id="desc">Private digital badge for ' +
    learner + ', issued by ' + issuer + '</desc>' +
    '<rect width="800" height="520" rx="16" fill="#fff"/>' +
    '<rect x="20" y="20" width="760" height="480" rx="10" fill="none" stroke="#101d39" stroke-width="3"/>' +
    '<g text-anchor="middle" font-family="sans-serif" fill="#101d39">' +
    '<text x="400" y="85" font-size="22">Digital badge</text>' +
    '<path d="M400 115l46 26v52l-46 26-46-26v-52z" fill="#101d39"/>' +
    '<path d="M378 166l15 15 30-34" fill="none" stroke="#fff" stroke-width="7"/>' +
    '<text x="400" y="268" font-size="30" textLength="640" lengthAdjust="spacingAndGlyphs">' + title + '</text>' +
    '<text x="400" y="323" font-size="24" textLength="580" lengthAdjust="spacingAndGlyphs">' + learner + '</text>' +
    '<text x="400" y="375" font-size="19" textLength="580" lengthAdjust="spacingAndGlyphs">' + issuer + '</text>' +
    '<text x="400" y="422" font-size="17">Issued ' + date + '</text>' +
    '<text x="400" y="465" font-size="12">Record ' + xmlText(award.issuance_id) + '</text></g></svg>';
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
    title: award.award_source === 'verified_activity_time' ? 'Certificate of participation' : 'Certificate of completion',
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
          ...(award.verified_minutes ? ['Verified learning minutes: ' + award.verified_minutes] : []),
          'Issued ' + award.issued_at.toISOString().slice(0, 10),
          'Credential record: ' + award.issuance_id,
          'This document recognizes completion; it does not independently confer academic credit.',
          'Current validity is determined by the issuer record, not possession of this file.',
        ],
      },
    ],
  };
}

export function createPrivateAwardArtifactService(
  database: Database,
  renderer: PdfDocumentRenderer = pdfRenderer,
) {
  async function snapshot(credential: string, issuerId: string, issuanceId: string, operationId?: string) {
    return withPrincipal(database, credential, true, async (sql, principal) => {
      requireWorkspaceSelection(principal);
      const dependent = principal.representedPersonId !== principal.actorPersonId;
      if (
        principal.workspace.organizationId !== issuerId ||
        principal.workspace.siteId ||
        (operationId && !classInWorkspace(principal, {
          organization_id: issuerId,
          operation_id: operationId,
        })) ||
        (dependent && (!operationId || !principal.workspace.capabilities.includes('guardian_relationship')))
      ) {
        throw new ApiError(404, 'not_found', 'The current credential was not found.');
      }
      const result = await sql.query<AwardSnapshot>(
        `SELECT issuance_id,award_kind,title,issuer_name,class_title,recipient_name,issued_at,award_source,verified_minutes
         FROM becomuna_auth.my_source_backed_credentials($1,1,NULL,$2,$3,$4)
         WHERE status='current' AND award_kind IN ('completion_certificate','digital_badge')`,
        [issuerId, issuanceId, principal.representedPersonId, operationId ?? principal.workspace.operationId ?? null],
      );
      const row = result.rows[0];
      if (!row) throw new ApiError(404, 'not_found', 'The current credential was not found.');
      return row;
    });
  }

  return {
    async download(credential: string, issuerId: string, issuanceId: string, operationId?: string) {
      const award = await snapshot(credential, issuerId, issuanceId, operationId);
      let rendered: RenderedDocument;
      try {
        rendered = award.award_kind === 'completion_certificate'
          ? await renderer.render(certificateContent(award), {
              footerText: 'Private completion credential',
              pageNumbers: false,
              fontFamily: 'serif',
            })
          : badgeDocument(award);
      } catch {
        throw new ApiError(503, 'unavailable', 'The credential artifact could not be rendered.');
      }
      // Do not hold the database transaction during Chromium rendering.
      // Recheck ownership/currentness after rendering before returning private bytes.
      await snapshot(credential, issuerId, issuanceId, operationId);
      return {
        issuanceId,
        filename: award.award_kind === 'completion_certificate'
          ? `certificate-${issuanceId}.pdf`
          : `badge-${issuanceId}.svg`,
        contentType: rendered.contentType,
        sha256: rendered.sha256,
        contentBase64: Buffer.from(rendered.bytes).toString('base64'),
      };
    },
  };
}
