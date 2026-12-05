import {
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  OperationForm,
  formText,
  type OperationField,
} from '../components/operation-form.js';
import { apiHeaders, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
import { surveyConfiguration, surveyPredicate } from '../lib/survey-input.js';

const confirmation: OperationField = {
  name: 'confirmed',
  label: 'Confirm this action',
  type: 'checkbox',
};

function requireConfirmation(values: Record<string, unknown>) {
  if (!values['confirmed']) throw new Error('Confirm the action first.');
}

function dateTime(value: unknown) {
  const date = new Date(formText(value));
  if (!Number.isFinite(date.getTime())) throw new Error('Enter a valid date.');
  return date.toISOString();
}

export function SurveyAdministrationPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    session?.workspace.organizationId !== organizationId ||
    !session.workspace.capabilities.includes('manage_organization')
  ) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Survey administration unavailable" kind="records" />
      </PageFrame>
    );
  }
  return (
    <SurveyCommands
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function SurveyCommands({ organizationId }: { organizationId: string }) {
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const headers = apiHeaders(context);
  const [versionId, setVersionId] = useState('');
  const [publishedId, setPublishedId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [openCampaignId, setOpenCampaignId] = useState('');
  const [questions, setQuestions] = useState<
    { id: string; versionId: string; position: number; prompt: string }[]
  >([]);
  const [draftIds, setDraftIds] = useState(() => ({
    surveyId: crypto.randomUUID(),
    versionId: crypto.randomUUID(),
  }));
  const versionField: OperationField = {
    name: 'versionId',
    label: 'Survey version reference',
    required: true,
    initialValue: versionId,
  };
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Communications and engagement"
        title="Surveys"
        subtitle="Author immutable questionnaires and open consent-aware survey campaigns."
      />
      <Link to={`/organizations/${organizationId}/campaigns`}>
        Message campaigns
      </Link>
      <WorkspaceNotice tone="info">
        This workspace issues invitations, not delivery receipts. Response
        identities and analytics are outside this administrative workflow.
        Existing survey records require known authorized references.
      </WorkspaceNotice>
      <WorkspacePanel title="Create survey draft">
        <OperationForm
          fields={[
            { name: 'code', label: 'Survey code', required: true },
            { name: 'title', label: 'Title', required: true },
            {
              name: 'purpose',
              label: 'Purpose',
              type: 'select',
              options: [
                { value: 'feedback', label: 'Feedback' },
                { value: 'qualification', label: 'Qualification' },
                { value: 'needs', label: 'Needs assessment' },
                { value: 'impact', label: 'Impact' },
                { value: 'other', label: 'Other' },
              ],
              initialValue: 'feedback',
              required: true,
            },
            {
              name: 'locale',
              label: 'Locale',
              initialValue: 'en-US',
              required: true,
            },
          ]}
          submitLabel="Create draft"
          onSubmit={async (values) => {
            const purpose = formText(values['purpose']);
            if (
              ![
                'feedback',
                'qualification',
                'needs',
                'impact',
                'other',
              ].includes(purpose)
            ) {
              throw new Error('Select a survey purpose.');
            }
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/surveys',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    ...draftIds,
                    code: formText(values['code']).trim(),
                    title: formText(values['title']).trim(),
                    purpose: purpose as
                      | 'feedback'
                      | 'qualification'
                      | 'needs'
                      | 'impact'
                      | 'other',
                    locale: formText(values['locale']).trim(),
                  },
                },
              ),
            );
            setVersionId(record.versionId);
            setQuestions([]);
            setPublishedId('');
            setDraftIds({
              surveyId: crypto.randomUUID(),
              versionId: crypto.randomUUID(),
            });
            return record;
          }}
        />
      </WorkspacePanel>
      <WorkspacePanel title="Add question">
        <OperationForm
          key={versionId}
          fields={[
            versionField,
            { name: 'key', label: 'Question key', required: true },
            {
              name: 'position',
              label: 'Position',
              type: 'number',
              initialValue: 1,
              required: true,
            },
            {
              name: 'prompt',
              label: 'Question',
              type: 'textarea',
              required: true,
            },
            {
              name: 'kind',
              label: 'Answer type',
              type: 'select',
              initialValue: 'text',
              options: [
                { value: 'text', label: 'Text' },
                { value: 'number', label: 'Number' },
                { value: 'single_choice', label: 'Single choice' },
                { value: 'multiple_choice', label: 'Multiple choice' },
                { value: 'rating', label: 'Rating' },
                { value: 'boolean', label: 'Yes / no' },
              ],
            },
            {
              name: 'options',
              label: 'Choices (one per line)',
              type: 'textarea',
            },
            {
              name: 'minimum',
              label: 'Rating minimum',
              type: 'number',
              initialValue: 1,
            },
            {
              name: 'maximum',
              label: 'Rating maximum',
              type: 'number',
              initialValue: 5,
            },
            { name: 'required', label: 'Required question', type: 'checkbox' },
          ]}
          submitLabel="Add question"
          onSubmit={async (values) => {
            const key = formText(values['key']).trim();
            const position = Number(values['position']);
            if (!/^[a-z][a-z0-9_]{0,63}$/.test(key))
              throw new Error('Use a lowercase question key.');
            if (!Number.isInteger(position) || position < 1 || position > 100)
              throw new Error('Use a position from 1 to 100.');
            const { kind, configuration } = surveyConfiguration(values);
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      versionId: formText(values['versionId']).trim(),
                    },
                  },
                  body: {
                    id: formText(values['idempotencyKey']),
                    key,
                    position,
                    prompt: formText(values['prompt']).trim(),
                    kind,
                    required: Boolean(values['required']),
                    configuration,
                  },
                },
              ),
            );
            setQuestions((current) => [
              ...current.filter((item) => item.id !== record.questionId),
              {
                id: record.questionId,
                versionId: formText(values['versionId']).trim(),
                position,
                prompt: formText(values['prompt']).trim(),
              },
            ]);
            return record;
          }}
        />
        {questions.length ? (
          <ul aria-label="Question receipts">
            {questions.map((item) => (
              <li key={item.id}>
                {item.position}. {item.prompt} — {item.id}
              </li>
            ))}
          </ul>
        ) : null}
      </WorkspacePanel>
      <WorkspacePanel
        title="Add conditional branch"
        description="An exact answer can skip forward to a later question in the same draft. The server verifies the question order and publication rules."
      >
        <OperationForm
          key={versionId}
          fields={[
            versionField,
            {
              name: 'sourceId',
              label: 'Source question reference',
              required: true,
            },
            {
              name: 'targetId',
              label: 'Later question reference',
              required: true,
            },
            {
              name: 'valueKind',
              label: 'Answer value type',
              type: 'select',
              initialValue: 'string',
              options: [
                { value: 'string', label: 'Text or choice' },
                { value: 'number', label: 'Number or rating' },
                { value: 'boolean', label: 'Yes / no' },
              ],
            },
            {
              name: 'value',
              label: 'Exact answer (true / false for yes / no)',
              required: true,
            },
          ]}
          submitLabel="Add branch"
          onSubmit={async (values) => {
            const version = formText(values['versionId']).trim();
            const sourceId = formText(values['sourceId']).trim();
            const targetId = formText(values['targetId']).trim();
            const source = questions.find((item) => item.id === sourceId);
            const target = questions.find((item) => item.id === targetId);
            if (
              sourceId === targetId ||
              (source && source.versionId !== version) ||
              (target && target.versionId !== version) ||
              (source && target && source.position >= target.position)
            ) {
              throw new Error('Choose a later question in the same version.');
            }
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/branches',
                {
                  headers,
                  params: { path: { organizationId, versionId: version } },
                  body: {
                    id: formText(values['idempotencyKey']),
                    sourceId,
                    targetId,
                    predicate: surveyPredicate(
                      formText(values['valueKind']),
                      formText(values['value']),
                    ),
                  },
                },
              ),
            );
          }}
        />
      </WorkspacePanel>
      <WorkspacePanel title="Publish survey version">
        <OperationForm
          key={versionId}
          fields={[versionField, confirmation]}
          submitLabel="Publish immutable version"
          onSubmit={async (values) => {
            requireConfirmation(values);
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      versionId: formText(values['versionId']).trim(),
                    },
                  },
                },
              ),
            );
            setPublishedId(record.versionId);
            return record;
          }}
        />
      </WorkspacePanel>
      <WorkspacePanel title="Create survey campaign">
        <OperationForm
          key={publishedId}
          fields={[
            { ...versionField, initialValue: publishedId },
            {
              name: 'scopeId',
              label: 'Authorized entity scope reference',
              required: true,
            },
            {
              name: 'mode',
              label: 'Response identity mode',
              type: 'select',
              initialValue: 'anonymous',
              options: [
                { value: 'anonymous', label: 'Anonymous' },
                { value: 'confidential', label: 'Confidential' },
                { value: 'identified', label: 'Identified' },
              ],
            },
            {
              name: 'startsAt',
              label: 'Starts (local time)',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'endsAt',
              label: 'Ends (optional, local time)',
              type: 'datetime-local',
            },
            {
              name: 'minCellSize',
              label: 'Minimum aggregate cell size',
              type: 'number',
              initialValue: 5,
              required: true,
            },
            confirmation,
          ]}
          submitLabel="Create campaign"
          onSubmit={async (values) => {
            requireConfirmation(values);
            const mode = formText(values['mode']);
            if (
              mode !== 'anonymous' &&
              mode !== 'confidential' &&
              mode !== 'identified'
            )
              throw new Error('Select a response identity mode.');
            const startsAt = dateTime(values['startsAt']);
            const endsAt = formText(values['endsAt'])
              ? dateTime(values['endsAt'])
              : null;
            if (
              endsAt &&
              (endsAt <= startsAt || new Date(endsAt).getTime() <= Date.now())
            )
              throw new Error('Choose a valid future end.');
            const minCellSize = Number(values['minCellSize']);
            if (
              !Number.isInteger(minCellSize) ||
              minCellSize < 5 ||
              minCellSize > 1000
            )
              throw new Error('Minimum cell size must be 5–1000.');
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-campaigns',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    id: formText(values['idempotencyKey']),
                    versionId: formText(values['versionId']).trim(),
                    scopeId: formText(values['scopeId']).trim(),
                    mode,
                    startsAt,
                    endsAt,
                    minCellSize,
                  },
                },
              ),
            );
            setCampaignId(record.campaignId);
            setOpenCampaignId('');
            return record;
          }}
        />
      </WorkspacePanel>
      <WorkspacePanel title="Open survey campaign">
        <OperationForm
          key={campaignId}
          fields={[
            {
              name: 'campaignId',
              label: 'Campaign reference',
              initialValue: campaignId,
              required: true,
            },
            confirmation,
          ]}
          submitLabel="Open campaign"
          onSubmit={async (values) => {
            requireConfirmation(values);
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/open',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      campaignId: formText(values['campaignId']).trim(),
                    },
                  },
                },
              ),
            );
            setOpenCampaignId(record.campaignId);
            return record;
          }}
        />
      </WorkspacePanel>
      <WorkspacePanel title="Issue recipient invitation">
        <OperationForm
          key={openCampaignId}
          fields={[
            {
              name: 'campaignId',
              label: 'Open campaign reference',
              initialValue: openCampaignId,
              required: true,
            },
            {
              name: 'recipientId',
              label: 'Authorized person reference',
              required: true,
            },
            {
              name: 'expiresAt',
              label: 'Invitation expires (local time)',
              type: 'datetime-local',
              required: true,
            },
            confirmation,
          ]}
          submitLabel="Issue invitation"
          onSubmit={async (values) => {
            requireConfirmation(values);
            const expiresAt = dateTime(values['expiresAt']);
            if (new Date(expiresAt).getTime() <= Date.now())
              throw new Error('Choose a future expiration.');
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      campaignId: formText(values['campaignId']).trim(),
                    },
                  },
                  body: {
                    id: formText(values['idempotencyKey']),
                    recipientId: formText(values['recipientId']).trim(),
                    expiresAt,
                  },
                },
              ),
            );
          }}
          successLabel="Invitation recorded. External delivery is not confirmed."
        />
      </WorkspacePanel>
    </PageFrame>
  );
}
