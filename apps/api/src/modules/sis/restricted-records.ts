import type { Principal } from '../../foundation/context.js';
import type { RestrictedRecordRow } from './repository.js';

type CarePrincipal = Pick<
  Principal,
  | 'actorPersonId'
  | 'representedPersonId'
  | 'grantKind'
  | 'purpose'
  | 'workspace'
>;

const permissions: Readonly<Record<string, string>> = {
  health_visit: 'student_health',
  support_plan: 'student_support',
  safeguarding_case: 'safeguarding',
  custody_hold: 'custody_status',
};

/** The database must first authorize each row. This projection can only
 * narrow that result. Account representation is never staff authority.
 * No free-text narrative is safe for automatic disclosure to families.
 */
export function projectRestrictedRecords(
  principal: CarePrincipal,
  personId: string,
  rows: readonly RestrictedRecordRow[],
) {
  const self =
    principal.grantKind === 'self' &&
    principal.actorPersonId === principal.representedPersonId;
  const subject = personId === principal.representedPersonId;
  const capabilities = principal.workspace.capabilities;
  return rows.flatMap((row) => {
    const permission = permissions[row.record_type];
    if (!permission) return [];
    const staff =
      self &&
      !subject &&
      (capabilities.includes('read_' + permission) ||
        capabilities.includes('write_' + permission));
    const personal =
      subject &&
      (self ||
        (principal.grantKind === 'delegated_representation' &&
          ((row.record_type === 'health_visit' &&
            principal.purpose === 'health') ||
            (row.record_type === 'support_plan' &&
              principal.purpose === 'support') ||
            (row.record_type === 'custody_hold' &&
              principal.purpose === 'custody'))));
    if (!staff && !personal) return [];
    if (!staff && row.record_type === 'safeguarding_case') return [];
    return [
      {
        recordType: row.record_type,
        recordId: row.record_id,
        state: row.state,
        details: staff ? row.details : {},
      },
    ];
  });
}
