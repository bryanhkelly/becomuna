import { installedSiteKind } from '../../../../../packages/website-renderer/site-renderer.mjs';
import type { Database, Sql } from '../../foundation/database.js';
import {
  requireResourceInWorkspace,
  withAttributedPrincipal,
  withOrganizationCommand,
  withOrganizationLevelPrincipal,
  withSessionSql,
  type Principal,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMatchingField,
  requireMutationResult as one,
  requireVisibleResult as onePublic,
} from '../../foundation/errors.js';
import {
  deterministicId,
  digestCredential,
} from '../../foundation/identity.js';
import {
  instant,
  numericText,
  pageOf,
  pageInput,
} from '../../foundation/http.js';
import {
  publicEntry,
  publicProgramSteps,
  type PublicStep,
} from '../../foundation/registration-policy.js';
import type {
  LaunchScope,
  LaunchTarget,
  RequirementInput,
  SiteMediaInput,
  SiteMediaObject,
  SiteMediaSigner,
} from './contracts.js';
import {
  domainReady,
  isPlatformHostname,
  type DomainProvider,
} from './domain-provider.js';
import { isSiteAddress, siteAddressCandidates } from './site-address.js';
import * as repository from './repository.js';
import * as workspaceRepository from './workspace-repository.js';
import {
  isTemplateRendered,
  projectRenderedWebsite,
} from './website-rendering.js';
import {
  compileWebsiteRevisionFromBrief,
  isVersionedWebsiteTemplate,
} from './website-authoring.js';
import {
  installTemplateReleasePacks,
  type TemplateReleaseApproval,
  type TemplateReleasePayloadPack,
} from './template-install.js';

export function requireLaunchScope(principal: Principal, scope: LaunchScope) {
  requireResourceInWorkspace(principal, {
    organization_id: scope.organizationId,
    operation_id: scope.operationId,
    site_id: scope.siteId,
  });
}

// Public and bearer-preview content must not expose the internal subject
// or consent identifiers used to authorize a site story. Staff publication
// history retains the original versioned evidence.
function publicWebsiteContent(content: Record<string, unknown>) {
  const safeContent = { ...content };
  delete safeContent['featuredProfileSelections'];
  // Reserved server-generated projection; never trust authored HTML.
  delete safeContent['renderedWebsite'];
  const story = safeContent['siteStory'];
  if (!story || typeof story !== 'object' || Array.isArray(story)) {
    return safeContent;
  }
  const projected = { ...(story as Record<string, unknown>) };
  delete projected['consentId'];
  delete projected['subjectId'];
  return { ...safeContent, siteStory: projected };
}

/** One public offering contract item (listPublicWebsiteOfferings). */
function publicOffering(
  row: repository.PublicOfferingRow,
  steps: ReadonlyMap<string, PublicStep>,
) {
  const step = steps.get(row.deployment_id);
  return {
    deploymentId: row.deployment_id,
    title: row.title,
    description: row.description,
    creditEligible: row.credit_eligible,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
    registrationClosesAt: instant(
      step ? step.closesAt : row.registration_closes_at,
    ),
    prices: row.prices.map((price) => ({
      amount: numericText(price.amount),
      currency: price.currency,
      validTo: instant(price.validTo),
    })),
    action: { path: `/discover/${row.deployment_id}` },
    entry: publicEntry(step, row.prices.length ? 'purchase' : 'register'),
  };
}

async function publicOfferings(
  sql: Sql,
  rows: readonly repository.PublicOfferingRow[],
) {
  const steps = await publicProgramSteps(
    sql,
    rows.map((row) => row.deployment_id),
  );
  return rows.map((row) => publicOffering(row, steps));
}

/** Preview must show the Programs page a visitor will see even when the
 * published application origin is unset. The renderer accepts only a bare
 * HTTPS origin for offer links; this reserved origin is used only in preview. */
const previewFallbackOrigin = 'https://preview.becomuna.invalid';

function websiteDomain(row: repository.WebsiteDomainRow) {
  return {
    id: row.id,
    hostname: row.hostname,
    state: row.state,
    verifiedAt: row.verified_at?.toISOString() ?? null,
  };
}

