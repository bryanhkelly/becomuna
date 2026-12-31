import type { Sql } from '../../foundation/database.js';
import type {
  LaunchScope,
  RequirementInput,
  SiteMediaInput,
  SiteMediaObject,
} from './contracts.js';

export interface LaunchCommand extends LaunchScope {
  sessionId: string;
  digest: string;
}

export interface LaunchRow {
  id: string;
  state: string;
}

export interface TaskRow extends LaunchRow {
  title: string;
}

export function createLaunch(sql: Sql, input: LaunchCommand, id: string) {
  return sql.query<LaunchRow>(
    'SELECT * FROM becomuna_auth.ws06_create_launch($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      id,
    ],
  );
}

export function finishLaunch(sql: Sql, input: LaunchCommand, launchId: string) {
  return sql.query<LaunchRow>(
    'SELECT * FROM becomuna_auth.ws06_finish_launch($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
    ],
  );
}

export function createTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  id: string,
  title: string,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_create_task($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      id,
      title,
    ],
  );
}

export function listTasks(
  sql: Sql,
  scope: LaunchScope,
  launchId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_list_tasks($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      launchId,
      limit,
      after,
    ],
  );
}

export function addTaskDependency(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
  prerequisiteId: string,
  id: string,
) {
  return sql.query<{ id: string; task_id: string; prerequisite_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_add_task_dependency($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
      prerequisiteId,
      id,
    ],
  );
}

export function completeTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_complete_task($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
    ],
  );
}

export function assignTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
  assigneeId: string | null,
  expectedAssigneeId: string | null,
) {
  return sql.query<TaskRow & { assignee_id: string | null }>(
    'SELECT * FROM becomuna_auth.ws06_assign_task($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
      assigneeId,
      expectedAssigneeId,
    ],
  );
}

export function publishRequirement(
  sql: Sql,
  input: { sessionId: string; digest: string; organizationId: string },
  requirementId: string,
  versionId: string,
  body: RequirementInput,
) {
  return sql.query<{
    id: string;
    version_id: string;
    state: string;
    revision: number;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_requirement($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      requirementId,
      versionId,
      body.code,
      body.title,
      body.criterion,
    ],
  );
}

export function evaluateRequirement(
  sql: Sql,
  input: LaunchCommand,
  versionId: string,
  id: string,
  state: 'pending' | 'satisfied' | 'unsatisfied' | 'waived' | 'expired',
  documentVersionIds: string[],
) {
  return sql.query<{
    id: string;
    requirement_version_id: string;
    subject_id: string;
    state: string;
    actor_id: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_evaluate_requirement($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      versionId,
      id,
      state,
      documentVersionIds,
    ],
  );
}

export function launchReadiness(
  sql: Sql,
  scope: LaunchScope,
  launchId: string,
) {
  return sql.query<{
    id: string;
    state: string;
    total_tasks: number;
    completed_tasks: number;
    blocked_tasks: number;
    next_task_id: string | null;
  }>('SELECT * FROM becomuna_auth.ws06_launch_readiness($1,$2,$3,$4)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    launchId,
  ]);
}

export function listRequirementEvaluations(
  sql: Sql,
  scope: LaunchScope,
  versionId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    requirement_version_id: string;
    subject_id: string;
    state: string;
    actor_id: string;
    evaluated_at: Date;
  }>(
    'SELECT * FROM becomuna_auth.ws06_list_requirement_evaluations($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      versionId,
      limit,
      after,
    ],
  );
}

export function listTaskHistory(
  sql: Sql,
  scope: LaunchScope,
  launchId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    task_id: string;
    action: string;
    actor_id: string;
    occurred_at: Date;
    details: Record<string, unknown>;
  }>('SELECT * FROM becomuna_auth.ws06_list_task_history($1,$2,$3,$4,$5,$6)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    launchId,
    limit,
    after,
  ]);
}

export function launchOverview(sql: Sql, scope: LaunchScope, launchId: string) {
  return sql.query<{
    id: string;
    state: string;
    stages: Record<string, unknown> & { open: { ready: boolean } };
    blockers: string[];
    next_task_id: string | null;
  }>('SELECT * FROM becomuna_auth.ws06_launch_overview($1,$2,$3,$4)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    launchId,
  ]);
}

