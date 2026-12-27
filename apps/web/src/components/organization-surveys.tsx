import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { futureInstant } from '../lib/future-instant.js';
import { referenceError } from '../lib/organization-sections.js';
import { useSdkQuery } from '../lib/query.js';
import {
  surveyCode,
  surveyConfiguration,
  surveyPredicate,
} from '../lib/survey-input.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DrawerAction } from './drawer-action.js';
import { formText, OperationForm } from './operation-form.js';
import { choiceField, type RecordChoice } from './record-choice.js';
import { loadedRecordField, personField } from './record-selectors.js';

const purposes = [
  { value: 'feedback', label: 'Feedback' },
  { value: 'qualification', label: 'Qualification' },
  { value: 'needs', label: 'Needs' },
  { value: 'impact', label: 'Impact' },
  { value: 'other', label: 'Other' },
] as const;
const modes = [
  { value: 'anonymous', label: 'Anonymous' },
  { value: 'confidential', label: 'Confidential' },
  { value: 'identified', label: 'Identified' },
] as const;

type Question = {
  id: string;
  key: string;
  position: number;
  prompt: string;
};
type Survey = {
  versionId: string;
  title: string;
  published: boolean;
  questions: Question[];
};
type Round = { campaignId: string; open: boolean };

/**
 * A survey from its first question to its invitations, one step at a time.
 * Each step carries the record the last one made, or an earlier survey chosen
 * by name. Answers are never listed.
 */
export function OrganizationSurveys({
  organizationId,
}: {
  organizationId: string;
}) {
  const [survey, setSurvey] = useState<Survey>();
  const [round, setRound] = useState<Round>();
  return (
    <Stack>
      <SurveyQuestions
        organizationId={organizationId}
        survey={survey}
        onChange={(next) => {
          if (next?.versionId !== survey?.versionId) setRound(undefined);
          setSurvey(next);
        }}
      />
      <SurveyResponses
        organizationId={organizationId}
        survey={survey?.published ? survey : undefined}
        round={round}
        onChange={setRound}
      />
    </Stack>
  );
}

