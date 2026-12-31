import { Drawer } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  formText,
  OperationForm,
  type OperationField,
} from './operation-form.js';
import { VersionRelease } from './curriculum-imported-release.js';
import { ScopeSelector } from './record-selectors.js';

/** One governed step for one version of a curriculum. */
export type CurriculumVersionStep =
  | { kind: 'review' | 'publish' | 'adopt' | 'withdraw' }
  | { kind: 'supplement'; classId: string; className: string };

export interface CurriculumStepTarget {
  step: CurriculumVersionStep;
  courseVersionId: string;
  revision: number;
}

const copy = {
  review: {
    title: 'Record a review',
    description:
      'Someone other than the author decides whether this version is ready to publish.',
    submit: 'Record review',
    done: 'Review recorded.',
  },
  publish: {
    title: 'Publish this version',
    description:
      'Classes can use it once it is published. A published version cannot be changed; a change makes a new version.',
    submit: 'Publish version',
    done: 'Version published.',
  },
  adopt: {
    title: 'Use in a class',
    description:
      'Uses this version for one class. A class that already uses another version of this course can change only before any work is recorded in it.',
    submit: 'Use in this class',
    done: 'The class uses this version.',
  },
  withdraw: {
    title: 'Withdraw this version',
    description:
      'No more classes can start using it. Classes that use it now keep it.',
    submit: 'Withdraw version',
    done: 'Version withdrawn.',
  },
  supplement: {
    title: 'Add a supplement',
    description:
      'A local addition for one class, kept beside the curriculum it uses.',
    submit: 'Publish supplement',
    done: 'Supplement published.',
  },
} as const;

function fieldsFor(
  step: CurriculumVersionStep,
  organizationId: string,
): OperationField[] {
  switch (step.kind) {
    case 'review':
      return [
        {
          name: 'decision',
          label: 'Decision',
          required: true,
          type: 'select',
          options: [
            { value: 'approved', label: 'Approve' },
            { value: 'rejected', label: 'Decline' },
          ],
        },
      ];
    case 'adopt':
      return [
        {
          name: 'classId',
          label: 'Class',
          required: true,
          renderControl: ({ id, value, onChange, disabled }) => (
            <ScopeSelector
              id={id}
              value={String(value)}
              onChange={onChange}
              disabled={disabled}
              organizationId={organizationId}
              scopeKind="class"
              required
            />
          ),
        },
      ];
    case 'withdraw':
      return [
        {
          name: 'reason',
          label: 'Reason',
          required: true,
          type: 'textarea',
        },
      ];
    case 'supplement':
      return [{ name: 'title', label: 'Supplement title', required: true }];
    case 'publish':
      return [];
  }
}

/** The review, publication, adoption, withdrawal and supplement of a version. */
export function CurriculumVersionStepDrawer({
  target,
  onClose,
  refresh,
}: {
  target: CurriculumStepTarget | null;
  onClose: () => void;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, operationId, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const step = target?.step;
  const text = step && copy[step.kind];
  const releases = step?.kind === 'review' || step?.kind === 'publish';
  const form =
    target && step && text ? (
      <OperationForm
        compact
        key={`${step.kind}:${target.courseVersionId}`}
        fields={fieldsFor(step, organizationId)}
        submitLabel={text.submit}
        successLabel={text.done}
        {...(step.kind === 'withdraw' ? { submitTone: 'danger' } : {})}
        refresh={refresh}
        onSubmit={async (values) => {
          const { courseVersionId } = target;
          const idempotencyKey = formText(values['idempotencyKey']);
          switch (step.kind) {
            case 'review':
              return unwrap(
                await client.POST('/api/v1/curriculum/reviews', {
                  headers,
                  body: {
                    operationId,
                    courseVersionId,
                    decision:
                      values['decision'] === 'approved'
                        ? 'approved'
                        : 'rejected',
                    idempotencyKey,
                  },
                }),
              );
            case 'publish':
              return unwrap(
                await client.POST('/api/v1/curriculum/publications', {
                  headers,
                  body: { operationId, courseVersionId, idempotencyKey },
                }),
              );
            case 'adopt':
              return unwrap(
                await client.POST(
                  '/api/v1/classes/{classId}/curriculum-adoptions',
                  {
                    headers,
                    params: {
                      path: { classId: formText(values['classId']) },
                    },
                    body: { courseVersionId, idempotencyKey },
                  },
                ),
              );
            case 'withdraw':
              return unwrap(
                await client.POST('/api/v1/curriculum/withdrawals', {
                  headers,
                  body: {
                    courseVersionId,
                    reason: formText(values['reason']).trim(),
                    idempotencyKey,
                  },
                }),
              );
            case 'supplement':
              return unwrap(
                await client.POST('/api/v1/curriculum/supplements', {
                  headers,
                  body: {
                    classId: step.classId,
                    courseVersionId,
                    title: formText(values['title']).trim(),
                    idempotencyKey,
                  },
                }),
              );
          }
        }}
      />
    ) : null;
  return (
    <Drawer
      title={text?.title ?? 'Curriculum version'}
      {...(target && text
        ? {
            description: `Version ${target.revision}${step?.kind === 'supplement' ? `, ${step.className}` : ''}. ${text.description}`,
          }
        : {})}
      open={target !== null}
      onClose={onClose}
    >
      {target && releases ? (
        <VersionRelease
          key={target.courseVersionId}
          courseVersionId={target.courseVersionId}
          refresh={refresh}
        >
          {form}
        </VersionRelease>
      ) : (
        form
      )}
    </Drawer>
  );
}
