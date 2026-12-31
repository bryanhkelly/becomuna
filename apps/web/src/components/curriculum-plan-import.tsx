import {
  Button,
  CheckboxField,
  Notice,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { putToStorage, unwrap } from '../lib/api.js';
import {
  importCurriculumPlan,
  loadCurriculumContent,
} from '../lib/curriculum-plan-import.js';
import { formatDateTime } from '../lib/format.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import { curriculumPath } from '../lib/organization-curriculum.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CurriculumAssetUpload } from './curriculum-asset-upload.js';
import {
  ContentLoader,
  DiscardImport,
  ImportedPlanSummary,
} from './curriculum-imported-plan.js';
import { CourseReleases } from './curriculum-course-release.js';
import { MutationNotice } from './mutation-notice.js';

/** Import a plan as private drafts, reopen earlier imports and load content. */
export function CurriculumPlanImport() {
  const { client, organizationHeaders, operationId, scopeKey } = useScopedSdk();
  const [assetId, setAssetId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [selected, setSelected] = useState('');
  const command = useSdkMutation<{ importId: string; replayed: boolean }>();
  const discard = useSdkMutation<string>();
  const imports = useSdkQuery(
    `${scopeKey}:curriculum-plan-imports:${operationId}`,
    async (signal) =>
      operationId
        ? unwrap(
            await client.GET('/api/v1/curriculum/plan-imports', {
              headers: organizationHeaders,
              signal,
              params: { query: { operationId } },
            }),
          ).items
        : [],
  );
  const open = selected || imports.data?.[0]?.importId || '';
  const view = queryView(imports, 'Loading imported plans.');

  return (
    <Stack>
      <CurriculumAssetUpload
        manifest
        onActivated={(activated) => {
          setAssetId(activated);
          setConfirmed(false);
          command.reset();
          discard.reset();
        }}
      />
      {assetId ? (
        <Stack>
          <CheckboxField
            label="My organization has the right to use this plan for instruction."
            checked={confirmed}
            disabled={command.pending || command.accepted}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <Button
            type="button"
            disabled={!confirmed || command.pending || command.accepted}
            loading={command.pending}
            onClick={() =>
              void command.execute(
                () =>
                  importCurriculumPlan(client, organizationHeaders, {
                    operationId,
                    assetId,
                  }),
                {
                  onAccepted: (result) => setSelected(result.importId),
                  refresh: [imports.refetch],
                },
              )
            }
          >
            Create course drafts
          </Button>
        </Stack>
      ) : null}
      <MutationNotice
        error={command.error}
        refreshError={command.refreshError}
        accepted={
          command.accepted
            ? command.result?.replayed
              ? 'This plan was already imported. It is open below.'
              : 'Course drafts created. Load their content below.'
            : undefined
        }
      />
      <MutationNotice
        error={discard.error}
        refreshError={discard.refreshError}
        accepted={
          discard.accepted
            ? `${discard.result} was discarded. You can import a corrected plan.`
            : undefined
        }
      />
      {view.kind === 'error' ? (
        <Notice tone="danger">
          {view.message}{' '}
          <Button type="button" onClick={() => void imports.refetch()}>
            Try again
          </Button>
        </Notice>
      ) : null}
      {view.kind === 'loading' ? <p>{view.message}</p> : null}
      {imports.data?.length ? (
        <RecordList label="Imported plans">
          {imports.data.map((item) => (
            <RecordRow
              key={item.importId}
              title={item.title}
              detail={`${item.courseCount} ${item.courseCount === 1 ? 'course' : 'courses'} · ${item.loadedCount} of ${item.contentCount} content items loaded · Imported ${formatDateTime(item.createdAt)}`}
              status={
                item.importId === open ? <StatusBadge>Open</StatusBadge> : null
              }
              actions={
                item.importId === open ? null : (
                  <Button
                    type="button"
                    aria-label={`Open ${item.title}`}
                    onClick={() => setSelected(item.importId)}
                  >
                    Open
                  </Button>
                )
              }
            />
          ))}
        </RecordList>
      ) : null}
      {open ? (
        <ImportedPlan
          key={open}
          importId={open}
          onLoaded={() => imports.refetch()}
          discarding={discard.pending}
          onDiscard={(title) =>
            void discard.execute(
              async () => {
                unwrap(
                  await client.POST(
                    '/api/v1/curriculum/plan-imports/{importId}/discard',
                    {
                      headers: organizationHeaders,
                      params: { path: { importId: open } },
                      body: { operationId },
                    },
                  ),
                );
                return title;
              },
              {
                intent: open,
                onAccepted: () => {
                  setSelected('');
                  command.reset();
                },
                refresh: [imports.refetch],
              },
            )
          }
        />
      ) : null}
    </Stack>
  );
}

function ImportedPlan({
  importId,
  onLoaded,
  discarding,
  onDiscard,
}: {
  importId: string;
  onLoaded: () => Promise<void>;
  discarding: boolean;
  onDiscard: (title: string) => void;
}) {
  const { client, organizationHeaders, operationId, scopeKey } = useScopedSdk();
  const [step, setStep] = useState('');
  const command = useSdkMutation<{ contentCount: number }>();
  const release = useSdkMutation<string>();
  const [fileError, setFileError] = useState('');
  const plan = useSdkQuery(
    `${scopeKey}:curriculum-plan-import:${operationId}:${importId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/curriculum/plan-imports/{importId}', {
          headers: organizationHeaders,
          signal,
          params: { path: { importId }, query: { operationId } },
        }),
      ),
  );
  const view = queryView(plan, 'Loading the imported plan.');
  if (view.kind === 'loading') return <p>{view.message}</p>;
  if (view.kind === 'error' || !plan.data) {
    return (
      <Notice tone="danger">
        {view.kind === 'error' ? view.message : 'The plan could not be loaded.'}{' '}
        <Button type="button" onClick={() => void plan.refetch()}>
          Try again
        </Button>
      </Notice>
    );
  }
  const data = plan.data;
  return (
    <Stack>
      <ImportedPlanSummary
        plan={data}
        courseHref={curriculumPath}
        onOpenFile={(assetKey) => {
          setFileError('');
          openInNewTab(
            async () =>
              unwrap(
                await client.POST(
                  '/api/v1/curriculum/plan-imports/{importId}/content/{assetKey}/download',
                  {
                    headers: organizationHeaders,
                    params: { path: { importId, assetKey } },
                    body: { operationId },
                  },
                ),
              ).url,
          ).catch(() =>
            setFileError('The file could not be opened. Try again.'),
          );
        }}
      />
      {fileError ? <Notice tone="danger">{fileError}</Notice> : null}
      <MutationNotice
        error={command.error}
        refreshError={command.refreshError}
        accepted={
          command.accepted
            ? `${command.result?.contentCount ?? 0} content ${command.result?.contentCount === 1 ? 'item' : 'items'} loaded.`
            : undefined
        }
      />
      <ContentLoader
        // A changed plan inventory starts a new batch.
        key={data.content.filter((item) => item.loadable).length}
        plan={data}
        pending={command.pending}
        step={command.pending ? step : ''}
        onLoad={(selection, batchId) =>
          void command.execute(
            () =>
              loadCurriculumContent(client, organizationHeaders, {
                operationId,
                plan: data,
                selection,
                batchId,
                transfer: putToStorage,
                onStep: setStep,
              }),
            { refresh: [plan.refetch, onLoaded] },
          )
        }
      />
      <CourseReleases
        courses={data.courses}
        pending={release.pending || command.pending}
        onReview={(course, decision) =>
          void release.execute(
            async (idempotencyKey) => {
              unwrap(
                await client.POST(
                  '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
                  {
                    headers: organizationHeaders,
                    params: {
                      path: {
                        importId,
                        courseVersionId: course.courseVersionId,
                      },
                    },
                    body: {
                      operationId,
                      decision,
                      contentDigest: course.release.contentDigest,
                      idempotencyKey,
                    },
                  },
                ),
              );
              return decision === 'approved'
                ? `${course.title} is approved. You can publish it now.`
                : `${course.title} is rejected.`;
            },
            {
              intent: JSON.stringify([
                decision,
                course.courseVersionId,
                course.release.contentDigest,
              ]),
              refresh: [plan.refetch],
            },
          )
        }
        onPublish={(course) =>
          void release.execute(
            async (idempotencyKey) => {
              unwrap(
                await client.POST('/api/v1/curriculum/publications', {
                  headers: organizationHeaders,
                  body: {
                    operationId,
                    courseVersionId: course.courseVersionId,
                    idempotencyKey,
                  },
                }),
              );
              return `${course.title} is published. Classes can adopt it now.`;
            },
            {
              intent: JSON.stringify(['publish', course.courseVersionId]),
              refresh: [plan.refetch],
            },
          )
        }
      />
      <MutationNotice
        error={release.error}
        refreshError={release.refreshError}
        accepted={release.accepted ? release.result : undefined}
      />
      <DiscardImport
        plan={data}
        pending={discarding || command.pending || release.pending}
        onDiscard={() => onDiscard(data.title)}
      />
    </Stack>
  );
}