export function publishBrand(
  sql: Sql,
  input: LaunchCommand,
  body: {
    name: string;
    tokens: Record<string, unknown>;
    parentVersionId: string | null;
    media?: SiteMediaInput[];
  },
  brandId: string,
  versionId: string,
) {
  return sql.query<{
    id: string;
    version_id: string;
    revision: number;
    state: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_brand_with_media($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      brandId,
      versionId,
      body.name,
      body.tokens,
      body.parentVersionId,
      JSON.stringify(body.media ?? []),
    ],
  );
}

export function listWebsiteTemplates(sql: Sql) {
  return sql.query<{
    id: string;
    code: string;
    name: string;
    version_id: string;
    contract: Record<string, unknown>;
  }>('SELECT * FROM becomuna_auth.ws06_list_website_templates()');
}

export function createWebsite(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  bindingId: string,
  name: string,
) {
  return sql.query<{ id: string; state: string; site_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_create_website($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      bindingId,
      name,
    ],
  );
}

export function createWebsiteRevision(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  revisionId: string,
  body: {
    templateVersionId: string;
    brandVersionId: string;
    content: Record<string, unknown>;
    media?: SiteMediaInput[];
  },
) {
  return sql.query<{ id: string; revision: number; state: string }>(
    'SELECT * FROM becomuna_auth.ws06_create_website_revision_with_media($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      revisionId,
      body.templateVersionId,
      body.brandVersionId,
      body.content,
      JSON.stringify(body.media ?? []),
    ],
  );
}

export function grantWebsitePreview(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  revisionId: string,
  grantId: string,
  tokenDigest: string,
  granteeId: string | null,
  expiresAt: string,
) {
  return sql.query<{ id: string; expires_at: Date }>(
    'SELECT * FROM becomuna_auth.ws06_grant_website_preview($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      revisionId,
      grantId,
      tokenDigest,
      granteeId,
      expiresAt,
    ],
  );
}

export function revokeWebsitePreview(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  grantId: string,
) {
  return sql.query<{ id: string; revoked_at: Date }>(
    'SELECT * FROM becomuna_auth.ws06_revoke_website_preview($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      grantId,
    ],
  );
}

export function resolveWebsitePreview(sql: Sql, tokenDigest: string) {
  return sql.query<{
    grant_id: string;
    website_id: string;
    revision_id: string;
    revision: number;
    content: Record<string, unknown>;
    template_contract: Record<string, unknown>;
    brand_tokens: Record<string, unknown>;
    expires_at: Date;
    media: SiteMediaObject[];
  }>(
    'SELECT * FROM becomuna_auth.ws06_resolve_website_preview_with_media($1)',
    [tokenDigest],
  );
}

export function publishWebsiteForm(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  formId: string,
  versionId: string,
  body: {
    kind: string;
    configuration: Record<string, unknown>;
    consentText: string;
  },
) {
  return sql.query<{
    id: string;
    version_id: string;
    revision: number;
    state: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_website_form($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      formId,
      versionId,
      body.kind,
      body.configuration,
      body.consentText,
    ],
  );
}

export function captureWebsiteInterest(
  sql: Sql,
  submissionId: string,
  formId: string,
  versionId: string,
  prospectId: string,
  consentId: string,
  response: Record<string, unknown>,
) {
  return sql.query<{ id: string; submitted_at: Date }>(
    'SELECT * FROM becomuna_auth.ws06_capture_website_interest($1,$2,$3,$4,$5,$6)',
    [submissionId, formId, versionId, prospectId, consentId, response],
  );
}

export function approveWebsiteRevision(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  revisionId: string,
  reviewId: string,
  evidenceId: string | null,
) {
  return sql.query<{ id: string; state: string; review_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_approve_website_revision($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      revisionId,
      reviewId,
      evidenceId,
    ],
  );
}

export function publishWebsite(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  revisionId: string,
  publicationId: string,
) {
  return sql.query<{
    id: string;
    website_revision_id: string;
    published_at: Date;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_website($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      revisionId,
      publicationId,
    ],
  );
}

export function withdrawWebsite(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
) {
  return sql.query<{ id: string; withdrawn_at: Date }>(
    'SELECT * FROM becomuna_auth.ws06_withdraw_website($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
    ],
  );
}

export function websiteAddress(
  sql: Sql,
  scope: LaunchScope,
  websiteId: string,
) {
  return sql.query<{
    state: 'not_published' | 'awaiting_launch_approval' | 'live';
    address: string | null;
  }>('SELECT * FROM becomuna_auth.ws06_website_address($1,$2,$3,$4)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    websiteId,
  ]);
}