function SurveyQuestions({
  organizationId,
  survey,
  onChange,
}: {
  organizationId: string;
  survey: Survey | undefined;
  onChange: (survey: Survey) => void;
}) {
  const { client } = useScopedSdk();
  const chosen = useRef<RecordChoice>(undefined);
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, versionId: survey?.versionId ?? '' };
  // The first version's own id, kept so a retry names the same one.
  const [versionId, setVersionId] = useState(() => crypto.randomUUID());
  const editable = survey && !survey.published;
  const questions = survey?.questions ?? [];
  const next = questions.reduce(
    (highest, item) => Math.max(highest, item.position),
    0,
  );
  const options = questions.map((item) => ({
    value: item.id,
    label: `${item.position}. ${item.prompt}`,
  }));

  return (
    <Panel
      title={survey ? survey.title : 'Questions'}
      description={
        survey
          ? survey.published
            ? 'Published. Its questions can no longer change.'
            : 'Draft. Add its questions, then publish it.'
          : 'Start a survey, or continue one.'
      }
      actions={
        <>
          <DrawerAction
            label="New survey"
            title="New survey"
            description="Name it first. You add the questions next."
            variant={survey ? 'outline' : 'default'}
          >
            <OperationForm
              compact
              submitLabel="Create survey"
              successLabel="Survey created. Close this to add its questions."
              fields={[
                { name: 'title', label: 'Title', required: true },
                {
                  name: 'purpose',
                  label: 'Purpose',
                  type: 'select',
                  required: true,
                  initialValue: 'feedback',
                  options: purposes,
                },
                {
                  name: 'locale',
                  label: 'Language',
                  required: true,
                  initialValue: 'en-US',
                  description: 'For example en-US or es-US.',
                },
              ]}
              onSubmit={async (values) => {
                const purpose = purposes.find(
                  (item) => item.value === formText(values['purpose']),
                );
                if (!purpose) throw new Error('Choose a purpose.');
                const title = formText(values['title']).trim();
                const record = unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/surveys',
                    {
                      headers,
                      params: { path: { organizationId } },
                      body: {
                        surveyId: values.idempotencyKey,
                        versionId,
                        code: surveyCode(title, values.idempotencyKey),
                        title,
                        purpose: purpose.value,
                        locale: formText(values['locale']).trim(),
                      },
                    },
                  ),
                );
                return { versionId: record.versionId, title };
              }}
              renderResult={() => null}
              onSuccess={(record) => {
                setVersionId(crypto.randomUUID());
                onChange({ ...record, published: false, questions: [] });
              }}
            />
          </DrawerAction>
          <DrawerAction
            label="Continue a survey"
            title="Continue a survey"
            description="Choose one your organization started."
          >
            <OperationForm
              compact
              submitLabel="Continue"
              successLabel="Ready. Close this to continue."
              renderResult={() => null}
              fields={[
                choiceField(
                  { name: 'surveyVersion', label: 'Survey', required: true },
                  organizationId,
                  'survey_version',
                  { onRecord: (record) => (chosen.current = record) },
                ),
              ]}
              onSubmit={async () => {
                const record = chosen.current;
                if (!record) throw new Error('Choose the survey again.');
                const listed = unwrap(
                  await client.GET(
                    '/api/v1/organizations/{organizationId}/record-choices',
                    {
                      headers,
                      params: {
                        path: { organizationId },
                        query: {
                          kind: 'survey_question',
                          relatedId: record.id,
                          limit: 99,
                        },
                      },
                    },
                  ),
                );
                return {
                  versionId: record.id,
                  title: record.label,
                  published: record.state !== 'draft',
                  questions: listed.items.map((item) => ({
                    id: item.id,
                    key: `question_${item.reference}`,
                    position: Number(item.reference),
                    prompt: item.label,
                  })),
                };
              }}
              onSuccess={onChange}
            />
          </DrawerAction>
        </>
      }
    >
      {survey ? (
        <Stack>
          {survey.questions.length ? (
            <RecordList label="Questions">
              {[...questions]
                .sort((a, b) => a.position - b.position)
                .map((item) => (
                  <RecordRow
                    key={item.id}
                    title={`${item.position}. ${item.prompt}`}
                  />
                ))}
            </RecordList>
          ) : null}
          {editable ? (
            <>
              <OperationForm
                compact
                draftKey={`${survey.versionId}:${next}`}
                submitLabel="Add question"
                successLabel="Question added."
                renderResult={() => null}
                fields={[
                  { name: 'prompt', label: 'Question', required: true },
                  {
                    name: 'kind',
                    label: 'Answer type',
                    type: 'select',
                    required: true,
                    initialValue: 'text',
                    options: [
                      { value: 'text', label: 'Text' },
                      { value: 'number', label: 'Number' },
                      { value: 'single_choice', label: 'Single choice' },
                      { value: 'multiple_choice', label: 'Multiple choice' },
                      { value: 'rating', label: 'Rating' },
                      { value: 'boolean', label: 'Yes or no' },
                    ],
                  },
                  {
                    name: 'options',
                    label: 'Choices, one per line',
                    type: 'textarea',
                    description: 'For single or multiple choice.',
                  },
                  {
                    name: 'minimum',
                    label: 'Lowest rating',
                    initialValue: '1',
                  },
                  {
                    name: 'maximum',
                    label: 'Highest rating',
                    initialValue: '5',
                  },
                  {
                    name: 'position',
                    label: 'Order',
                    type: 'number',
                    required: true,
                    initialValue: String(next + 1),
                    validate: (value) => {
                      const position = Number(formText(value));
                      return Number.isInteger(position) &&
                        position >= 1 &&
                        position <= 100
                        ? undefined
                        : 'Enter a whole number from 1 to 100.';
                    },
                  },
                  {
                    name: 'required',
                    label: 'An answer is required',
                    type: 'checkbox',
                  },
                ]}
                onSubmit={async (values) => {
                  const position = Number(formText(values['position']));
                  const prompt = formText(values['prompt']).trim();
                  const key = `question_${position}`;
                  const record = unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
                      {
                        headers,
                        params: { path },
                        body: {
                          id: values.idempotencyKey,
                          key,
                          position,
                          prompt,
                          required: values['required'] === true,
                          ...surveyConfiguration(values),
                        },
                      },
                    ),
                  );
                  return { id: record.questionId, key, position, prompt };
                }}
                onSuccess={(question) =>
                  onChange({
                    ...survey,
                    questions: [
                      ...questions.filter((item) => item.id !== question.id),
                      question,
                    ],
                  })
                }
              />
              {questions.length > 1 ? (
                <DrawerAction
                  label="Ask a question only after an answer"
                  title="Ask a question only after an answer"
                  description="The later question appears only when the earlier one gets this exact answer."
                >
                  <OperationForm
                    compact
                    submitLabel="Add condition"
                    successLabel="Condition added."
                    renderResult={() => null}
                    fields={[
                      {
                        name: 'sourceId',
                        label: 'Earlier question',
                        type: 'select',
                        required: true,
                        options,
                      },
                      {
                        name: 'valueKind',
                        label: 'Answer is',
                        type: 'select',
                        required: true,
                        initialValue: 'string',
                        options: [
                          { value: 'string', label: 'Text or a choice' },
                          { value: 'number', label: 'A number or rating' },
                          { value: 'boolean', label: 'Yes or no' },
                        ],
                      },
                      {
                        name: 'value',
                        label: 'Exact answer',
                        required: true,
                        description:
                          'For yes or no, enter true for yes or false for no.',
                      },
                      {
                        name: 'targetId',
                        label: 'Later question',
                        type: 'select',
                        required: true,
                        options,
                      },
                    ]}
                    onSubmit={async (values) => {
                      const source = questions.find(
                        (item) => item.id === formText(values['sourceId']),
                      );
                      const target = questions.find(
                        (item) => item.id === formText(values['targetId']),
                      );
                      if (
                        !source ||
                        !target ||
                        source.position >= target.position
                      )
                        throw new Error(
                          'Choose a later question than the first.',
                        );
                      return unwrap(
                        await client.POST(
                          '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/branches',
                          {
                            headers,
                            params: { path },
                            body: {
                              id: values.idempotencyKey,
                              sourceId: source.id,
                              targetId: target.id,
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
                </DrawerAction>
              ) : null}
              <OperationForm
                compact
                draftKey={`publish:${survey.versionId}`}
                submitLabel="Publish survey"
                fields={[
                  {
                    name: 'confirmed',
                    label: 'The questions are final',
                    type: 'checkbox',
                    required: true,
                  },
                ]}
                onSubmit={async (values) => {
                  if (values['confirmed'] !== true)
                    throw new Error('Confirm the questions are final.');
                  return unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
                      { headers, params: { path } },
                    ),
                  );
                }}
                onSuccess={() => onChange({ ...survey, published: true })}
              />
            </>
          ) : null}
        </Stack>
      ) : (
        <p>No survey is open.</p>
      )}
    </Panel>
  );
}

