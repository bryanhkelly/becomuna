import type { Database } from '../../foundation/database.js';
import type { AbandonedUploadRepository } from './reconciliation.js';

/** Use a dedicated maintenance connection; never an ordinary API principal. */
export function createAbandonedUploadRepository(
  database: Database,
): AbandonedUploadRepository {
  return {
    claim(claimId, limit) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          id: string;
          organization_id: string;
          content_type: string;
          byte_size: number;
          sha256: string;
          cleanup_claim_id: string;
          cleanup_claim_expires_at: Date;
        }>(
          `SELECT id, organization_id, content_type, byte_size, sha256,
                  cleanup_claim_id, cleanup_claim_expires_at
           FROM becomuna_auth.claim_abandoned_file_uploads($1,$2)`,
          [claimId, limit],
        );
        return result.rows.map((row) => ({
          object: {
            assetId: row.id,
            organizationId: row.organization_id,
            contentType: row.content_type,
            size: row.byte_size,
            sha256: row.sha256,
          },
          claimId: row.cleanup_claim_id,
          claimExpiresAt: row.cleanup_claim_expires_at,
        }));
      });
    },
    confirm(uploadId, claimId) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ confirmed: boolean }>(
          'SELECT becomuna_auth.confirm_abandoned_file_cleanup($1,$2) AS confirmed',
          [uploadId, claimId],
        );
        return result.rows[0]?.confirmed === true;
      });
    },
  };
}
