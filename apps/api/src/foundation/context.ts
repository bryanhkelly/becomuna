import { keysetPages } from './keyset-pages.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueryResultRow } from 'pg';
import type { Database, Sql } from './database.js';
import { ApiError, sessionEndState, sessionStateHeader } from './errors.js';
import { recordSessionActivity } from './session-activity.js';
import { uuidPattern } from './http.js';
import { digestCredential } from './identity.js';

export interface SessionPrincipal {
  sessionId: string;
  accountId: string;
  actorPersonId: string;
  representedPersonId: string;
  grantId: string;
  grantKind: string;
  purpose: string | null;
  digest: string;
  givenName: string;
  familyName: string;
  representedGivenName: string;
  representedFamilyName: string;
  expiresAt: string;
  authenticationMethod: string;
}

export interface OrganizationChoice {
  organizationId: string;
  name: string;
  /** The actor's roles there, in every operation and site. */
  roles: string[];
  /** Whether a learner's or a guardian's workspace opens there. */
  experiences: ('learner' | 'family')[];
  /** Operations a role there is confined to; none for an organization role. */
  operationIds: string[];
}

export interface Workspace {
  state: 'none' | 'resolved' | 'selection_required';
  organizationId: string | null;
  organizationName: string | null;
  operationId: string | null;
  operationName: string | null;
  /** Resolved site metadata: the single site visible in scope, including the
   * placement of an operation-scoped role. It does not by itself narrow. */
  siteId: string | null;
  siteName: string | null;
  /** Authority is narrowed to `siteId`: the site was explicitly selected, or
   * every role in scope is assigned to sites. Operation- and
   * organization-wide authority is never narrowed by an inferred site. */
  siteScoped: boolean;
  /** A site leader's program runs at their site and nowhere else, so work on
   * the whole program stays within the site. False unless `siteScoped`. */
  siteRunsOperation: boolean;
  /** The site this request explicitly selected, if any. */
  selectedSiteId: string | null;
  roles: string[];
  capabilities: string[];
  operationIds: string[];
  organizationWide: boolean;
}

export interface Principal extends SessionPrincipal {
  workspace: Workspace;
  organizations: OrganizationChoice[];
}

export interface WorkspaceRow extends QueryResultRow {
  organization_id: string;
  organization_name: string;
  operation_id: string | null;
  operation_name: string | null;
  site_id: string | null;
  site_name: string | null;
  role_code: string;
  permission_code: string;
  /** The role assignment itself is scoped to the site. An operation-scoped
   * role is also listed at each site where the operation is placed. */
  site_scoped: boolean;
  /** On a site leader's program rows: it runs at this site only. */
  site_runs_operation?: boolean;
}

export interface RequestSelection {
  organizationId?: string;
  operationId?: string;
  siteId?: string;
}

const requestSelection = new AsyncLocalStorage<RequestSelection>();

function readScopeHeader(
  name: string,
  header: string | string[] | undefined,
): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !uuidPattern.test(value)) {
    throw new ApiError(
      400,
      'invalid_request',
      'The workspace selection is invalid.',
      { fields: { [name]: ['uuid'] } },
    );
  }
  return value.toLowerCase();
}

export function readRequestSelection(headers: {
  [key: string]: string | string[] | undefined;
}): RequestSelection {
  const selection: RequestSelection = {};
  const organizationId = readScopeHeader(
    'X-Becomuna-Organization',
    headers['x-becomuna-organization'],
  );
  const operationId = readScopeHeader(
    'X-Becomuna-Operation',
    headers['x-becomuna-operation'],
  );
  const siteId = readScopeHeader('X-Becomuna-Site', headers['x-becomuna-site']);
  if (organizationId) {
    selection.organizationId = organizationId;
  }
  if (operationId) {
    selection.operationId = operationId;
  }
  if (siteId) {
    selection.siteId = siteId;
  }
  return selection;
}

export function readOrganizationHeader(
  header: string | string[] | undefined,
): string | undefined {
  return readScopeHeader('X-Becomuna-Organization', header);
}

export function enterRequestSelection(selection: RequestSelection): void {
  requestSelection.enterWith(selection);
}

