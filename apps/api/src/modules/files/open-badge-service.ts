import type { QueryResultRow } from 'pg';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  issuerProfile,
  signBadgeStatus,
  type BadgeSigning,
} from './open-badge.js';

interface StatusRow extends QueryResultRow {
  issuer_organization_id: string;
  issuer_name: string;
  issued_at: Date;
  revoked: boolean;
}

const notFound = () =>
  new ApiError(404, 'not_found', 'The resource was not found.');

/** A public key as published, without anything a private key would hold. */
function published(jwk: Record<string, unknown>) {
  return {
    kty: String(jwk['kty']),
    n: String(jwk['n']),
    e: String(jwk['e']),
    alg: 'RS256',
    use: 'sig',
    kid: String(jwk['kid']),
  };
}

/** Answers for anyone checking a badge. Nothing here needs a sign-in. */
export function createOpenBadgeService(
  database: Database,
  signing: BadgeSigning | undefined,
) {
  return {
    keys() {
      return [...(signing?.publicKeys.values() ?? [])].map((jwk) =>
        published({ ...jwk }),
      );
    },

    key(keyId: string) {
      const jwk = signing?.publicKeys.get(keyId);
      if (!jwk) throw notFound();
      return published({ ...jwk });
    },

    async issuer(organizationId: string) {
      if (!signing) throw notFound();
      const name = await database.run(
        { readOnly: true },
        async (sql) =>
          (
            await sql.query<{ name: string | null }>(
              'SELECT becomuna_auth.badge_issuer_name($1) AS name',
              [organizationId],
            )
          ).rows[0]?.name,
      );
      if (!name) throw notFound();
      return issuerProfile(signing, organizationId.toLowerCase(), name);
    },

    async status(code: string) {
      if (!signing) throw notFound();
      const row = await database.run(
        { readOnly: true },
        async (sql) =>
          (
            await sql.query<StatusRow>(
              'SELECT * FROM becomuna_auth.badge_status($1)',
              [code],
            )
          ).rows[0],
      );
      if (!row) throw notFound();
      return signBadgeStatus(signing, { ...row, code });
    },
  };
}