export function createLaunchService(
  database: Database,
  signMedia?: SiteMediaSigner,
  publicAppOrigin?: string,
  domains?: DomainProvider,
  siteAddressDomain?: string,
  hostedFormsKeyed = false,
) {
  const previewAppOrigin = publicAppOrigin ?? previewFallbackOrigin;

  /** The default addresses this site may have, best first. */
  function siteAddresses(credential: string, scope: LaunchScope) {
    return withAttributedPrincipal(
      database,
      credential,
      true,
      async (sql, principal) => {
        requireLaunchScope(principal, scope);
        if (!siteAddressDomain) return [];
        const { profile } = one(
          (await repository.siteAddressNames(sql, scope)).rows,
        );
        return siteAddressCandidates(
          siteAddressDomain,
          profile,
          publicAppOrigin,
        );
      },
    );
  }

  /** Gives the website one of its site's default addresses. The platform runs
   * that domain, so there is no DNS record to wait for; the address still
   * opens only while the site's launch approval stands. */
  function connectSiteAddress(
    credential: string,
    scope: LaunchScope,
    websiteId: string,
    hostname: string,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      false,
      async (sql, principal) => {
        requireLaunchScope(principal, scope);
        const input = {
          ...scope,
          sessionId: principal.sessionId,
          digest: principal.digest,
        };
        const requested = one(
          (
            await repository.requestWebsiteDomain(
              sql,
              input,
              websiteId,
              deterministicId(['ws06-site-address', websiteId, hostname]),
              hostname,
            )
          ).rows,
        );
        return one(
          (
            await repository.recordWebsiteDomainCheck(
              sql,
              input,
              websiteId,
              requested.id,
              true,
            )
          ).rows,
        );
      },
    );
  }

  /** Whether the website's current publication is made from a template the
   * renderer draws. Only such a website opens at a school's own address. */
  async function publishedFromTemplate(
    sql: Parameters<typeof repository.listWebsitePublications>[0],
    scope: LaunchScope,
    websiteId: string,
  ) {
    const pageSize = 100;
    let after: string | null = null;
    let page: Awaited<ReturnType<typeof repository.listWebsitePublications>>;
    do {
      page = await repository.listWebsitePublications(
        sql,
        scope,
        websiteId,
        pageSize,
        after,
      );
      const current = page.rows.find((row) => row.withdrawn_at === null);
      if (current) return isTemplateRendered(current.template_contract);
      after = page.rows.at(-1)?.id ?? null;
    } while (page.rows.length === pageSize);
    return false;
  }

  /** A website published from a template gets the best default address nobody
   * holds, once. */
  async function ensureSiteAddress(
    credential: string,
    scope: LaunchScope,
    websiteId: string,
  ) {
    if (!siteAddressDomain) return;
    const held = await withAttributedPrincipal(
      database,
      credential,
      true,
      async (sql, principal) => {
        requireLaunchScope(principal, scope);
        if (!(await publishedFromTemplate(sql, scope, websiteId))) return null;
        return (await repository.websiteDomains(sql, scope, websiteId)).rows;
      },
    );
    if (!held) return;
    if (held.some((row) => isSiteAddress(row.hostname, siteAddressDomain))) {
      return;
    }
    for (const hostname of await siteAddresses(credential, scope)) {
      try {
        await connectSiteAddress(credential, scope, websiteId, hostname);
        return;
      } catch (error) {
        // Another of the organization's websites has it: try the longer one.
        if (!(error instanceof ApiError && error.statusCode === 409)) {
          throw error;
        }
      }
    }
  }

  function offeringsInput(
    timeZone: string,
    items: Awaited<ReturnType<typeof publicOfferings>>,
  ) {
    return {
      appOrigin: previewAppOrigin,
      timeZone,
      response: { items },
    };
  }
  function deliverMedia(items: SiteMediaObject[], expiresAt?: Date) {
    if (items.length === 0) return [];
    const expiresInSeconds = expiresAt
      ? Math.min(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000) - 1)
      : 60;
    if (expiresInSeconds < 1) {
      throw new ApiError(404, 'not_found', 'The resource was not found.');
    }
    if (!signMedia) {
      throw new ApiError(503, 'unavailable', 'Private storage is unavailable.');
    }
    return items.map((item) => ({
      source: item.source,
      purpose: item.purpose,
      assetId: item.assetId,
      contentType: item.contentType,
      size: item.size,
      url: signMedia(item, expiresInSeconds),
      expiresInSeconds,
    }));
  }

  // A host page is assembled from several governed reads. A single snapshot
  // prevents a re-publication from mixing an old revision with another
  // revision's current operational data.
  function resolvePreviewSource(token: string) {
    const digest = digestCredential(token);
    return database.run(
      { readOnly: true, isolation: 'serializable' },
      async (sql) => {
        const row = onePublic(
          (await repository.resolveWebsitePreview(sql, digest)).rows,
        );
        const offerings = offeringsInput(
          await repository.previewWebsiteTimeZone(sql, digest),
          await publicOfferings(
            sql,
            (await repository.previewWebsiteOfferings(sql, digest, 48)).rows,
          ),
        );
        return { row, offerings };
      },
    );
  }

  function resolvePublishedSource(hostname: string, includeEvents = false) {
    return database.run(
      { readOnly: true, isolation: 'serializable' },
      async (sql) => {
        const row = onePublic(
          (await repository.resolvePublicWebsite(sql, hostname)).rows,
        );
        const offerings = publicAppOrigin
          ? {
              appOrigin: publicAppOrigin,
              timeZone: await repository.publicWebsiteTimeZone(sql, hostname),
              response: {
                items: await publicOfferings(
                  sql,
                  (await repository.publicWebsiteOfferings(sql, hostname, 48))
                    .rows,
                ),
              },
            }
          : undefined;
        const events = includeEvents
          ? (await repository.publicWebsiteEvents(sql, hostname, 48)).rows
          : [];
        return { row, offerings, events };
      },
    );
  }

  return {
    // Internal only: no raw snapshot or operational row is returned by HTTP.
    resolveHostPublication(hostname: string) {
      // Inquiry token checks need only the current authorized publication;
      // do not render the page or query operational projections.
      return database.run({ readOnly: true }, async (sql) => {
        const result = await repository.resolvePublicWebsite(sql, hostname);
        return result.rows[0]?.publication_id ?? null;
      });
    },
    resolveHostPublicMedia(hostname: string) {
      return database.run(
        { readOnly: true },
        async (sql) =>
          onePublic((await repository.resolvePublicWebsite(sql, hostname)).rows)
            .media,
      );
    },
    async resolveHostPublicSource(hostname: string) {
      const { row, offerings, events } = await resolvePublishedSource(
        hostname,
        true,
      );
      return {
        visibility: 'published' as const,
        publicationId: row.publication_id,
        snapshot: row,
        ...(offerings ? { offerings } : {}),
        events,
      };
    },
    async resolveHostPreviewSource(token: string) {
      const { row, offerings } = await resolvePreviewSource(token);
      return {
        visibility: 'preview' as const,
        expiresAt: row.expires_at,
        snapshot: row,
        offerings,
        events: [],
      };
    },
    createLaunch(
      credential: string,
      scope: LaunchScope,
      idempotencyKey: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const id = deterministicId([
            'ws06-launch',
            principal.actorPersonId,
            scope.organizationId,
            idempotencyKey,
          ]);
          const result = await repository.createLaunch(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            id,
          );
          return one(result.rows);
        },
      );
    },
    finishLaunch(credential: string, scope: LaunchScope, launchId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const result = await repository.finishLaunch(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            launchId,
          );
          return one(result.rows);
        },
      );
    },
    createTask(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      body: { title: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const id = deterministicId([
            'ws06-task',
            principal.actorPersonId,
            scope.organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.createTask(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            launchId,
            id,
            body.title,
          );
          return one(result.rows);
        },
      );
    },
    addTaskDependency(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      taskId: string,
      body: { prerequisiteId: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const id = deterministicId([
            'ws06-task-dependency',
            principal.actorPersonId,
            scope.organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.addTaskDependency(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            launchId,
            taskId,
            body.prerequisiteId,
            id,
          );
          const row = one(result.rows);
          return {
            id: row.id,
            taskId: row.task_id,
            prerequisiteId: row.prerequisite_id,
          };
        },
      );
    },
    completeTask(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      taskId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const result = await repository.completeTask(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            launchId,
            taskId,
          );
          return one(result.rows);
        },
      );
    },
    assignTask(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      taskId: string,
      body: { assigneeId: string | null; expectedAssigneeId: string | null },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const result = await repository.assignTask(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            launchId,
            taskId,
            body.assigneeId,
            body.expectedAssigneeId,
          );
          const row = one(result.rows);
          return {
            id: row.id,
            state: row.state,
            title: row.title,
            assigneeId: row.assignee_id,
          };
        },
      );
    },
    publishRequirement(
      credential: string,
      organizationId: string,
      body: RequirementInput,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const parts = [
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ];
          const result = await repository.publishRequirement(
            sql,
            {
              organizationId,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            deterministicId(['ws06-requirement', ...parts]),
            deterministicId(['ws06-requirement-version', ...parts]),
            body,
          );
          const row = one(result.rows);
          return {
            id: row.id,
            versionId: row.version_id,
            state: row.state,
            revision: row.revision,
          };
        },
      );
    },
    evaluateRequirement(
      credential: string,
      scope: LaunchScope,
      versionId: string,
      body: {
        state: 'pending' | 'satisfied' | 'unsatisfied' | 'waived' | 'expired';
        documentVersionIds: string[];
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const id = deterministicId([
            'ws06-requirement-evaluation',
            principal.actorPersonId,
            scope.organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.evaluateRequirement(
            sql,
            {
              ...scope,
              sessionId: principal.sessionId,
              digest: principal.digest,
            },
            versionId,
            id,
            body.state,
            body.documentVersionIds,
          );
          const row = one(result.rows);
          return {
            id: row.id,
            requirementVersionId: row.requirement_version_id,
            subjectId: row.subject_id,
            state: row.state,
            actorId: row.actor_id,
          };
        },
      );
    },
    launchReadiness(credential: string, scope: LaunchScope, launchId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = onePublic(
            (await repository.launchReadiness(sql, scope, launchId)).rows,
          );
          return {
            id: row.id,
            state: row.state,
            totalTasks: row.total_tasks,
            completedTasks: row.completed_tasks,
            blockedTasks: row.blocked_tasks,
            nextTaskId: row.next_task_id,
          };
        },
      );
    },
    listRequirementEvaluations(
      credential: string,
      scope: LaunchScope,
      versionId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listRequirementEvaluations(
            sql,
            scope,
            versionId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (item) => item.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              requirementVersionId: row.requirement_version_id,
              subjectId: row.subject_id,
              actorId: row.actor_id,
              state: row.state,
              evaluatedAt: row.evaluated_at.toISOString(),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listTasks(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listTasks(
            sql,
            scope,
            launchId,
            fetchLimit,
            after,
          );
          return pageOf(result.rows, limit, (item) => item.id);
        },
      );
    },
    listTaskHistory(
      credential: string,
      scope: LaunchScope,
      launchId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listTaskHistory(
            sql,
            scope,
            launchId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (item) => item.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              taskId: row.task_id,
              action: row.action,
              actorId: row.actor_id,
              occurredAt: row.occurred_at.toISOString(),
              details: row.details,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    launchOverview(credential: string, scope: LaunchScope, launchId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = onePublic(
            (await repository.launchOverview(sql, scope, launchId)).rows,
          );
          const siteMissing = workspaceRepository.siteDetailsMissing(
            await workspaceRepository.readSiteFacts(sql, {
              ...scope,
              launchId,
            }),
          );
          return {
            id: row.id,
            state: row.state,
            stages: row.stages,
            blockers: [
              ...row.blockers,
              ...(siteMissing.length > 0 ? ['site_details_incomplete'] : []),
            ],
            nextTaskId: row.next_task_id,
          };
        },
      );
    },
    publishBrand(
      credential: string,
      scope: LaunchScope,
      body: {
        name: string;
        tokens: Record<string, unknown>;
        parentVersionId: string | null;
        media?: SiteMediaInput[];
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.publishBrand(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                body,
                deterministicId([
                  'ws06-brand',
                  scope.organizationId,
                  body.idempotencyKey,
                ]),
                deterministicId([
                  'ws06-brand-version',
                  scope.organizationId,
                  body.idempotencyKey,
                ]),
              )
            ).rows,
          );
          return {
            id: row.id,
            versionId: row.version_id,
            revision: row.revision,
            state: row.state,
          };
        },
      );
    },
    /**
     * Template releases are global, so only an actor holding the platform
     * permission install_website_templates who also manages the selected
     * organization (the audit scope) may install one. 0107 re-checks both
     * and the trusted release identity in the database.
     */
    installWebsiteTemplateRelease(
      credential: string,
      organizationId: string,
      approval: TemplateReleaseApproval,
      packs: ReadonlyArray<TemplateReleasePayloadPack>,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        (sql, principal) => {
          const capabilities = principal.workspace.capabilities;
          if (
            !capabilities.includes('manage_organization') ||
            !capabilities.includes('install_website_templates')
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return installTemplateReleasePacks(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
            },
            approval,
            packs,
          );
        },
      );
    },
    listWebsiteTemplates(credential: string) {
      return withSessionSql(database, credential, true, async (sql) =>
        (await repository.listWebsiteTemplates(sql)).rows.map((row) => ({
          id: row.id,
          code: row.code,
          name: row.name,
          versionId: row.version_id,
          contract: row.contract,
        })),
      );
    },
    createWebsite(
      credential: string,
      scope: LaunchScope,
      body: { name: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const websiteId = deterministicId([
            'ws06-website',
            principal.actorPersonId,
            scope.siteId,
            body.idempotencyKey,
          ]);
          const row = one(
            (
              await repository.createWebsite(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                deterministicId(['ws06-website-binding', websiteId]),
                body.name,
              )
            ).rows,
          );
          return { id: row.id, state: row.state, siteId: row.site_id };
        },
      );
    },
    listReleasedProfessionalProfiles(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const rows = await repository.listReleasedProfessionalProfiles(
            sql,
            scope,
            websiteId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.consent_id);
          return {
            items: page.items.map((row) => ({
              consentId: row.consent_id,
              profileVersionId: row.profile_version_id,
              profile: {
                displayName: row.profile.displayName,
                title: row.profile.title,
                biography: row.profile.biography,
                expertise: row.profile.expertise,
              },
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    createWebsiteRevision(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      body: {
        templateVersionId: string;
        brandVersionId: string;
        content: Record<string, unknown>;
        media?: SiteMediaInput[];
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.createWebsiteRevision(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                deterministicId([
                  'ws06-website-revision',
                  principal.actorPersonId,
                  websiteId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return { id: row.id, revision: row.revision, state: row.state };
        },
      );
    },
    createWebsiteRevisionFromBrief(
      credential: string,
      target: LaunchTarget,
      websiteId: string,
      body: {
        templateVersionId: string;
        brandVersionId: string;
        briefRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, target);
          const { rows: workstreams } = await workspaceRepository.readWorkspace(
            sql,
            target,
          );
          const websiteBrand = workstreams.find(
            (row) => row.key === 'website_brand',
          );
          if (!websiteBrand) {
            throw new ApiError(
              404,
              'not_found',
              'Launch workspace is unavailable.',
            );
          }
          requireMatchingField(
            websiteBrand.brief_revision,
            body.briefRevision,
            new ApiError(
              409,
              'conflict',
              'The brief changed. Refresh before compiling the website draft.',
            ),
          );
          const briefRow = one(
            (
              await workspaceRepository.listBriefRevisions(
                sql,
                target,
                'website_brand',
                body.briefRevision,
                { limit: 1, after: null },
              )
            ).rows,
          );
          const templates = (await repository.listWebsiteTemplates(sql)).rows;
          const template = templates.find(
            (row) => row.version_id === body.templateVersionId,
          );
          if (!template || !isVersionedWebsiteTemplate(template.contract)) {
            throw new ApiError(
              422,
              'invalid_precondition',
              'Select an installed versioned design pack.',
            );
          }
          const content = compileWebsiteRevisionFromBrief(
            'website_brand',
            briefRow.content.fields,
            websiteBrand.decided_paths,
            template.contract,
            websiteId,
          );
          const row = one(
            (
              await repository.createWebsiteRevision(
                sql,
                {
                  ...target,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                deterministicId([
                  'ws06-website-revision-brief',
                  principal.actorPersonId,
                  websiteId,
                  String(body.briefRevision),
                  body.idempotencyKey,
                ]),
                {
                  templateVersionId: body.templateVersionId,
                  brandVersionId: body.brandVersionId,
                  content,
                },
              )
            ).rows,
          );
          return { id: row.id, revision: row.revision, state: row.state };
        },
      );
    },
    grantWebsitePreview(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      revisionId: string,
      body: { expiresAt: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const token = deterministicId([
            'ws06-preview-token',
            principal.digest,
            revisionId,
            body.idempotencyKey,
          ]);
          const row = one(
            (
              await repository.grantWebsitePreview(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                revisionId,
                deterministicId([
                  'ws06-website-preview',
                  principal.actorPersonId,
                  revisionId,
                  body.idempotencyKey,
                ]),
                digestCredential(token),
                null,
                body.expiresAt,
              )
            ).rows,
          );
          return {
            id: row.id,
            token,
            expiresAt: row.expires_at.toISOString(),
          };
        },
      );
    },
    revokeWebsitePreview(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      grantId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.revokeWebsitePreview(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                grantId,
              )
            ).rows,
          );
          return { id: row.id, revokedAt: row.revoked_at.toISOString() };
        },
      );
    },
    /** A website's published forms, and whether this API signs hosted forms
     * with a key that outlives a restart. */
    listWebsiteForms(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { rows } = await repository.websiteForms(sql, scope, websiteId);
          return {
            hostedDelivery: hostedFormsKeyed
              ? ('ready' as const)
              : ('not_configured' as const),
            items: rows.map((row) => ({
              id: row.id,
              kind: row.kind,
              versionId: row.version_id,
              revision: row.revision,
              consentText: row.consent_text,
              publishedAt: row.published_at.toISOString(),
            })),
          };
        },
      );
    },
    publishWebsiteForm(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      body: {
        kind: string;
        configuration: Record<string, unknown>;
        consentText: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const parts = [
            principal.actorPersonId,
            websiteId,
            body.idempotencyKey,
          ];
          const row = one(
            (
              await repository.publishWebsiteForm(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                deterministicId(['ws06-website-form', ...parts]),
                deterministicId(['ws06-website-form-version', ...parts]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            versionId: row.version_id,
            revision: row.revision,
            state: row.state,
          };
        },
      );
    },
    captureWebsiteInterest(
      formId: string,
      versionId: string,
      body: {
        prospectId: string;
        consentId: string;
        response: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return database.run({ readOnly: false }, async (sql) => {
        const row = onePublic(
          (
            await repository.captureWebsiteInterest(
              sql,
              deterministicId([
                'ws06-website-interest',
                formId,
                versionId,
                body.prospectId,
                body.idempotencyKey,
              ]),
              formId,
              versionId,
              body.prospectId,
              body.consentId,
              body.response,
            )
          ).rows,
        );
        return { id: row.id, submittedAt: row.submitted_at.toISOString() };
      });
    },
    approveWebsiteRevision(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      revisionId: string,
      body: { evidenceId: string | null; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.approveWebsiteRevision(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                revisionId,
                deterministicId([
                  'ws06-website-review',
                  principal.actorPersonId,
                  revisionId,
                  body.idempotencyKey,
                ]),
                body.evidenceId,
              )
            ).rows,
          );
          return {
            id: row.id,
            state: row.state,
            reviewId: row.review_id,
          };
        },
      );
    },
    async publishWebsite(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      revisionId: string,
      body: { idempotencyKey: string },
    ) {
      const publication = await withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.publishWebsite(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                revisionId,
                deterministicId([
                  'ws06-website-publication',
                  principal.actorPersonId,
                  revisionId,
                  body.idempotencyKey,
                ]),
              )
            ).rows,
          );
          return {
            id: row.id,
            websiteRevisionId: row.website_revision_id,
            publishedAt: row.published_at.toISOString(),
          };
        },
      );
      // The publication stands without it. Publishing again, or asking for the
      // address by name, gives one that could not be given now.
      await ensureSiteAddress(credential, scope, websiteId).catch(() => {});
      return publication;
    },
    withdrawWebsite(credential: string, scope: LaunchScope, websiteId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.withdrawWebsite(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
              )
            ).rows,
          );
          return { id: row.id, withdrawnAt: row.withdrawn_at.toISOString() };
        },
      );
    },
    /** The website's address on Becomuna, and whether the public can open it. */
    getWebsiteAddress(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (await repository.websiteAddress(sql, scope, websiteId)).rows,
          );
          const { rows } = await repository.websiteDomains(
            sql,
            scope,
            websiteId,
          );
          const siteAddress = rows.find(
            (domain) =>
              domain.state === 'active' &&
              isSiteAddress(domain.hostname, siteAddressDomain),
          )?.hostname;
          return {
            state: row.state,
            address: row.address,
            siteAddress:
              siteAddress &&
              (await publishedFromTemplate(sql, scope, websiteId))
                ? siteAddress
                : null,
          };
        },
      );
    },
    /** The website's own domains, newest first. */
    listWebsiteDomains(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { rows } = await repository.websiteDomains(
            sql,
            scope,
            websiteId,
          );
          return {
            target: domains?.target ?? null,
            items: rows.map(websiteDomain),
          };
        },
      );
    },
    /** Asks for a domain and checks it with the provider. Asking again checks
     * again. The provider is called between the two transactions. */
    async requestWebsiteDomain(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      body: { hostname: string; idempotencyKey: string },
    ) {
      const hostname = body.hostname.trim().toLowerCase();
      if (
        isSiteAddress(hostname, siteAddressDomain) &&
        (await siteAddresses(credential, scope)).includes(hostname)
      ) {
        return {
          ...websiteDomain(
            await connectSiteAddress(credential, scope, websiteId, hostname),
          ),
          connection: 'ready' as const,
          target: domains?.target ?? null,
        };
      }
      if (
        hostname === siteAddressDomain ||
        isSiteAddress(hostname, siteAddressDomain) ||
        isPlatformHostname(hostname, domains?.target, publicAppOrigin)
      ) {
        throw new ApiError(
          422,
          'DOMAIN_NOT_ALLOWED',
          'Use a domain that belongs to your site.',
        );
      }
      const command = <T>(
        work: (
          sql: Parameters<typeof repository.requestWebsiteDomain>[0],
          input: Parameters<typeof repository.requestWebsiteDomain>[1],
          person: string,
        ) => Promise<T>,
      ) =>
        withAttributedPrincipal(
          database,
          credential,
          false,
          async (sql, principal) => {
            requireLaunchScope(principal, scope);
            return work(
              sql,
              {
                ...scope,
                sessionId: principal.sessionId,
                digest: principal.digest,
              },
              principal.actorPersonId,
            );
          },
        );
      const requested = await command(async (sql, input, person) =>
        one(
          (
            await repository.requestWebsiteDomain(
              sql,
              input,
              websiteId,
              deterministicId([
                'ws06-website-domain',
                person,
                websiteId,
                body.idempotencyKey,
              ]),
              hostname,
            )
          ).rows,
        ),
      );
      const target = domains?.target ?? null;
      if (!domains) {
        return {
          ...websiteDomain(requested),
          connection: 'not_available' as const,
          target,
        };
      }
      let ready: boolean;
      try {
        ready = domainReady(await domains.ensure(requested.hostname));
      } catch {
        // Unknown is not "not ready": keep the state the last answer gave.
        return {
          ...websiteDomain(requested),
          connection: 'unconfirmed' as const,
          target,
        };
      }
      const checked = await command(async (sql, input) =>
        one(
          (
            await repository.recordWebsiteDomainCheck(
              sql,
              input,
              websiteId,
              requested.id,
              ready,
            )
          ).rows,
        ),
      );
      return {
        ...websiteDomain(checked),
        connection: ready ? ('ready' as const) : ('waiting' as const),
        target,
      };
    },
    /** The site's story in its own words, or null when none is saved. */
    getSiteStory(credential: string, scope: LaunchScope) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = (await repository.getSiteStory(sql, scope)).rows[0];
          return siteStoryView(row);
        },
      );
    },
    /** Save the site's story; blank removes it. Saving it again changes nothing. */
    setSiteStory(
      credential: string,
      scope: LaunchScope,
      body: { story: string | null },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const story = body.story?.trim() ?? '';
          if (story.length > 2000) {
            throw new ApiError(
              400,
              'invalid_request',
              'The site story is at most 2000 characters.',
            );
          }
          const row = (
            await repository.setSiteStory(
              sql,
              {
                ...scope,
                sessionId: principal.sessionId,
                digest: principal.digest,
              },
              story || null,
            )
          ).rows[0];
          return siteStoryView(row);
        },
      );
    },
    /** Whether the site's Site Story may be reused as website copy. */
    getSiteStoryConsent(credential: string, scope: LaunchScope) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = (await repository.getSiteStoryConsent(sql, scope))
            .rows[0];
          return siteStoryConsentView(row);
        },
      );
    },
    /** Grant or revoke reuse of the site's Site Story as website copy. */
    recordSiteStoryConsent(
      credential: string,
      scope: LaunchScope,
      body: { granted: boolean; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.recordSiteStoryConsent(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId([
                  'ws06-site-story-consent',
                  principal.actorPersonId,
                  scope.siteId,
                  body.idempotencyKey,
                ]),
                body.granted,
              )
            ).rows,
          );
          return siteStoryConsentView(row);
        },
      );
    },
    /**
     * Render an unsaved design-pack draft for the site's editor: the studio's
     * wireframes and draft preview. Nothing is stored. Live open-registration
     * offerings are bound from the site (0190), without a published hostname
     * or PUBLIC_APP_ORIGIN. The database authorizes the site and the template
     * must be a published design pack.
     */
    renderWebsiteDraft(
      credential: string,
      scope: LaunchScope,
      body: {
        templateVersionId: string;
        brandTokens: Record<string, unknown>;
        content: Record<string, unknown>;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          await repository.listSiteWebsites(sql, scope, 1, null);
          const template = (
            await repository.listWebsiteTemplates(sql)
          ).rows.find(
            (row) =>
              row.version_id === body.templateVersionId &&
              row.contract['kind'] === 'becomuna-website-pack/v2',
          );
          if (!template) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const offerings = offeringsInput(
            await repository.siteWebsiteTimeZone(sql, scope),
            await publicOfferings(
              sql,
              (await repository.siteWebsiteOfferings(sql, scope, 48)).rows,
            ),
          );
          const projected = projectRenderedWebsite(
            {
              template_contract: template.contract,
              brand_tokens: body.brandTokens,
              content: body.content,
              media: [],
            },
            [],
            offerings,
          );
          const rendered = projected?.['renderedWebsite'] as
            | { title: string; definitionDigest: string; html: string }
            | undefined;
          if (!rendered) {
            throw new ApiError(
              422,
              'invalid_precondition',
              'The pinned website renderer or revision is unavailable.',
            );
          }
          return {
            title: rendered.title,
            definitionDigest: rendered.definitionDigest,
            html: rendered.html,
          };
        },
      );
    },
    listSiteWebsites(
      credential: string,
      scope: LaunchScope,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listSiteWebsites(
            sql,
            scope,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (item) => item.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              name: row.name,
              status: row.status,
              createdAt: row.created_at.toISOString(),
              latestRevision: row.latest_revision,
              publishedRevision: row.published_revision,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listWebsiteRevisions(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listWebsiteRevisions(
            sql,
            scope,
            websiteId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (item) => item.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              revision: row.revision,
              state: row.state,
              createdAt: row.created_at.toISOString(),
              templateVersionId: row.template_version_id,
              brandVersionId: row.brand_version_id,
              brandTokens: row.brand_tokens,
              content: row.content,
              published: row.published,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listWebsitePublications(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listWebsitePublications(
            sql,
            scope,
            websiteId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (item) => item.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              revisionId: row.revision_id,
              revision: row.revision,
              content: row.content,
              templateContract: row.template_contract,
              brandTokens: row.brand_tokens,
              publishedAt: row.published_at.toISOString(),
              withdrawnAt: row.withdrawn_at?.toISOString() ?? null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    async resolveWebsitePreview(token: string) {
      const { row, offerings } = await resolvePreviewSource(token);
      const media = deliverMedia(row.media, row.expires_at);
      return {
        grantId: row.grant_id,
        websiteId: row.website_id,
        revisionId: row.revision_id,
        revision: row.revision,
        content:
          projectRenderedWebsite(row, media, offerings) ??
          publicWebsiteContent(row.content),
        templateContract: row.template_contract,
        brandTokens: row.brand_tokens,
        expiresAt: row.expires_at.toISOString(),
        media,
      };
    },
    async resolvePublicWebsite(hostname: string) {
      const { row, offerings } = await resolvePublishedSource(hostname);
      // A school's own address shows its designed website or nothing. The
      // address on Becomuna, which has no dot, also shows the plain facts of a
      // website made without a template.
      if (
        hostname.includes('.') &&
        !isTemplateRendered(row.template_contract)
      ) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      const media = deliverMedia(row.media);
      return {
        websiteId: row.website_id,
        publicationId: row.publication_id,
        revisionId: row.revision_id,
        revision: row.revision,
        content:
          projectRenderedWebsite(row, media, offerings) ??
          publicWebsiteContent(row.content),
        templateContract: row.template_contract,
        brandTokens: row.brand_tokens,
        publishedAt: row.published_at.toISOString(),
        media,
        hostPages:
          row.template_contract['kind'] === installedSiteKind &&
          (hostname.includes('.') || publicAppOrigin !== undefined),
      };
    },
    /** Public offering contract for a published website: presentation facts,
     * current prices and the Becomuna path where a signed-in person buys or
     * registers. Disclosure follows open-audience registration windows. */
    /** Published, public organization events of the website's operations. */
    async publicWebsiteEvents(hostname: string) {
      return database.run({ readOnly: true }, async (sql) => {
        onePublic((await repository.publicWebsiteExists(sql, hostname)).rows);
        const result = await repository.publicWebsiteEvents(sql, hostname, 48);
        return { items: result.rows.map(publicEvent) };
      });
    },
    async publicWebsiteEvent(hostname: string, eventId: string) {
      return database.run({ readOnly: true }, async (sql) =>
        publicEvent(
          onePublic(
            (await repository.publicWebsiteEvent(sql, hostname, eventId)).rows,
          ),
        ),
      );
    },
    async publicWebsiteOfferings(hostname: string) {
      return database.run({ readOnly: true }, async (sql) => {
        onePublic((await repository.publicWebsiteExists(sql, hostname)).rows);
        const result = await repository.publicWebsiteOfferings(
          sql,
          hostname,
          48,
        );
        return {
          items: await publicOfferings(sql, result.rows),
          timeZone: await repository.publicWebsiteTimeZone(sql, hostname),
        };
      });
    },
    createManagedGoLink(
      credential: string,
      organizationId: string,
      body: repository.ManagedGoLinkInput & { idempotencyKey: string },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const id = deterministicId([
            'managed-go-link',
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
          return one(
            (
              await repository.createManagedGoLink(
                sql,
                {
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                  organizationId,
                },
                id,
                body,
              )
            ).rows,
          );
        },
      );
    },
    transitionManagedGoLink(
      credential: string,
      organizationId: string,
      id: string,
      action: 'pause' | 'resume' | 'revoke',
    ) {
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) => {
          const row = one(
            (await repository.transitionManagedGoLink(sql, command, id, action))
              .rows,
          );
          return { id, state: row.state };
        },
      );
    },
    listManagedGoLinks(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string; search?: string },
    ) {
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        true,
        async (sql, command) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listManagedGoLinks(
            sql,
            command,
            fetchLimit,
            after,
            query.search ?? null,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              code: row.code,
              title: row.title,
              kind: row.kind,
              siteId: row.site_id,
              classId: row.class_id,
              state: row.state,
              startsAt: row.starts_at.toISOString(),
              expiresAt: row.expires_at?.toISOString() ?? null,
              revokedAt: row.revoked_at?.toISOString() ?? null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    resolveGoLinkDestination(code: string) {
      return database.run({ readOnly: false }, async (sql) => {
        const row = onePublic(
          (await repository.resolveGoLinkDestination(sql, code)).rows,
        );
        return {
          id: row.id,
          kind: row.kind,
          websiteId: row.website_id,
          destination: row.destination,
          siteId: row.site_id,
          classId: row.class_id,
        };
      });
    },
    createGoLink(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      body: {
        code: string;
        destination: string;
        expiresAt: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.createGoLink(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                deterministicId([
                  'ws06-go-link',
                  principal.actorPersonId,
                  websiteId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            code: row.code,
            destination: row.destination,
            expiresAt: row.expires_at?.toISOString() ?? null,
          };
        },
      );
    },
    revokeGoLink(
      credential: string,
      scope: LaunchScope,
      websiteId: string,
      linkId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.revokeGoLink(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                websiteId,
                linkId,
              )
            ).rows,
          );
          return { id: row.id, state: row.state };
        },
      );
    },
    resolveGoLink(code: string) {
      return database.run({ readOnly: false }, async (sql) => {
        const row = onePublic((await repository.resolveGoLink(sql, code)).rows);
        return {
          id: row.id,
          websiteId: row.website_id,
          destination: row.destination,
        };
      });
    },
    publishQualification(
      credential: string,
      scope: LaunchScope,
      body: {
        code: string;
        title: string;
        purpose: string;
        surveyVersionId: string | null;
        requirementVersionIds: string[];
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.publishQualification(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId([
                  'ws06-qualification',
                  principal.actorPersonId,
                  scope.organizationId,
                  body.idempotencyKey,
                ]),
                deterministicId([
                  'ws06-qualification-version',
                  principal.actorPersonId,
                  scope.organizationId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            versionId: row.version_id,
            revision: row.revision,
            state: row.state,
          };
        },
      );
    },
    createQualificationApplication(
      credential: string,
      scope: LaunchScope,
      body: {
        versionId: string;
        responseId: string | null;
        deploymentId: string | null;
        previousApplicationId: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.createQualificationApplication(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId([
                  'ws06-qualification-application',
                  principal.actorPersonId,
                  scope.siteId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return { id: row.id, state: row.state, versionId: row.version_id };
        },
      );
    },
    submitQualificationApplication(
      credential: string,
      scope: LaunchScope,
      applicationId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.submitQualificationApplication(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                applicationId,
              )
            ).rows,
          );
          return {
            id: row.id,
            state: row.state,
            submittedAt: row.submitted_at.toISOString(),
          };
        },
      );
    },
    requestQualificationEvidence(
      credential: string,
      scope: LaunchScope,
      applicationId: string,
      body: {
        requirementId: string;
        dueAt: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.requestQualificationEvidence(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                applicationId,
                deterministicId([
                  'ws06-qualification-evidence-request',
                  principal.actorPersonId,
                  applicationId,
                  body.idempotencyKey,
                ]),
                body.requirementId,
                body.dueAt,
              )
            ).rows,
          );
          return {
            id: row.id,
            state: row.state,
            requirementId: row.requirement_id,
          };
        },
      );
    },
    submitQualificationEvidence(
      credential: string,
      scope: LaunchScope,
      requestId: string,
      body: {
        evaluationId: string | null;
        documentVersionId: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.submitQualificationEvidence(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                requestId,
                deterministicId([
                  'ws06-qualification-review-evidence',
                  principal.actorPersonId,
                  requestId,
                  body.idempotencyKey,
                ]),
                body.evaluationId,
                body.documentVersionId,
              )
            ).rows,
          );
          return { id: row.id, state: row.state };
        },
      );
    },
    decideQualification(
      credential: string,
      scope: LaunchScope,
      applicationId: string,
      body: {
        decision: string;
        conditions: Record<string, unknown>;
        conditionRequirementIds: string[];
        validTo: string | null;
        evidenceIds: string[];
        supersedesId: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.decideQualification(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                applicationId,
                deterministicId([
                  'ws06-qualification-decision',
                  principal.actorPersonId,
                  applicationId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            decision: row.decision,
            isCurrent: row.is_current,
          };
        },
      );
    },
    grantOperatingAuthorization(
      credential: string,
      scope: LaunchScope,
      body: {
        jurisdictionId: string | null;
        kind: string;
        deploymentId: string | null;
        qualificationDecisionId: string;
        validTo: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.grantOperatingAuthorization(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId([
                  'ws06-operating-authorization',
                  principal.actorPersonId,
                  scope.operationId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            state: row.state,
            qualificationDecisionId: row.qualification_decision_id,
          };
        },
      );
    },
    publishLaunchPackage(
      credential: string,
      scope: LaunchScope,
      body: {
        brandVersionId: string;
        title: string;
        content: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const parts = [
            principal.actorPersonId,
            scope.siteId,
            body.idempotencyKey,
          ];
          const row = one(
            (
              await repository.publishLaunchPackage(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId(['ws06-launch-package', ...parts]),
                deterministicId(['ws06-launch-package-release', ...parts]),
                body,
              )
            ).rows,
          );
          return {
            id: row.id,
            releaseId: row.release_id,
            revision: row.revision,
            state: row.state,
          };
        },
      );
    },
    createInterestEvent(
      credential: string,
      scope: LaunchScope,
      body: {
        eventId: string;
        deploymentId: string | null;
        title: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const row = one(
            (
              await repository.createInterestEvent(
                sql,
                {
                  ...scope,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                deterministicId([
                  'ws06-interest-event',
                  principal.actorPersonId,
                  scope.siteId,
                  body.idempotencyKey,
                ]),
                body,
              )
            ).rows,
          );
          return { id: row.id, eventId: row.event_id, title: row.title };
        },
      );
    },
  };
}

function publicEvent(row: repository.PublicEventRow) {
  return {
    id: row.event_id,
    title: row.title,
    description: row.description,
    purpose: row.purpose,
    state: row.event_state,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    timezone: row.timezone,
    siteName: row.site_name,
  };
}

function siteStoryConsentView(
  row: { consent_id: string; decision: string; recorded_at: Date } | undefined,
) {
  return {
    granted: row?.decision === 'granted',
    consentId: row?.consent_id ?? null,
    decision: row?.decision ?? null,
    recordedAt: row?.recorded_at.toISOString() ?? null,
  };
}

function siteStoryView(
  row: { story: string | null; updated_at: Date | null } | undefined,
) {
  return {
    story: row?.story ?? null,
    updatedAt: row?.updated_at?.toISOString() ?? null,
  };
}