function activeSelection(
  override?: string | RequestSelection,
): RequestSelection {
  const stored = requestSelection.getStore() ?? {};
  if (!override) {
    return stored;
  }
  if (typeof override === 'string') {
    return { ...stored, organizationId: override };
  }
  return { ...stored, ...override };
}

export function projectWorkspace(
  rows: WorkspaceRow[],
  selection?: string | RequestSelection,
): { workspace: Workspace; organizations: OrganizationChoice[] } {
  // One pass over the rows: a broad administrator has thousands of them, and
  // this runs on every request. Organizations keep the order they first appear.
  const byOrganization = new Map<string, WorkspaceRow[]>();
  for (const row of rows) {
    const own = byOrganization.get(row.organization_id);
    if (own) own.push(row);
    else byOrganization.set(row.organization_id, [row]);
  }
  const organizations = [...byOrganization].map(([organizationId, own]) => {
    const permissions = new Set(own.map((item) => item.permission_code));
    return {
      organizationId,
      name: (own[0] as WorkspaceRow).organization_name,
      roles: [...new Set(own.map((item) => item.role_code))],
      experiences: [
        ...(permissions.has('read_learner') ? (['learner'] as const) : []),
        ...(permissions.has('guardian_relationship')
          ? (['family'] as const)
          : []),
      ],
      operationIds: [
        ...new Set(own.flatMap((item) => item.operation_id ?? [])),
      ],
    };
  });
  // An actor with no workspace at all (a learner or guardian without a staff
  // role) has nothing to select: workspace headers are then ignored and
  // participant reads stay authorized by the database. An actor with any
  // workspace may select only within its own workspace rows.
  const requested: RequestSelection =
    organizations.length === 0 ? {} : activeSelection(selection);
  const requestedOrganization = requested.organizationId;
  if (
    requestedOrganization &&
    !organizations.some((item) => item.organizationId === requestedOrganization)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const selected =
    requestedOrganization ??
    (organizations.length === 1 ? organizations[0]?.organizationId : undefined);
  const organizationRows = selected
    ? rows.filter((row) => row.organization_id === selected)
    : [];
  const operations = unique(
    organizationRows
      .filter((row) => row.operation_id)
      .map((row) => ({
        operationId: row.operation_id as string,
        name: row.operation_name || 'Operation',
      })),
    'operationId',
  );
  if (
    requested.operationId &&
    !operations.some((item) => item.operationId === requested.operationId)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const operationRows = requested.operationId
    ? organizationRows.filter(
        (row) =>
          row.operation_id === requested.operationId || !row.operation_id,
      )
    : organizationRows;
  const sites = unique(
    operationRows
      .filter((row) => row.site_id)
      .map((row) => ({ siteId: row.site_id as string, name: row.site_name })),
    'siteId',
  );
  if (
    requested.siteId &&
    !sites.some((item) => item.siteId === requested.siteId)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const scoped = requested.siteId
    ? operationRows.filter(
        (row) => row.site_id === requested.siteId || !row.site_id,
      )
    : operationRows;
  const visibleOperations = unique(
    scoped
      .filter((row) => row.operation_id)
      .map((row) => ({
        operationId: row.operation_id as string,
        name: row.operation_name || 'Operation',
      })),
    'operationId',
  );
  const visibleSites = unique(
    scoped
      .filter((row) => row.site_id)
      .map((row) => ({ siteId: row.site_id as string, name: row.site_name })),
    'siteId',
  );
  const activeOperation =
    visibleOperations.length === 1 ? visibleOperations[0] : undefined;
  const activeSite = visibleSites.length === 1 ? visibleSites[0] : undefined;
  // The resolved site narrows authority only when it was selected or when
  // every role in scope is assigned to sites. Operation- and organization-wide
  // roles are never narrowed by their operation's placement.
  const siteConfined =
    scoped.length > 0 && scoped.every((row) => row.site_scoped);
  const siteScoped =
    activeSite !== undefined && (Boolean(requested.siteId) || siteConfined);
  const siteRunsOperation =
    siteScoped &&
    scoped.some(
      (row) =>
        row.site_runs_operation === true &&
        row.site_id === activeSite.siteId &&
        row.operation_id === activeOperation?.operationId,
    );
  const state =
    organizations.length === 0
      ? 'none'
      : selected
        ? 'resolved'
        : 'selection_required';
  return {
    organizations,
    workspace: {
      state,
      organizationId: selected ?? null,
      organizationName:
        organizations.find((item) => item.organizationId === selected)?.name ??
        null,
      operationId: activeOperation?.operationId ?? null,
      operationName: activeOperation?.name ?? null,
      siteId: activeSite?.siteId ?? null,
      siteName: activeSite?.name ?? null,
      siteScoped,
      siteRunsOperation,
      selectedSiteId: requested.siteId ?? null,
      roles: [...new Set(scoped.map((row) => row.role_code))],
      capabilities: [...new Set(scoped.map((row) => row.permission_code))],
      operationIds: visibleOperations.map((item) => item.operationId),
      organizationWide: scoped.some((row) => !row.operation_id),
    },
  };
}

/** The workspace is one site of a program that also runs elsewhere, or of no
 * chosen program, so work on the whole program is outside it. */
export function siteIsPartOfOperation(workspace: Workspace): boolean {
  return workspace.siteScoped && !workspace.siteRunsOperation;
}

function unique<T extends Record<string, unknown>>(
  rows: T[],
  key: keyof T,
): T[] {
  const seen = new Set<unknown>();
  return rows.filter((row) => {
    if (seen.has(row[key])) {
      return false;
    }
    seen.add(row[key]);
    return true;
  });
}

interface SessionRow extends QueryResultRow {
  session_id: string;
  account_id: string;
  actor_person_id: string;
  represented_person_id: string | null;
  grant_id: string | null;
  grant_kind: string | null;
  purpose: string | null;
  given_name: string;
  family_name: string;
  represented_given_name: string | null;
  represented_family_name: string | null;
  expires_at: Date;
  authentication_method: string;
  allowed: boolean;
  code: string;
}

export async function resolvePrincipal(
  sql: Sql,
  digest: string,
): Promise<SessionPrincipal> {
  const result = await sql.query<SessionRow>(
    `SELECT session_id, account_id, actor_person_id, represented_person_id, grant_id, grant_kind,
            purpose, given_name, family_name, represented_given_name, represented_family_name,
            expires_at, authentication_method, allowed, code
     FROM becomuna_auth.resolve_session($1)`,
    [digest],
  );
  const row = result.rows[0];
  if (
    !row?.allowed ||
    !row.represented_person_id ||
    !row.grant_id ||
    !row.grant_kind
  ) {
    // Only a credential that resolved to a session learns why it ended.
    throw new ApiError(
      401,
      'unauthenticated',
      'Authentication is required.',
      undefined,
      row?.session_id
        ? { [sessionStateHeader]: sessionEndState(row.code) }
        : undefined,
    );
  }
  return {
    sessionId: row.session_id,
    accountId: row.account_id,
    actorPersonId: row.actor_person_id,
    representedPersonId: row.represented_person_id,
    grantId: row.grant_id,
    grantKind: row.grant_kind,
    purpose: row.purpose,
    digest,
    givenName: row.given_name,
    familyName: row.family_name,
    representedGivenName: row.represented_given_name ?? row.given_name,
    representedFamilyName: row.represented_family_name ?? row.family_name,
    expiresAt: row.expires_at.toISOString(),
    authenticationMethod: row.authentication_method,
  };
}

const operationPermissions = new Set([
  'manage_organization',
  'read_catalog',
  'write_catalog',
  'write_enrollment',
  'read_academic_record',
  'issue_academic_record',
  'read_attendance',
  'write_attendance',
  'read_custody_status',
  'read_safeguarding',
  'write_safeguarding',
  'read_student_health',
  'write_student_health',
  'read_student_support',
  'write_student_support',
  'write_conference',
]);
const directoryPermissions = new Set(['read_directory', 'manage_organization']);

/** Every operation of an organization, read in ordered pages so a network
 * of any size expands completely rather than truncating at one page. */
async function listAllOperations(
  sql: Sql,
  organizationId: string,
): Promise<{ id: string; name: string }[]> {
  const operations: { id: string; name: string }[] = [];
  for await (const page of keysetPages(
    (after) =>
      sql.query<{ id: string; name: string }>(
        `SELECT id, name FROM becomuna_auth.list_operations($1, $2, $3)`,
        [organizationId, 100, after],
      ),
    (row) => row.id,
  )) {
    operations.push(...page);
  }
  return operations;
}

/** The actor's workspace rows. Organization-wide roles that carry an
 * operation-level permission are expanded to the organization's operations,
 * so the operation projected at sign-in is accepted when it is selected on
 * later requests. Operations are listed only where the actor already holds
 * directory access, which the directory function itself requires. Sign-in and
 * every authenticated request share this query.
 */
export async function listActorWorkspaces(
  sql: Sql,
): Promise<{ rows: WorkspaceRow[] }> {
  const { rows } = await sql.query<WorkspaceRow>(
    `SELECT organization_id, organization_name, operation_id, operation_name,
            site_id, site_name, role_code, permission_code, site_scoped
     FROM becomuna_auth.actor_workspaces()`,
  );
  const directory = new Set(
    rows
      .filter((row) => directoryPermissions.has(row.permission_code))
      .map((row) => row.organization_id),
  );
  const expandable = rows.filter(
    (row) =>
      !row.operation_id &&
      !row.site_id &&
      operationPermissions.has(row.permission_code) &&
      directory.has(row.organization_id),
  );
  const expanded: WorkspaceRow[] = [];
  for (const organizationId of new Set(
    expandable.map((row) => row.organization_id),
  )) {
    const operations = await listAllOperations(sql, organizationId);
    for (const row of expandable.filter(
      (item) => item.organization_id === organizationId,
    )) {
      for (const operation of operations) {
        expanded.push({
          ...row,
          operation_id: operation.id,
          operation_name: operation.name,
          site_id: null,
          site_name: null,
        });
      }
    }
  }
  return { rows: [...rows, ...expanded, ...(await ledOperations(sql, rows))] };
}

interface LedOperationRow extends QueryResultRow {
  site_id: string;
  operation_id: string;
  operation_name: string;
  whole: boolean;
}

/** A site leader's role names a site and no program. Their workspace also
 * lists the programs at that site, so they can work in one. The role's own
 * rows stay as they are. A database that has not given leaders this work yet
 * has no such list and is not asked. */
async function ledOperations(
  sql: Sql,
  rows: readonly WorkspaceRow[],
): Promise<WorkspaceRow[]> {
  const led = rows.filter(
    (row) => row.role_code === 'site_leader' && row.site_id,
  );
  if (!led.some((row) => row.permission_code === 'write_enrollment')) return [];
  const operations = await sql.query<LedOperationRow>(
    `SELECT site_id, operation_id, operation_name, whole
     FROM becomuna_auth.site_leader_operations()`,
  );
  return operations.rows.flatMap((operation) =>
    led
      .filter((row) => row.site_id === operation.site_id)
      .map((row) => ({
        ...row,
        operation_id: operation.operation_id,
        operation_name: operation.operation_name,
        site_runs_operation: operation.whole,
      })),
  );
}

async function withPrincipal<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  const digest = digestCredential(credential);
  const selected = activeSelection(organizationId);
  let resolved: { sessionId: string; digest: string } | undefined;
  try {
    return await database.run(
      { readOnly, ...(isolation ? { isolation } : {}) },
      async (sql) => {
        const session = await resolvePrincipal(sql, digest);
        resolved = { sessionId: session.sessionId, digest };
        await sql.query(
          `SELECT set_config('becomuna.actor_person_id', $1, true)`,
          [session.actorPersonId],
        );
        const workspaces = await listActorWorkspaces(sql);
        const projected = projectWorkspace(workspaces.rows, selected);
        await sql.query(
          `SELECT
         set_config('becomuna.workspace_organization_id', $1, true),
         set_config('becomuna.workspace_operation_ids', $2, true),
         set_config('becomuna.workspace_organization_wide', $3, true)`,
          [
            projected.workspace.organizationId ?? '',
            projected.workspace.operationIds.join(','),
            String(projected.workspace.organizationWide),
          ],
        );
        return work(sql, { ...session, ...projected });
      },
    );
  } finally {
    // Authenticated use, including a denied command, is session activity.
    if (resolved) await recordSessionActivity(database, resolved);
  }
}

/** Session-scoped SQL with RLS runtime applied; no attribution or workspace guards. */
export function withSessionSql<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql) => work(sql),
    organizationId,
    isolation,
  );
}