/** The names the site's organization and the site have claimed. */
export function siteAddressNames(sql: Sql, scope: LaunchScope) {
  return sql.query<{
    profile: { organizationSlug: string | null; siteSlug: string | null };
  }>('SELECT becomuna_auth.get_site_profile_settings($1,$2) AS profile', [
    scope.organizationId,
    scope.siteId,
  ]);
}

export interface WebsiteDomainRow {
  id: string;
  hostname: string;
  state: 'pending' | 'verified' | 'active' | 'disabled';
  verified_at: Date | null;
}

export function websiteForms(sql: Sql, scope: LaunchScope, websiteId: string) {
  return sql.query<{
    id: string;
    kind: string;
    version_id: string;
    revision: number;
    consent_text: string | null;
    published_at: Date;
  }>('SELECT * FROM becomuna_auth.ws06_website_forms($1,$2,$3,$4)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    websiteId,
  ]);
}

export function websiteDomains(
  sql: Sql,
  scope: LaunchScope,
  websiteId: string,
) {
  return sql.query<WebsiteDomainRow>(
    'SELECT * FROM becomuna_auth.ws06_website_domains($1,$2,$3,$4)',
    [scope.organizationId, scope.operationId, scope.siteId, websiteId],
  );
}

export function recordWebsiteDomainCheck(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  domainId: string,
  ready: boolean,
) {
  return sql.query<WebsiteDomainRow>(
    'SELECT * FROM becomuna_auth.ws06_record_website_domain_check($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      domainId,
      ready,
    ],
  );
}

export function requestWebsiteDomain(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  domainId: string,
  hostname: string,
) {
  return sql.query<WebsiteDomainRow>(
    'SELECT * FROM becomuna_auth.ws06_request_website_domain($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      domainId,
      hostname,
    ],
  );
}

export function listSiteWebsites(
  sql: Sql,
  scope: LaunchScope,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    name: string;
    status: string;
    created_at: Date;
    latest_revision: number | null;
    published_revision: number | null;
  }>('SELECT * FROM becomuna_auth.ws06_list_site_websites($1,$2,$3,$4,$5)', [
    scope.organizationId,
    scope.operationId,
    scope.siteId,
    limit,
    after,
  ]);
}

export function listWebsiteRevisions(
  sql: Sql,
  scope: LaunchScope,
  websiteId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    revision: number;
    state: string;
    created_at: Date;
    template_version_id: string;
    brand_version_id: string;
    brand_tokens: Record<string, unknown>;
    content: Record<string, unknown>;
    published: boolean;
  }>(
    'SELECT * FROM becomuna_auth.ws06_list_website_revisions($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      websiteId,
      limit,
      after,
    ],
  );
}

export function listWebsitePublications(
  sql: Sql,
  scope: LaunchScope,
  websiteId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    revision_id: string;
    revision: number;
    content: Record<string, unknown>;
    template_contract: Record<string, unknown>;
    brand_tokens: Record<string, unknown>;
    published_at: Date;
    withdrawn_at: Date | null;
  }>(
    'SELECT * FROM becomuna_auth.ws06_list_website_publications($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      websiteId,
      limit,
      after,
    ],
  );
}

export function resolvePublicWebsite(sql: Sql, hostname: string) {
  return sql.query<{
    website_id: string;
    publication_id: string;
    revision_id: string;
    revision: number;
    content: Record<string, unknown>;
    template_contract: Record<string, unknown>;
    brand_tokens: Record<string, unknown>;
    published_at: Date;
    media: SiteMediaObject[];
  }>('SELECT * FROM becomuna_auth.ws06_resolve_public_website_with_media($1)', [
    hostname,
  ]);
}

export interface PublicOfferingRow {
  deployment_id: string;
  title: string;
  description: string;
  credit_eligible: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  registration_closes_at: Date | null;
  prices: { amount: string; currency: string; validTo: string | null }[];
}

export interface PublicEventRow {
  event_id: string;
  title: string;
  description: string | null;
  purpose: string;
  event_state: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  site_name: string | null;
}

const publicEventColumns = `event_id, title, description, purpose, event_state,
  starts_at, ends_at, timezone, site_name`;

