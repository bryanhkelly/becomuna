import {
  Button,
  EmptyState,
  Inline,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  labelOptions,
  questionKindLabels,
  readQuestion,
  type AdmissionRequirements,
  type AdmissionRequirementsBody,
} from '../lib/admission-questions.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const requirementsPath =
  '/api/v1/deployments/{deploymentId}/admission-requirements' as const;

type Change = Partial<Omit<AdmissionRequirementsBody, 'expectedRevision'>>;

/** What a program asks its applicants beyond the shared details, for staff
 * who enroll. */
export function AdmissionRequirementsSettings({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { deploymentId } };
  const query = useSdkQuery(
    `${scopeKey}:admission-requirements:${deploymentId}`,
    async (signal) =>
      unwrap(await client.GET(requirementsPath, { headers, signal, params })),
  );
  /** Saves everything as it was read, with one part changed. */
  const save = async (current: AdmissionRequirements, change: Change) =>
    unwrap(
      await client.PUT(requirementsPath, {
        headers,
        params,
        body: {
          expectedRevision: current.revision,
          questions: withoutIds(current),
          referencesRequired: current.referencesRequired,
          referenceGuidance: current.referenceGuidance,
          ...change,
        },
      }),
    );
  return (
    <QueryState
      state={queryView(query, 'Loading what applicants are asked.')}
      onRetry={() => void query.refetch()}
    >
      {query.data ? (
        <Stack>
          <Questions
            current={query.data}
            save={(change) => save(query.data as AdmissionRequirements, change)}
            refresh={query.refetch}
          />
          <References
            current={query.data}
            save={(change) => save(query.data as AdmissionRequirements, change)}
            refresh={query.refetch}
          />
        </Stack>
      ) : null}
    </QueryState>
  );
}

function withoutIds(current: AdmissionRequirements) {
  return current.questions.map(({ prompt, kind, options, required }) => ({
    prompt,
    kind,
    options,
    required,
  }));
}

interface PartProps {
  current: AdmissionRequirements;
  save: (change: Change) => Promise<unknown>;
  refresh: () => Promise<void>;
}

