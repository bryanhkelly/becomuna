import {
  ActionDialog,
  Button,
  CheckboxField,
  DirectoryTable,
  DocumentUploadField,
  EmptyState,
  Notice,
  ProgressBar,
  RecordList,
  RecordRow,
  Spinner,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { contentBatchMaximumFiles } from '../lib/curriculum-package.js';
import {
  canDiscard,
  contentAccept,
  contentFileDescription,
  contentStates,
  deliveryModes,
  type CurriculumPlanImport as PlanImport,
} from '../lib/curriculum-plan-import.js';

const contentPage = 50;

/** Take back an import that has a mistake, while all of it is a draft. */
export function DiscardImport({
  plan,
  pending,
  onDiscard,
}: {
  plan: PlanImport;
  pending: boolean;
  onDiscard: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!canDiscard(plan)) {
    return plan.courses.some((course) => course.state === 'published') ? (
      <p>
        To change a published course, correct its plan, set the revision to{' '}
        {plan.revision + 1} and import it above. Classes keep the version they
        use until you move them.
      </p>
    ) : null;
  }
  return (
    <>
      <p>
        Found a mistake in the plan? Discard this import, then upload the
        corrected plan with the same package key.
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => setAsking(true)}
      >
        Discard import
      </Button>
      <ActionDialog
        open={asking}
        title={`Discard ${plan.title}?`}
        description="This deletes its draft courses and any changes made to them. It cannot be undone. Versions already published stay, and so do your uploaded files, but the corrected plan needs its content loaded again."
        confirmLabel="Discard import"
        destructive
        pending={pending}
        onConfirm={() => {
          setAsking(false);
          onDiscard();
        }}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

/** The courses an import created and the state of everything it planned. */
export function ImportedPlanSummary({
  plan,
  courseHref,
  onOpenFile,
}: {
  plan: PlanImport;
  courseHref: (courseId: string) => string;
  onOpenFile: (assetKey: string) => void;
}) {
  const [shown, setShown] = useState(contentPage);
  return (
    <Stack>
      <Notice tone="info">
        Imported courses are private drafts until you review and publish them.
      </Notice>
      {plan.sourceRightsCurrent ? null : (
        <Notice tone="attention">
          The rights to this plan are no longer current, so no more content can
          be loaded.
        </Notice>
      )}
      <RecordList label="Courses from this plan">
        {plan.courses.map((course) => (
          <RecordRow
            key={course.courseVersionId}
            title={course.title}
            href={courseHref(course.courseId)}
            detail={[
              `${course.unitCount} units`,
              `${course.lessonCount} lessons`,
              `${course.activityCount} activities`,
              ...(course.assignmentCount
                ? [`${course.assignmentCount} assignments`]
                : []),
              ...(course.assessmentCount
                ? [`${course.assessmentCount} assessments`]
                : []),
            ].join(' · ')}
          >
            {course.deliveryPlans.map((delivery) =>
              delivery.requiredCount > 0 ? (
                <ProgressBar
                  key={delivery.key}
                  label={`${deliveryModes[delivery.mode] ?? delivery.mode}: required content`}
                  value={delivery.requiredLoaded}
                  max={delivery.requiredCount}
                  valueText={`${delivery.requiredLoaded} of ${delivery.requiredCount} loaded`}
                />
              ) : null,
            )}
          </RecordRow>
        ))}
      </RecordList>
      <DirectoryTable
        label="Planned content"
        caption="Content this plan calls for and whether it is loaded"
        rows={plan.content.slice(0, shown)}
        rowKey={(row) => row.assetKey}
        columns={[
          {
            id: 'title',
            title: 'Content',
            render: (row) =>
              row.staffOnly ? `${row.title} (staff only)` : row.title,
          },
          { id: 'kind', title: 'Type', render: (row) => row.kind },
          {
            id: 'placements',
            title: 'Places used',
            align: 'end',
            render: (row) => row.placementCount,
          },
          {
            id: 'state',
            title: 'Status',
            render: (row) => (
              <StatusBadge tone={contentStates[row.state].tone}>
                {contentStates[row.state].label}
              </StatusBadge>
            ),
          },
          {
            id: 'file',
            title: 'File',
            render: (row) =>
              row.state === 'loaded' || row.state === 'placement_missing' ? (
                <Button
                  type="button"
                  aria-label={`Open ${row.title}`}
                  onClick={() => onOpenFile(row.assetKey)}
                >
                  Open
                </Button>
              ) : null,
          },
        ]}
        empty={
          <EmptyState
            title="No planned content"
            description="This plan does not call for any files."
            kind="records"
          />
        }
      />
      {plan.content.length > shown ? (
        <Button type="button" onClick={() => setShown(shown + contentPage)}>
          Show more content
        </Button>
      ) : null}
    </Stack>
  );
}

/** Choose files for the next planned content items and load them. */
export function ContentLoader({
  plan,
  pending,
  step,
  onLoad,
}: {
  plan: PlanImport;
  pending: boolean;
  step: string;
  onLoad: (
    selection: { item: PlanImport['content'][number]; file: File }[],
    batchId: string,
  ) => void;
}) {
  const [files, setFiles] = useState<ReadonlyMap<string, File>>(new Map());
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());
  const [confirmed, setConfirmed] = useState(false);
  const loadable = plan.content.filter((item) => item.loadable);
  const waiting = plan.content.filter(
    (item) => item.state === 'planned' && !item.loadable,
  ).length;
  const items = loadable.slice(0, contentBatchMaximumFiles);
  const selection = items.flatMap((item) => {
    const file = files.get(item.assetKey);
    return file ? [{ item, file }] : [];
  });
  return (
    <Stack>
      {items.map((item) => (
        <DocumentUploadField
          key={item.assetKey}
          label={item.title}
          file={files.get(item.assetKey) ?? null}
          accept={contentAccept(item.kind)}
          fileDescription={contentFileDescription(item.kind)}
          disabled={pending}
          onFileChange={(file) => {
            const next = new Map(files);
            if (file) next.set(item.assetKey, file);
            else next.delete(item.assetKey);
            setFiles(next);
            setConfirmed(false);
            // Different files are a different batch, never a changed replay.
            setBatchId(crypto.randomUUID());
          }}
        />
      ))}
      {items.length > 0 ? (
        <>
          <CheckboxField
            label="My organization has the right to use these files for instruction."
            checked={confirmed}
            disabled={pending || selection.length === 0}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <Button
            type="button"
            disabled={!confirmed || selection.length === 0 || pending}
            loading={pending}
            onClick={() => onLoad(selection, batchId)}
          >
            Load content
          </Button>
          {step ? <Spinner label={step} /> : null}
        </>
      ) : null}
      {loadable.length > items.length ? (
        <p>
          {loadable.length - items.length} more items can be loaded after these.
        </p>
      ) : null}
      {waiting > 0 && plan.sourceRightsCurrent ? (
        <Notice tone="info">
          {waiting} planned {waiting === 1 ? 'item' : 'items'} cannot be loaded
          here yet. Place each file in an activity that can hold that kind.
        </Notice>
      ) : null}
    </Stack>
  );
}