export function publicWebsiteEvents(sql: Sql, hostname: string, limit: number) {
  return sql.query<PublicEventRow>(
    `SELECT ${publicEventColumns}
     FROM becomuna_auth.public_website_events($1,$2)`,
    [hostname, limit],
  );
}

export function publicWebsiteEvent(
  sql: Sql,
  hostname: string,
  eventId: string,
) {
  return sql.query<PublicEventRow>(
    `SELECT ${publicEventColumns}
     FROM becomuna_auth.public_website_event($1,$2)`,
    [hostname, eventId],
  );
}

/** The hostname must already resolve to a published website. */
export function publicWebsiteExists(sql: Sql, hostname: string) {
  return sql.query<{ website_id: string }>(
    'SELECT website_id FROM becomuna_auth.ws06_resolve_public_website($1)',
    [hostname],
  );
}

export function publicWebsiteOfferings(
  sql: Sql,
  hostname: string,
  limit: number,
) {
  return sql.query<PublicOfferingRow>(
    `SELECT deployment_id, title, description, credit_eligible, starts_at,
            ends_at, registration_closes_at, prices
     FROM becomuna_auth.public_website_offerings($1,$2)`,
    [hostname, limit],
  );
}

export function siteWebsiteOfferings(
  sql: Sql,
  scope: LaunchScope,
  limit: number,
) {
  return sql.query<PublicOfferingRow>(
    `SELECT deployment_id, title, description, credit_eligible, starts_at,
            ends_at, registration_closes_at, prices
     FROM becomuna_auth.ws06_site_website_offerings($1,$2,$3,$4)`,
    [scope.organizationId, scope.operationId, scope.siteId, limit],
  );
}

export async function siteWebsiteTimeZone(
  sql: Sql,
  scope: LaunchScope,
): Promise<string> {
  const result = await sql.query<{ time_zone: string | null }>(
    `SELECT becomuna_auth.ws06_site_website_time_zone($1,$2,$3) AS time_zone`,
    [scope.organizationId, scope.operationId, scope.siteId],
  );
  return checkedTimeZone(result.rows[0]?.time_zone);
}

export function previewWebsiteOfferings(
  sql: Sql,
  tokenDigest: string,
  limit: number,
) {
  return sql.query<PublicOfferingRow>(
    `SELECT deployment_id, title, description, credit_eligible, starts_at,
            ends_at, registration_closes_at, prices
     FROM becomuna_auth.ws06_preview_website_offerings($1,$2)`,
    [tokenDigest, limit],
  );
}

export async function previewWebsiteTimeZone(
  sql: Sql,
  tokenDigest: string,
): Promise<string> {
  const result = await sql.query<{ time_zone: string | null }>(
    'SELECT becomuna_auth.ws06_preview_website_time_zone($1) AS time_zone',
    [tokenDigest],
  );
  return checkedTimeZone(result.rows[0]?.time_zone);
}

function checkedTimeZone(zone: string | null | undefined): string {
  const value = zone ?? 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}

export async function publicWebsiteTimeZone(
  sql: Sql,
  hostname: string,
): Promise<string> {
  const result = await sql.query<{ time_zone: string | null }>(
    'SELECT becomuna_auth.public_website_time_zone($1) AS time_zone',
    [hostname],
  );
  return checkedTimeZone(result.rows[0]?.time_zone);
}

export function createGoLink(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  linkId: string,
  body: { code: string; destination: string; expiresAt: string | null },
) {
  return sql.query<{
    id: string;
    code: string;
    destination: string;
    expires_at: Date | null;
  }>(
    'SELECT * FROM becomuna_auth.ws06_create_go_link($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      linkId,
      body.code,
      body.destination,
      body.expiresAt,
    ],
  );
}

export function revokeGoLink(
  sql: Sql,
  input: LaunchCommand,
  websiteId: string,
  linkId: string,
) {
  return sql.query<{ id: string; state: string }>(
    'SELECT * FROM becomuna_auth.ws06_revoke_go_link($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      websiteId,
      linkId,
    ],
  );
}

export function resolveGoLink(sql: Sql, code: string) {
  return sql.query<{ id: string; website_id: string; destination: string }>(
    'SELECT * FROM becomuna_auth.ws06_resolve_go_link($1)',
    [code],
  );
}