function SurveyResponses({
  organizationId,
  survey,
  round,
  onChange,
}: {
  organizationId: string;
  survey: Survey | undefined;
  round: Round | undefined;
  onChange: (round: Round) => void;
}) {
  const { client, scopeKey } = useScopedSdk();
  const chosen = useRef<RecordChoice>(undefined);
  const headers = { 'x-becomuna-organization': organizationId };
  const records = useSdkQuery(
    `${scopeKey}:survey-scopes:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/records', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 99 } },
        }),
      ),
  );
  const scopes = (records.data?.items ?? []).map((item) => ({
    value: item.entityRefId,
    label: item.name,
    description: item.kind,
  }));
  const path = { organizationId, campaignId: round?.campaignId ?? '' };

  return (
    <Panel
      title="Responses"
      description="Decide when a published survey takes answers and who is invited."
      actions={
        <DrawerAction
          label="Continue collecting"
          title="Continue collecting"
          description="Choose a survey that is already set up to collect answers."
        >
          <OperationForm
            compact
            submitLabel="Continue"
            successLabel="Ready. Close this to continue."
            renderResult={() => null}
            fields={[
              choiceField(
                { name: 'campaign', label: 'Survey', required: true },
                organizationId,
                'survey_campaign',
                { onRecord: (record) => (chosen.current = record) },
              ),
            ]}
            onSubmit={() => {
              const record = chosen.current;
              return record
                ? Promise.resolve({
                    campaignId: record.id,
                    open: record.state === 'open',
                  })
                : Promise.reject(new Error('Choose the survey again.'));
            }}
            onSuccess={onChange}
          />
        </DrawerAction>
      }
    >
      {round ? (
        <Stack>
          {round.open ? (
            <OperationForm
              compact
              submitLabel="Invite"
              successLabel="Invitation recorded. It appears in the person’s notifications; email is not confirmed."
              renderResult={() => null}
              fields={[
                personField(
                  { name: 'recipientId', label: 'Person', required: true },
                  organizationId,
                ),
                {
                  name: 'expiresAt',
                  label: 'Answer by',
                  type: 'datetime-local',
                  required: true,
                },
              ]}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
                    {
                      headers,
                      params: { path },
                      body: {
                        id: values.idempotencyKey,
                        recipientId: formText(values['recipientId']),
                        expiresAt: futureInstant(values['expiresAt']),
                      },
                    },
                  ),
                )
              }
            />
          ) : (
            <OperationForm
              compact
              draftKey={round.campaignId}
              submitLabel="Open for answers"
              fields={[
                {
                  name: 'confirmed',
                  label: 'Start taking answers',
                  type: 'checkbox',
                  required: true,
                },
              ]}
              onSubmit={async (values) => {
                if (values['confirmed'] !== true)
                  throw new Error('Confirm that it should open.');
                return unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/open',
                    { headers, params: { path } },
                  ),
                );
              }}
              onSuccess={() => onChange({ ...round, open: true })}
            />
          )}
        </Stack>
      ) : survey ? (
        <OperationForm
          compact
          draftKey={survey.versionId}
          submitLabel="Set up collecting"
          fields={[
            loadedRecordField(
              { name: 'scopeId', label: 'About', required: true },
              scopes,
              records.loading
                ? 'Loading your organization’s records.'
                : 'No matching record.',
            ),
            {
              name: 'mode',
              label: 'Answers are',
              type: 'select',
              required: true,
              initialValue: 'anonymous',
              options: modes,
            },
            {
              name: 'startsAt',
              label: 'Starts',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'endsAt',
              label: 'Ends (optional)',
              type: 'datetime-local',
            },
            {
              name: 'minCellSize',
              label: 'Fewest answers before results show',
              type: 'number',
              required: true,
              initialValue: '5',
              validate: (value) => {
                const size = Number(formText(value));
                return Number.isInteger(size) && size >= 5 && size <= 1000
                  ? undefined
                  : 'Enter a whole number from 5 to 1000.';
              },
            },
          ]}
          onSubmit={async (values) => {
            const mode = modes.find(
              (item) => item.value === formText(values['mode']),
            );
            if (!mode) throw new Error('Choose how answers are kept.');
            const starts = new Date(formText(values['startsAt']));
            if (!Number.isFinite(starts.getTime()))
              throw new Error('Enter when it starts.');
            const endsAt = formText(values['endsAt'])
              ? futureInstant(values['endsAt'])
              : null;
            if (endsAt && endsAt <= starts.toISOString())
              throw new Error('Choose an end after the start.');
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/survey-campaigns',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    id: values.idempotencyKey,
                    versionId: survey.versionId,
                    scopeId: formText(values['scopeId']),
                    mode: mode.value,
                    startsAt: starts.toISOString(),
                    endsAt,
                    minCellSize: Number(formText(values['minCellSize'])),
                  },
                },
              ),
            );
          }}
          onSuccess={(record) =>
            onChange({ campaignId: record.campaignId, open: false })
          }
        />
      ) : (
        <p>Publish a survey to collect answers.</p>
      )}
    </Panel>
  );
}
