import type { Database } from '../../foundation/database.js';
import { withOrganizationLevelPrincipal } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import * as repository from './repository.js';

type CurriculumQuery = { limit?: number; cursor?: string; search?: string };

function projectCourse(row: repository.OrganizationCurriculumRow) {
  return {
    courseId: row.course_id,
    title: row.title,
    code: row.code,
    latestVersionId: row.latest_version_id,
    latestRevision: row.latest_revision,
    latestState: row.latest_state,
    publishedVersionId: row.published_version_id,
    publishedRevision: row.published_revision,
    versionCount: row.version_count,
    unitCount: row.unit_count,
    updatedAt: instant(row.updated_at) ?? '',
  };
}

function projectDetail(detail: repository.OrganizationCurriculumDetail) {
  return {
    ...detail,
    versions: detail.versions.map((version) => ({
      ...version,
      createdAt: instant(version.createdAt) ?? '',
      publishedAt: instant(version.publishedAt),
    })),
  };
}

function projectProgram(program: repository.OrganizationProgramDetail) {
  return {
    ...program,
    latestVersion: program.latestVersion
      ? {
          ...program.latestVersion,
          publishedAt: instant(program.latestVersion.publishedAt),
        }
      : null,
    classes: program.classes.map((item) => ({
      ...item,
      startsAt: instant(item.startsAt),
      endsAt: instant(item.endsAt),
    })),
    measures: {
      ...program.measures,
      weeklyEnrollments: program.measures.weeklyEnrollments.map((week) => ({
        weekStart: instant(week.weekStart) ?? '',
        count: week.count,
      })),
    },
  };
}

/**
 * The curriculum an organization publishes (migration 0157): its courses as
 * a list and one course in detail. Authority is the curriculum library
 * authority of the marketplace reads; another organization's course is not
 * found.
 */
export function createCurriculumLibraryService(database: Database) {
  return {
    listOrganizationCurriculum(
      credential: string,
      organizationId: string,
      query: CurriculumQuery,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const search = query.search?.trim() ? query.search.trim() : null;
          const result = await repository.listOrganizationCurriculum(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            search,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.course_id);
          return {
            items: page.items.map(projectCourse),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    getOrganizationCurriculum(
      credential: string,
      organizationId: string,
      courseId: string,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.getOrganizationCurriculum(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            courseId,
          ]);
          const detail = result.rows[0]?.curriculum;
          if (!detail) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return projectDetail(detail);
        },
      );
    },
    getOrganizationCurriculumMeasures(
      credential: string,
      organizationId: string,
      courseId: string,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.getOrganizationCurriculumMeasures(
            sql,
            [principal.sessionId, principal.digest, organizationId, courseId],
          );
          const measures = result.rows[0]?.measures;
          if (!measures) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return measures;
        },
      );
    },
    getOrganizationProgram(
      credential: string,
      organizationId: string,
      programId: string,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.getOrganizationProgram(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            programId,
          ]);
          const program = result.rows[0]?.program;
          if (!program) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return projectProgram(program);
        },
      );
    },
  };
}