export function publishQualification(
  sql: Sql,
  input: LaunchCommand,
  definitionId: string,
  versionId: string,
  body: {
    code: string;
    title: string;
    purpose: string;
    surveyVersionId: string | null;
    requirementVersionIds: string[];
  },
) {
  return sql.query<{
    id: string;
    version_id: string;
    revision: number;
    state: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_qualification($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      definitionId,
      versionId,
      body.code,
      body.title,
      body.purpose,
      body.surveyVersionId,
      body.requirementVersionIds,
    ],
  );
}

export function createQualificationApplication(
  sql: Sql,
  input: LaunchCommand,
  applicationId: string,
  body: {
    versionId: string;
    responseId: string | null;
    deploymentId: string | null;
    previousApplicationId: string | null;
  },
) {
  return sql.query<{ id: string; state: string; version_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_create_qualification_application($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      applicationId,
      body.versionId,
      body.responseId,
      body.deploymentId,
      body.previousApplicationId,
    ],
  );
}

export function submitQualificationApplication(
  sql: Sql,
  input: LaunchCommand,
  applicationId: string,
) {
  return sql.query<{ id: string; state: string; submitted_at: Date }>(
    'SELECT * FROM becomuna_auth.ws06_submit_qualification_application($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      applicationId,
    ],
  );
}

export function requestQualificationEvidence(
  sql: Sql,
  input: LaunchCommand,
  applicationId: string,
  requestId: string,
  requirementId: string,
  dueAt: string | null,
) {
  return sql.query<{ id: string; state: string; requirement_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_request_qualification_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      applicationId,
      requirementId,
      requestId,
      dueAt,
    ],
  );
}

export function submitQualificationEvidence(
  sql: Sql,
  input: LaunchCommand,
  requestId: string,
  evidenceId: string,
  evaluationId: string | null,
  documentVersionId: string | null,
) {
  return sql.query<{ id: string; state: string }>(
    'SELECT * FROM becomuna_auth.ws06_submit_qualification_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      requestId,
      evidenceId,
      evaluationId,
      documentVersionId,
    ],
  );
}

export function decideQualification(
  sql: Sql,
  input: LaunchCommand,
  applicationId: string,
  decisionId: string,
  body: {
    decision: string;
    conditions: Record<string, unknown>;
    conditionRequirementIds: string[];
    validTo: string | null;
    evidenceIds: string[];
    supersedesId: string | null;
  },
) {
  return sql.query<{ id: string; decision: string; is_current: boolean }>(
    'SELECT * FROM becomuna_auth.ws06_decide_qualification($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      applicationId,
      decisionId,
      body.decision,
      body.conditions,
      body.conditionRequirementIds,
      body.validTo,
      body.evidenceIds,
      body.supersedesId,
    ],
  );
}

export function grantOperatingAuthorization(
  sql: Sql,
  input: LaunchCommand,
  authorizationId: string,
  body: {
    jurisdictionId: string | null;
    kind: string;
    deploymentId: string | null;
    qualificationDecisionId: string;
    validTo: string | null;
  },
) {
  return sql.query<{
    id: string;
    state: string;
    qualification_decision_id: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_grant_operating_authorization($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      authorizationId,
      body.jurisdictionId,
      body.kind,
      body.deploymentId,
      body.qualificationDecisionId,
      body.validTo,
    ],
  );
}

export function publishLaunchPackage(
  sql: Sql,
  input: LaunchCommand,
  packageId: string,
  releaseId: string,
  body: {
    brandVersionId: string;
    title: string;
    content: Record<string, unknown>;
  },
) {
  return sql.query<{
    id: string;
    release_id: string;
    revision: number;
    state: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_launch_package($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      packageId,
      releaseId,
      body.brandVersionId,
      body.title,
      body.content,
    ],
  );
}

export function createInterestEvent(
  sql: Sql,
  input: LaunchCommand,
  interestEventId: string,
  body: { eventId: string; deploymentId: string | null; title: string },
) {
  return sql.query<{ id: string; event_id: string; title: string }>(
    'SELECT * FROM becomuna_auth.ws06_create_interest_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      interestEventId,
      body.eventId,
      body.deploymentId,
      body.title,
    ],
  );
}

export function listReleasedProfessionalProfiles(
  sql: Sql,
  scope: LaunchScope,
  websiteId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    consent_id: string;
    profile_version_id: string;
    profile: {
      displayName: string;
      title: string;
      biography: string;
      expertise: string[];
    };
  }>(
    'SELECT * FROM becomuna_auth.list_website_professional_profiles($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      websiteId,
      limit,
      after,
    ],
  );
}