/**
 * Principal projection without foundation precondition wrappers.
 * Scope helpers (launch, care, instruction operation scope) own attribution when needed.
 */
export function withSessionPrincipal<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    work,
    organizationId,
    isolation,
  );
}

export function requireWorkspaceSelection(principal: Principal): void {
  if (principal.workspace.state === 'selection_required') {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization workspace before this action.',
      { fields: { 'X-Becomuna-Organization': ['organization'] } },
    );
  }
}

export function requireOperationWorkspace(
  principal: Principal,
  operationId: string,
): void {
  requireWorkspaceSelection(principal);
  if (!principal.workspace.operationIds.includes(operationId)) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

interface ClassScopeRow extends QueryResultRow {
  organization_id: string;
  operation_id: string;
  as_teacher: boolean;
  as_learner: boolean;
}

export async function classScope(
  sql: Sql,
  classId: string,
): Promise<ClassScopeRow | undefined> {
  const result = await sql.query<ClassScopeRow>(
    `SELECT organization_id, operation_id, as_teacher, as_learner
     FROM becomuna_auth.class_scope($1)`,
    [classId],
  );
  return result.rows[0];
}

export function classInWorkspace(
  principal: Principal,
  scope: { organization_id: string; operation_id: string },
): boolean {
  if (principal.workspace.state !== 'resolved') {
    return true;
  }
  if (principal.workspace.organizationId !== scope.organization_id) {
    return false;
  }
  if (
    principal.workspace.operationId &&
    principal.workspace.operationId !== scope.operation_id
  ) {
    return false;
  }
  return (
    principal.workspace.organizationWide ||
    principal.workspace.operationIds.includes(scope.operation_id)
  );
}

export async function requireTeacherWorkspace(
  sql: Sql,
  principal: Principal,
  classId: string,
): Promise<void> {
  const scope = await classScope(sql, classId);
  if (!scope?.as_teacher) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  requireWorkspaceSelection(principal);
  if (!classInWorkspace(principal, scope)) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

export function requireCommandAttribution(principal: Principal): void {
  if (
    principal.grantKind !== 'self' ||
    principal.representedPersonId !== principal.actorPersonId
  ) {
    throw new ApiError(
      403,
      'context_required',
      'This command is attributed to the authenticated person. Restore that person’s own context; name the other person as the subject of the operation.',
      { fields: { representedPersonId: ['self context'] } },
    );
  }
}

/** Organization-level commands cannot broaden an explicitly selected
 * operation or site. Automatically projected single-operation workspaces
 * are not explicit selections.
 */
export function requireOrganizationLevelSelection(
  principal: Principal,
  organizationId: string,
): void {
  requireWorkspaceSelection(principal);
  if (
    principal.workspace.state !== 'resolved' ||
    principal.workspace.organizationId !== organizationId ||
    !principal.workspace.organizationWide
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const selection = activeSelection();
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
}

export interface OrganizationCommand {
  sessionId: string;
  digest: string;
  organizationId: string;
}

/** Shared organization-wide command preconditions with a stable actor projection. */
export function requireOrganizationCommand(
  principal: Principal,
  organizationId: string,
): OrganizationCommand {
  requireCommandAttribution(principal);
  requireOrganizationLevelSelection(principal, organizationId);
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId,
  };
}

/** Organization-wide work that still needs the full principal projection. */
export function withOrganizationLevelPrincipal<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      requireOrganizationCommand(principal, organizationId);
      return work(sql, principal);
    },
    organizationId,
    isolation,
  );
}

