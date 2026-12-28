import type { paths } from '@becomuna/sdk';
import { invitationScopeKinds } from './my-people-presentation.js';

const structurePath =
  '/api/v1/organizations/{organizationId}/structure' as const;

/**
 * Which levels the organization uses. Most have one site and one operation,
 * made for them at sign-up, and are shown neither.
 */
export type OrganizationStructure =
  paths[typeof structurePath]['get']['responses'][200]['content']['application/json'];

export { structurePath as organizationStructurePath };

/** Whether the header names the operation: only when there are several. */
export function showsOperation(
  selectable: number,
  structure: OrganizationStructure | undefined,
): boolean {
  return selectable > 1 || structure?.multipleOperations === true;
}

export type RoleScopeKind =
  'organization' | 'operation' | 'site' | 'network' | 'class';

export interface RoleScopeChoice {
  value: RoleScopeKind;
  label: string;
}

const everyScope: readonly RoleScopeChoice[] = [
  { value: 'organization', label: 'Whole organization' },
  { value: 'operation', label: 'Program operation' },
  { value: 'site', label: 'Site' },
  { value: 'network', label: 'Network' },
  { value: 'class', label: 'Class' },
];

/** The scope that reaches everything the organization runs, for a role. */
function widest(
  kinds: readonly RoleScopeKind[],
  structure: OrganizationStructure,
): { scopeKind: RoleScopeKind; scopeId: string } | undefined {
  if (kinds.includes('organization'))
    return {
      scopeKind: 'organization',
      scopeId: structure.organizationId,
    };
  if (
    kinds.includes('operation') &&
    !structure.multipleOperations &&
    structure.onlyOperationId
  )
    return { scopeKind: 'operation', scopeId: structure.onlyOperationId };
  if (
    kinds.includes('site') &&
    !structure.multipleSites &&
    structure.onlySiteId
  )
    return { scopeKind: 'site', scopeId: structure.onlySiteId };
  return undefined;
}

const allowedKinds = (roleCode: string) =>
  invitationScopeKinds(
    roleCode,
    everyScope.map((scope) => scope.value),
  );

/**
 * Where a role applies when the organization has one site and one operation:
 * everywhere the role can. Undefined when the person has to choose.
 */
export function automaticRoleScope(
  roleCode: string,
  structure: OrganizationStructure | undefined,
): { scopeKind: RoleScopeKind; scopeId: string } | undefined {
  if (!structure || structure.multipleSites || structure.multipleOperations)
    return undefined;
  return widest(allowedKinds(roleCode), structure);
}

/**
 * The places a role can be given, without the levels the organization does
 * not use. A role that cannot cover an organization covers its only operation
 * instead, which reaches the same people and places.
 */
export function roleScopeChoices(
  roleCode: string,
  structure: OrganizationStructure | undefined,
): RoleScopeChoice[] {
  const allowed = allowedKinds(roleCode);
  const choices = everyScope.filter((scope) => allowed.includes(scope.value));
  if (!structure) return choices;
  const automatic = automaticRoleScope(roleCode, structure);
  if (automatic)
    return [{ value: automatic.scopeKind, label: 'Whole organization' }];
  const wide = widest(allowed, structure);
  return choices.flatMap((choice): RoleScopeChoice[] => {
    if (choice.value === 'operation' && !structure.multipleOperations)
      return wide?.scopeKind === 'operation'
        ? [{ value: 'operation', label: 'Whole organization' }]
        : wide
          ? []
          : [choice];
    if (choice.value === 'site' && !structure.multipleSites && wide)
      return wide.scopeKind === 'site' ? [choice] : [];
    return [choice];
  });
}

/** The record a chosen kind means when the organization has only one. */
export function onlyScopeId(
  scopeKind: string,
  structure: OrganizationStructure | undefined,
): string {
  if (!structure) return '';
  if (scopeKind === 'organization') return structure.organizationId;
  if (scopeKind === 'operation' && !structure.multipleOperations)
    return structure.onlyOperationId ?? '';
  if (scopeKind === 'site' && !structure.multipleSites)
    return structure.onlySiteId ?? '';
  return '';
}

/**
 * A role draft after an edit. A new role takes the first place it can apply;
 * a new kind clears the record unless the organization has only one.
 */
export function nextRoleDraft<
  D extends { roleCode: string; scopeKind: string; scopeId: string },
>(
  current: D,
  next: D,
  structure: OrganizationStructure | undefined,
  organizationId: string,
): D {
  const idFor = (kind: string) =>
    kind === 'organization' ? organizationId : onlyScopeId(kind, structure);
  if (next.roleCode !== current.roleCode) {
    const choices = roleScopeChoices(next.roleCode, structure);
    if (!choices.some((choice) => choice.value === next.scopeKind)) {
      const scopeKind = choices[0]?.value ?? 'organization';
      return { ...next, scopeKind, scopeId: idFor(scopeKind) };
    }
  }
  return next.scopeKind !== current.scopeKind
    ? { ...next, scopeId: idFor(next.scopeKind) }
    : next;
}

/** The setup answers in a few words. */
export function structureSummary(structure: OrganizationStructure): string {
  if (!structure.answeredAt) return 'Not answered yet';
  return `${structure.multipleSites ? 'Several locations' : 'One location'}, ${
    structure.multipleOperations
      ? 'separately run programs'
      : 'run as one organization'
  }`;
}