export interface ManagedGoLinkCommand {
  sessionId: string;
  digest: string;
  organizationId: string;
}

export interface ManagedGoLinkInput {
  code: string;
  title: string;
  siteId: string | null;
  classId: string | null;
  startsAt: string;
  expiresAt: string | null;
}

export interface ManagedGoLinkRow {
  id: string;
  code: string;
  title: string;
  kind: string;
  site_id: string | null;
  class_id: string | null;
  state: string;
  starts_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
}

export function createManagedGoLink(
  sql: Sql,
  command: ManagedGoLinkCommand,
  id: string,
  input: ManagedGoLinkInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.create_managed_go_link($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
    [
      command.sessionId,
      command.digest,
      command.organizationId,
      id,
      input.code,
      input.title,
      input.siteId,
      input.classId,
      input.startsAt,
      input.expiresAt,
    ],
  );
}

export function transitionManagedGoLink(
  sql: Sql,
  command: ManagedGoLinkCommand,
  id: string,
  action: 'pause' | 'resume' | 'revoke',
) {
  return sql.query<{ state: string }>(
    'SELECT becomuna_auth.transition_managed_go_link($1,$2,$3,$4,$5) AS state',
    [command.sessionId, command.digest, command.organizationId, id, action],
  );
}

export function listManagedGoLinks(
  sql: Sql,
  command: ManagedGoLinkCommand,
  limit: number,
  after: string | null,
  search: string | null,
) {
  return sql.query<ManagedGoLinkRow>(
    'SELECT * FROM becomuna_auth.list_managed_go_links($1,$2,$3,$4,$5,$6)',
    [
      command.sessionId,
      command.digest,
      command.organizationId,
      limit,
      after,
      search,
    ],
  );
}

export function resolveGoLinkDestination(sql: Sql, code: string) {
  return sql.query<{
    id: string;
    kind: string;
    website_id: string | null;
    destination: string | null;
    site_id: string | null;
    class_id: string | null;
  }>('SELECT * FROM becomuna_auth.resolve_go_link_destination($1)', [code]);
}

/** Frozen 0076 registry command; it re-checks organization management. */
export function registerInstalledTemplatePack(
  sql: Sql,
  command: { sessionId: string; digest: string; organizationId: string },
  pack: {
    templateId: string;
    versionId: string;
    code: string;
    displayName: string;
    contract: Record<string, unknown>;
  },
) {
  return sql.query<{
    template_id: string;
    version_id: string;
    revision: number;
    state: string;
    replayed: boolean;
  }>(
    'SELECT * FROM becomuna_auth.ws06_register_installed_template_pack($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      command.sessionId,
      command.digest,
      command.organizationId,
      pack.templateId,
      pack.versionId,
      pack.code,
      pack.displayName,
      pack.contract,
    ],
  );
}

type SiteStoryConsentRow = {
  consent_id: string;
  decision: string;
  recorded_at: Date;
  actor_id: string;
};

/** The site's most recent Site Story reuse decision (0179), if any. */
export function getSiteStoryConsent(sql: Sql, scope: LaunchScope) {
  return sql.query<SiteStoryConsentRow>(
    'SELECT * FROM becomuna_auth.ws06_site_story_consent($1,$2,$3)',
    [scope.organizationId, scope.operationId, scope.siteId],
  );
}

export function recordSiteStoryConsent(
  sql: Sql,
  input: LaunchCommand,
  consentId: string,
  granted: boolean,
) {
  return sql.query<SiteStoryConsentRow>(
    'SELECT * FROM becomuna_auth.ws06_record_site_story_consent($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      consentId,
      granted,
    ],
  );
}

type SiteStoryRow = { story: string; updated_at: Date };

/** The site's story in its own words (0180), if one is saved. */
export function getSiteStory(sql: Sql, scope: LaunchScope) {
  return sql.query<SiteStoryRow>(
    'SELECT * FROM becomuna_auth.ws06_site_story($1,$2,$3)',
    [scope.organizationId, scope.operationId, scope.siteId],
  );
}

/** Save the site's story; blank removes it. */
export function setSiteStory(
  sql: Sql,
  input: LaunchCommand,
  story: string | null,
) {
  return sql.query<{ story: string | null; updated_at: Date | null }>(
    'SELECT * FROM becomuna_auth.ws06_set_site_story($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      story,
    ],
  );
}
