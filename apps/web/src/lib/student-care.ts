import { learnerSupportPath } from './student-support.js';

export type CareKind = 'support_plan' | 'health_visit' | 'safeguarding_case';

const permission: Record<CareKind, string> = {
  support_plan: 'student_support',
  health_visit: 'student_health',
  safeguarding_case: 'safeguarding',
};

export function canWriteCare(
  capabilities: readonly string[],
  kind: CareKind,
): boolean {
  return capabilities.includes('write_' + permission[kind]);
}

export function canReadCare(
  capabilities: readonly string[],
  kind: CareKind,
): boolean {
  return (
    capabilities.includes('read_' + permission[kind]) ||
    canWriteCare(capabilities, kind)
  );
}

export function visibleCareRecords<T extends { recordType: string }>(
  records: readonly T[],
  audience: 'staff' | 'learner' | 'family',
  capabilities: readonly string[],
): T[] {
  return records.filter((record) => {
    const kind = record.recordType;
    if (
      kind !== 'support_plan' &&
      kind !== 'health_visit' &&
      kind !== 'safeguarding_case'
    ) {
      return false;
    }
    if (audience !== 'staff') return kind !== 'safeguarding_case';
    return canReadCare(capabilities, kind);
  });
}

export function careLabel(kind: string): string {
  switch (kind) {
    case 'support_plan':
      return 'Intervention / support plan';
    case 'health_visit':
      return 'Medical event / health visit';
    case 'safeguarding_case':
      return 'Restricted safeguarding case';
    default:
      return 'Restricted record';
  }
}

/**
 * Where staff open one restricted record: a safeguarding case in its case
 * workspace, a support plan in the learner's support. Other records stay here.
 */
export function careRecordHref(
  record: { recordType: string; recordId: string },
  personId: string,
  capabilities: readonly string[],
): string | undefined {
  if (
    record.recordType === 'safeguarding_case' &&
    canReadCare(capabilities, 'safeguarding_case')
  )
    return `/student-services/safeguarding/${record.recordId}/${personId}`;
  if (
    record.recordType === 'support_plan' &&
    canReadCare(capabilities, 'support_plan')
  )
    return learnerSupportPath(personId, record.recordId);
  return undefined;
}