/** Work on the organization's records that a site leader may also do from the
 * site. A role over the organization keeps the organization-wide requirement;
 * for a site workspace the called function decides what the leader may do. */
export function withOrganizationOrSitePrincipal<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      if (!principal.workspace.siteScoped) {
        requireOrganizationCommand(principal, organizationId);
        return work(sql, principal);
      }
      requireCommandAttribution(principal);
      requireWorkspaceSelection(principal);
      if (principal.workspace.organizationId !== organizationId) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      return work(sql, principal);
    },
    organizationId,
  );
}

/** Organization-wide work that also requires manage_organization capability. */
export function requireManageOrganizationCommand(
  principal: Principal,
  organizationId: string,
): OrganizationCommand {
  const command = requireOrganizationCommand(principal, organizationId);
  if (!principal.workspace.capabilities.includes('manage_organization')) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return command;
}

/** Organization-wide reads and commands with attribution enforced up front. */
export function withOrganizationCommand<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, command: OrganizationCommand) => Promise<T>,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) =>
      work(sql, requireOrganizationCommand(principal, organizationId)),
    organizationId,
    isolation,
  );
}

/** Organization-wide work with manage_organization enforced up front. */
export function withManageOrganizationCommand<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, command: OrganizationCommand) => Promise<T>,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) =>
      work(sql, requireManageOrganizationCommand(principal, organizationId)),
    organizationId,
    isolation,
  );
}

