import {
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useOfferingRequirements } from '../../lib/learning-requirement-queries.js';
import {
  requirementDefinition,
  requirementDescription,
  requirementDraftErrors,
  requirementEvidence,
  requirementTitle,
  type RequirementDraft,
} from '../../lib/learning-requirements.js';
import type { OperationField } from '../../lib/operation-draft.js';
import { queryView } from '../../lib/page-state.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { RecordChoiceSelector } from '../record-choice.js';

type Name = keyof RequirementDraft;

function draftOf(values: Readonly<Record<string, unknown>>): RequirementDraft {
  return {
    title: formText(values['title']),
    description: formText(values['description']),
    evidence: values['evidence'] === 'competency' ? 'competency' : 'course',
    versionId: formText(values['versionId']),
    refreshAfterDays: formText(values['refreshAfterDays']),
  };
}

const check =
  (name: Name) => (_: unknown, values: Readonly<Record<string, unknown>>) =>
    requirementDraftErrors(draftOf(values))[name];

const fieldsFor = (organizationId: string): readonly OperationField<Name>[] => [
  {
    name: 'title',
    label: 'Requirement name',
    required: true,
    validate: check('title'),
  },
  {
    name: 'evidence',
    label: 'Met by',
    type: 'select',
    required: true,
    initialValue: 'course',
    options: [
      { value: 'course', label: 'Completing a course version' },
      { value: 'competency', label: 'Demonstrating a competency version' },
    ],
  },
  {
    name: 'versionId',
    label: 'Course or competency',
    description:
      'The published version a class outcome must record for this requirement to be met.',
    required: true,
    resetOn: ['evidence'],
    validate: check('versionId'),
    renderControl: ({ id, value, onChange, disabled, values }) => {
      const kind =
        formText(values['evidence']) === 'competency'
          ? 'competency_version'
          : 'course_version';
      return (
        <RecordChoiceSelector
          key={kind}
          id={id}
          value={formText(value)}
          onChange={onChange}
          disabled={disabled}
          required
          organizationId={organizationId}
          kind={kind}
        />
      );
    },
  },
  {
    name: 'refreshAfterDays',
    label: 'Renew after (days, optional)',
    type: 'number',
    validate: check('refreshAfterDays'),
  },
  { name: 'description', label: 'Guidance for learners', type: 'textarea' },
];

/**
 * The learning requirements an offering version adopts. Requirements are
 * immutable once defined; a new offering version carries changed ones, so
 * enrolled learners keep the requirements they enrolled under.
 */
export function OfferingRequirementsPanel({
  offeringVersionId,
}: {
  offeringVersionId: string;
}) {
  const { client, headers, operationId, session } = useScopedSdk();
  const requirements = useOfferingRequirements(offeringVersionId);
  const items = requirements.data?.items ?? [];
  const canDefine = Boolean(
    operationId && session?.workspace.capabilities.includes('write_catalog'),
  );
  return (
    <>
      <Panel
        title="Program requirements"
        description="What every learner enrolled in this offering version must meet. Enrollments are provisioned with these requirements, and class outcomes meet them."
      >
        <QueryState
          state={queryView(requirements, 'Loading program requirements.')}
          onRetry={() => void requirements.refetch()}
        >
          <RecordList
            label="Program requirements"
            presentation="plain"
            empty="This offering version has no learning requirements."
          >
            {items.map((item) => (
              <RecordRow
                key={item.requirementId}
                title={requirementTitle(item)}
                context={requirementEvidence(item)}
                detail={`Defined ${formatDate(item.createdAt)}`}
                status={<StatusBadge tone="info">Required</StatusBadge>}
              >
                {requirementDescription(item) ? (
                  <p>{requirementDescription(item)}</p>
                ) : null}
              </RecordRow>
            ))}
          </RecordList>
          {requirements.data && !requirements.data.complete ? (
            <Notice tone="attention">
              Only the first requirements are shown.
            </Notice>
          ) : null}
        </QueryState>
      </Panel>
      {canDefine ? (
        <Panel
          title="Add a requirement"
          description="Requirements cannot be edited after they are added. Publish a new offering version to change them."
        >
          <OperationForm
            fields={fieldsFor(session?.workspace.organizationId ?? '')}
            draftKey={`learning-requirement:${offeringVersionId}`}
            submitLabel="Add requirement"
            successLabel="Requirement added."
            refresh={[requirements.refetch]}
            renderResult={() => null}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/learning-requirements', {
                  headers,
                  body: {
                    operationId,
                    offeringVersionId,
                    ...requirementDefinition(draftOf(values)),
                    idempotencyKey: formText(values.idempotencyKey),
                  },
                }),
              )
            }
          />
        </Panel>
      ) : null}
    </>
  );
}