function Questions({ current, save, refresh }: PartProps) {
  const command = useCommandConfirmation();
  const [editing, setEditing] = useState<string>();
  const questions = withoutIds(current);
  const at = current.questions.findIndex((item) => item.id === editing);
  const edited = current.questions[at];
  const others = current.questions.filter((item) => item.id !== edited?.id);
  const read = (values: Readonly<Record<string, unknown>>) =>
    readQuestion(
      {
        prompt: formText(values['prompt']),
        kind: formText(values['kind']),
        options: formText(values['options']),
        required: values['required'] === true,
      },
      others,
    );
  const check =
    (field: string) =>
    (_value: unknown, values: Readonly<Record<string, unknown>>) => {
      const result = read(values);
      return 'error' in result && result.field === field
        ? result.error
        : undefined;
    };
  return (
    <Panel
      title="Questions for applicants"
      description="Asked with the shared details, such as address and emergency contact. People who already applied are not asked again."
    >
      <Stack>
        <RecordList
          label="Questions for applicants"
          presentation="plain"
          empty={
            <EmptyState
              title="No questions yet"
              description="Applicants fill in the shared details only."
            />
          }
        >
          {current.questions.map((item, index) => (
            <RecordRow
              key={item.id}
              title={item.prompt}
              context={`${questionKindLabels[item.kind]}, ${item.required ? 'required' : 'optional'}`}
              {...(item.options.length
                ? { detail: item.options.join(', ') }
                : {})}
              actions={
                <Inline>
                  {index > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Move up: ${item.prompt}`}
                      onClick={() =>
                        command.open({
                          title: 'Move this question up?',
                          description: item.prompt,
                          confirmLabel: 'Move up',
                          accepted: 'Question moved.',
                          run: () =>
                            save({ questions: movedUp(questions, index) }),
                          refresh: [refresh],
                        })
                      }
                    >
                      Move up
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Change: ${item.prompt}`}
                    onClick={() => setEditing(item.id)}
                  >
                    Change
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Remove: ${item.prompt}`}
                    onClick={() =>
                      command.open({
                        title: 'Stop asking this question?',
                        description:
                          'Answers already given stay with their applications.',
                        confirmLabel: 'Stop asking',
                        destructive: true,
                        accepted: 'Question removed.',
                        run: () =>
                          save({
                            questions: questions.filter((_, n) => n !== index),
                          }),
                        refresh: [refresh],
                      })
                    }
                  >
                    Remove
                  </Button>
                </Inline>
              }
            />
          ))}
        </RecordList>
        {command.element}
        <OperationForm
          compact
          draftKey={`${edited?.id ?? 'new'}:${questions.length}`}
          fields={[
            {
              name: 'prompt',
              label: edited ? 'Question' : 'New question',
              description: edited
                ? 'Changing the words asks it anew of people who have not applied yet.'
                : 'Such as: What is your testimony? or Which church do you attend?',
              initialValue: edited?.prompt ?? '',
              validate: check('prompt'),
            },
            {
              name: 'kind',
              label: 'How it is answered',
              type: 'select',
              options: labelOptions(questionKindLabels),
              initialValue: edited?.kind ?? 'long',
              validate: check('kind'),
            },
            {
              name: 'options',
              label: 'Choices',
              description:
                'One on each line. Only for a question with choices, such as the degree sought.',
              type: 'textarea',
              initialValue: edited?.options.join('\n') ?? '',
              validate: check('options'),
            },
            {
              name: 'required',
              label: 'An answer is required',
              type: 'checkbox',
              initialValue: edited?.required ?? true,
            },
          ]}
          submitLabel={edited ? 'Save question' : 'Add question'}
          successLabel="Question saved."
          renderResult={() => null}
          refresh={[refresh]}
          onSuccess={() => setEditing(undefined)}
          onSubmit={async (values) => {
            const result = read(values);
            if ('error' in result) throw new Error(result.error);
            return save({
              questions: edited
                ? questions.map((item, n) =>
                    n === at ? result.question : item,
                  )
                : [...questions, result.question],
            });
          }}
        />
        {edited ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditing(undefined)}
          >
            Cancel
          </Button>
        ) : null}
      </Stack>
    </Panel>
  );
}

function movedUp<T>(items: readonly T[], index: number): T[] {
  const moved = [...items];
  moved.splice(index - 1, 0, ...moved.splice(index, 1));
  return moved;
}

function References({ current, save, refresh }: PartProps) {
  // The form starts over from what was saved, so the panel says it was.
  const [saved, setSaved] = useState(false);
  return (
    <Panel
      title="References"
      description="The applicant names each person, such as their pastor. Becomuna emails that person a private link, and only enrollment staff read the reply."
    >
      <Stack>
        {saved ? (
          <Notice tone="success" announcement="polite">
            References saved.
          </Notice>
        ) : null}
        <OperationForm
          compact
          draftKey={`${current.referencesRequired}:${current.referenceGuidance ?? ''}`}
          fields={[
            {
              name: 'count',
              label: 'References each applicant needs',
              type: 'select',
              options: [0, 1, 2, 3, 4, 5].map((n) => ({
                value: String(n),
                label: n ? String(n) : 'None',
              })),
              initialValue: String(current.referencesRequired),
            },
            {
              name: 'guidance',
              label: 'What the person should write about',
              description:
                'They see this on the form. Such as: How long have you known the applicant, and how do they serve in your church?',
              type: 'textarea',
              initialValue: current.referenceGuidance ?? '',
              validate: (value) =>
                formText(value).trim().length > 1000
                  ? 'Use 1000 characters or fewer.'
                  : undefined,
            },
          ]}
          submitLabel="Save references"
          successLabel="Saved."
          renderResult={() => null}
          refresh={[refresh]}
          onSuccess={() => setSaved(true)}
          onSubmit={(values) => {
            setSaved(false);
            return save({
              referencesRequired: Number(formText(values['count'])),
              referenceGuidance: formText(values['guidance']).trim() || null,
            });
          }}
        />
      </Stack>
    </Panel>
  );
}