/** Organization-wide work needing the full principal and manage_organization. */
export function withManageOrganizationPrincipal<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  isolation?: 'serializable',
): Promise<T> {
  return withOrganizationLevelPrincipal(
    database,
    credential,
    organizationId,
    readOnly,
    async (sql, principal) => {
      requireManageOrganizationCommand(principal, organizationId);
      return work(sql, principal);
    },
    isolation,
  );
}

/** The site rule shared by every workspace resource check and list filter.
 * An explicitly selected site must match exactly. A site-scoped workspace
 * excludes other sites but not work without a site (an online session),
 * which grants decide. Resolved site metadata alone never narrows. */
export function siteInWorkspace(
  principal: Principal,
  resourceSiteId: string | null,
): boolean {
  const { selectedSiteId, siteId, siteScoped } = principal.workspace;
  if (selectedSiteId !== null) {
    return selectedSiteId === resourceSiteId;
  }
  return !siteScoped || resourceSiteId === null || siteId === resourceSiteId;
}

export interface ResourceScope {
  organization_id: string;
  operation_id: string;
  site_id: string | null;
}

/** The canonical resource workspace guard. The resource must lie in the
 * resolved organization and operations. An explicitly selected site must
 * match the resource's site exactly. A site-confined workspace excludes
 * resources at other sites but not work without a site (an online session),
 * which its grants decide. With `participants`, an actor without any
 * workspace (a learner or guardian) passes through to the database, whose
 * participation grants remain authoritative. A missing scope is not found.
 */
