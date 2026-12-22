import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface MigrationPin {
  version: string;
  modelSha256: string;
  schemaSha256: string;
  /**
   * The register asks for the API to be released before this migration is
   * applied, so readiness accepts its absence while it trails the ledger.
   */
  releaseFirst?: boolean;
}

export function migrationCatalog(): MigrationPin[] {
  const manifest = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../../../packages/database/schema/migrations/manifest.json',
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  ) as { migrations: MigrationPin[] };
  return manifest.migrations.map((migration) => ({
    version: migration.version,
    modelSha256: migration.modelSha256,
    schemaSha256: migration.schemaSha256,
    ...(migration.releaseFirst === true ? { releaseFirst: true } : {}),
  }));
}

const catalog = migrationCatalog();
const pin = (version: string): MigrationPin => {
  const found = catalog.find((migration) => migration.version === version);
  if (!found) {
    throw new Error(`Migration ${version} is not in the canonical manifest.`);
  }
  return found;
};

export const baselineModelSha256 = pin('0001-v047').modelSha256;
export const baselineSchemaSha256 = pin('0001-v047').schemaSha256;
export const foundationSchemaSha256 = pin('0002-api-foundation').schemaSha256;
export const requestContextSchemaSha256 = pin(
  '0003-request-context',
).schemaSha256;