export function requireResourceInWorkspace(
  principal: Principal,
  scope: ResourceScope | undefined,
  options: { participants?: boolean } = {},
): asserts scope is ResourceScope {
  requireWorkspaceSelection(principal);
  if (!scope) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (options.participants && principal.workspace.state === 'none') {
    return;
  }
  if (
    principal.workspace.state !== 'resolved' ||
    !classInWorkspace(principal, scope) ||
    !siteInWorkspace(principal, scope.site_id)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

/** Apply the shared attribution and workspace preconditions in their original order. */
export function requireAttributedWorkspace(principal: Principal): void {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
}

/** Organization managers acting on operation-scoped class authority. */
export function requireOrganizationStaffInOperationClass(
  principal: Principal,
  path: { organizationId: string; operationId: string },
  forbiddenMessage: string,
): {
  sessionId: string;
  digest: string;
  organizationId: string;
  operationId: string;
} {
  requireAttributedWorkspace(principal);
  if (
    principal.workspace.state !== 'resolved' ||
    !classInWorkspace(principal, {
      organization_id: path.organizationId,
      operation_id: path.operationId,
    }) ||
    !principal.workspace.capabilities.includes('manage_organization')
  ) {
    throw new ApiError(403, 'forbidden', forbiddenMessage);
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId: path.organizationId,
    operationId: path.operationId,
  };
}

/**
 * Self-attributed work whose authorization the database function or a module
 * scope helper owns, so it does not require workspace selection up front
 * (for example establishing an organization, or acting on a path-named one).
 */
export function withCommandAttributionBoundary<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      requireCommandAttribution(principal);
      return work(sql, principal);
    },
    organizationId,
    isolation,
  );
}

/** Self-attributed commands with workspace selection enforced up front. */
export function withAttributedPrincipal<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      requireAttributedWorkspace(principal);
      return work(sql, principal);
    },
    organizationId,
    isolation,
  );
}

/** Workspace selection without requiring self-attribution (delegation reads). */
export function withWorkspacePrincipal<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
  organizationId?: string,
  isolation?: 'serializable',
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      requireWorkspaceSelection(principal);
      return work(sql, principal);
    },
    organizationId,
    isolation,
  );
}
