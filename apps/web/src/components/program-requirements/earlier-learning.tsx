import {
  Button,
  DisclosureSection,
  DocumentUploadField,
  Inline,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { putToStorage, unwrap } from '../../lib/api.js';
import {
  applicationFileError,
  documentType,
  documentTypes,
} from '../../lib/application-record.js';
import { runDocumentUpload, uploadFailed } from '../../lib/document-upload.js';
import { openInNewTab } from '../../lib/open-in-new-tab.js';
import { queryView } from '../../lib/page-state.js';
import { openSteps, type PathwayStep } from '../../lib/program-pathway.js';
import {
  choiceKey,
  choiceLabel,
  recognitionAnswer,
  recognitionDetail,
  recognitionLabels,
  recognitionTones,
  type Recognition,
  type RecognitionChoice,
} from '../../lib/requirement-recognitions.js';
import { useEnrollmentRecognitions } from '../../lib/requirement-recognition-queries.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { ConfirmedCommand } from '../command-confirmation.js';
import { MutationNotice } from '../mutation-notice.js';
import type { OperationField } from '../../lib/operation-draft.js';
import { OperationForm, formText } from '../operation-form.js';
import { dateField } from '../school-operations.js';

const recognitionPath =
  '/api/v1/requirement-recognitions/{recognitionId}' as const;
const filePath = `${recognitionPath}/files/{fileId}` as const;

/**
 * Learning done elsewhere that may count toward this program: what was asked,
 * what the school decided and why. The learner, whoever enrolls for them and
 * enrollment staff read the same panel; the API says who may decide.
 */
export function EarlierLearning({
  enrollmentId,
  steps,
  refresh,
}: {
  enrollmentId: string;
  steps: readonly PathwayStep[];
  /** Reads the pathway again after a decision. */
  refresh: () => Promise<void>;
}) {
  const query = useEnrollmentRecognitions(enrollmentId);
  const data = query.data;
  const waiting = new Set(
    data?.items
      .filter((item) => item.state === 'requested')
      .map((item) => item.requirementId),
  );
  const open = openSteps(steps).filter(
    (step) => !waiting.has(step.requirementId),
  );
  const reload = [query.refetch, refresh];
  const asks = data?.mayAsk === true && open.length > 0;
  if (data && !data.items.length && !asks) return null;
  return (
    <Panel
      title="Earlier learning"
      description="Something learned elsewhere can count toward a requirement when the school agrees. It gives no grade or credit."
    >
      <QueryState
        state={queryView(query, 'Loading earlier learning.')}
        onRetry={() => void query.refetch()}
      >
        {data ? (
          <Stack>
            {data.items.length ? (
              <RecordList
                label="Earlier learning"
                headingLevel="h3"
                presentation="plain"
              >
                {data.items.map((item) => (
                  <RecordRow
                    key={item.recognitionId}
                    title={item.title}
                    detail={recognitionDetail(item)}
                    status={
                      <StatusBadge tone={recognitionTones[item.state]}>
                        {recognitionLabels[item.state]}
                      </StatusBadge>
                    }
                  >
                    <RecognitionBody
                      item={item}
                      mayDecide={data.mayDecide}
                      reload={reload}
                    />
                  </RecordRow>
                ))}
              </RecordList>
            ) : null}
            {asks ? (
              <DisclosureSection
                title="Ask to count earlier learning"
                description="A class, course or training finished before or somewhere else."
                headingLevel="h3"
              >
                <AskForm
                  enrollmentId={enrollmentId}
                  steps={open}
                  choices={data.choices}
                  reload={reload}
                />
              </DisclosureSection>
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}

type SourceControl = Parameters<
  NonNullable<OperationField['renderControl']>
>[0];

function AskForm({
  enrollmentId,
  steps,
  choices,
  reload,
}: {
  enrollmentId: string;
  steps: readonly PathwayStep[];
  choices: readonly RecognitionChoice[];
  reload: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const offered = (values: Readonly<Record<string, unknown>>) =>
    choices.filter(
      (item) => item.requirementId === formText(values['requirement']),
    );
  const chosen = (values: Readonly<Record<string, unknown>>) =>
    offered(values).find(
      (item) => choiceKey(item) === formText(values['source']),
    );
  const needed =
    (message: string) =>
    (value: unknown, values: Readonly<Record<string, unknown>>) =>
      chosen(values) || formText(value).trim() ? undefined : message;
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'requirement',
          label: 'Requirement',
          required: true,
          type: 'select',
          options: steps.map((step) => ({
            value: step.requirementId,
            label: step.title,
          })),
        },
        ...(choices.length
          ? [
              {
                name: 'source',
                label: 'Already finished here',
                resetOn: ['requirement'],
                description:
                  'Choose one if it fits, or leave this empty and describe learning from elsewhere.',
                renderControl: ({
                  id,
                  value,
                  onChange,
                  disabled,
                  values,
                }: SourceControl) => (
                  <Select
                    id={id}
                    value={formText(value)}
                    disabled={disabled}
                    onChange={(event) => onChange(event.target.value)}
                  >
                    <option value="">
                      {offered(values).length
                        ? 'Learned elsewhere'
                        : 'Nothing finished here fits'}
                    </option>
                    {offered(values).map((item) => (
                      <option key={choiceKey(item)} value={choiceKey(item)}>
                        {choiceLabel(item)}
                      </option>
                    ))}
                  </Select>
                ),
              },
            ]
          : []),
        {
          name: 'learned',
          label: 'What was learned',
          type: 'textarea',
          description: 'The name of the course and what it covered.',
          validate: needed('Say what was learned.'),
        },
        {
          name: 'where',
          label: 'Where',
          description: 'The school, employer or organization.',
          validate: needed('Say where it was learned.'),
        },
        dateField('finishedOn', 'Finished on'),
      ]}
      submitLabel="Ask the school"
      successLabel="Sent. If you have a certificate or other proof, add it to the request above."
      renderResult={() => null}
      refresh={reload}
      onSubmit={async (values) => {
        const source = chosen(values);
        const learned = formText(values['learned']).trim();
        const where = formText(values['where']).trim();
        const finishedOn = formText(values['finishedOn']);
        return unwrap(
          await client.POST('/api/v1/enrollments/{enrollmentId}/recognitions', {
            headers,
            params: { path: { enrollmentId } },
            body: {
              requirementId: formText(values['requirement']),
              ...(source?.classEnrollmentId
                ? { classEnrollmentId: source.classEnrollmentId }
                : {}),
              ...(source?.recognitionId
                ? { priorRecognitionId: source.recognitionId }
                : {}),
              ...(learned ? { learned } : {}),
              ...(where ? { where } : {}),
              ...(finishedOn ? { finishedOn } : {}),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        );
      }}
    />
  );
}

function RecognitionBody({
  item,
  mayDecide,
  reload,
}: {
  item: Recognition;
  mayDecide: boolean;
  reload: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const path = { recognitionId: item.recognitionId };
  return (
    <Stack>
      {item.learned ? <p>{item.learned}</p> : null}
      {recognitionAnswer(item).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <EvidenceFiles item={item} reload={reload} />
      {item.state === 'requested' && mayDecide ? (
        <OperationForm
          compact
          draftKey={`decide:${item.recognitionId}`}
          fields={[
            {
              name: 'decision',
              label: 'Decision',
              type: 'select',
              required: true,
              options: [
                { value: 'recognize', label: 'Count it' },
                { value: 'decline', label: 'Do not count it' },
              ],
            },
            {
              name: 'reason',
              label: 'Reason',
              type: 'textarea',
              required: true,
              description: 'The learner reads this.',
            },
            ...(item.source === 'elsewhere' && !item.files.length
              ? [
                  {
                    name: 'evidenceSeen' as const,
                    label: 'I saw the original papers',
                    type: 'checkbox' as const,
                    description: 'Needed to count it when no file is attached.',
                  },
                ]
              : []),
          ]}
          submitLabel="Save decision"
          successLabel="Decision saved. The learner is told."
          renderResult={() => null}
          refresh={reload}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(`${recognitionPath}/decision`, {
                headers,
                params: { path },
                body: {
                  recognize: values['decision'] === 'recognize',
                  reason: formText(values['reason']).trim(),
                  evidenceSeen: values['evidenceSeen'] === true,
                },
              }),
            )
          }
        />
      ) : null}
      {item.state === 'requested' ? (
        <span>
          <ConfirmedCommand
            label="Take back request"
            spec={{
              title: `Take back the request for ${item.title}?`,
              description:
                'The school will not decide about it. It can be asked again later.',
              confirmLabel: 'Take back request',
              accepted: 'Request taken back.',
              run: async () =>
                unwrap(
                  await client.POST(`${recognitionPath}/end`, {
                    headers,
                    params: { path },
                    body: {},
                  }),
                ),
              refresh: reload,
            }}
          />
        </span>
      ) : null}
      {item.state === 'recognized' && mayDecide ? (
        <DisclosureSection
          title="This was a mistake"
          description="Stop counting it. The requirement is open again."
          headingLevel="h4"
        >
          <OperationForm
            compact
            draftKey={`end:${item.recognitionId}`}
            fields={[
              {
                name: 'reason',
                label: 'Reason',
                type: 'textarea',
                required: true,
                description: 'The learner reads this.',
              },
            ]}
            submitLabel="Stop counting it"
            submitTone="danger"
            successLabel="It no longer counts. The learner is told."
            renderResult={() => null}
            refresh={reload}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(`${recognitionPath}/end`, {
                  headers,
                  params: { path },
                  body: { reason: formText(values['reason']).trim() },
                }),
              )
            }
          />
        </DisclosureSection>
      ) : null}
    </Stack>
  );
}

function EvidenceFiles({
  item,
  reload,
}: {
  item: Recognition;
  reload: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const download = useSdkMutation<unknown>();
  const target = (fileId: string) => ({
    headers,
    params: { path: { recognitionId: item.recognitionId, fileId } },
  });
  return (
    <>
      {item.files.map((file) => (
        <Inline key={file.fileId}>
          <span>{file.name}</span>
          <Button
            type="button"
            variant="secondary"
            aria-label={`Open ${file.name}`}
            onClick={() =>
              void download.execute(() =>
                openInNewTab(
                  async () =>
                    unwrap(
                      await client.GET(`${filePath}/file`, target(file.fileId)),
                    ).url,
                ),
              )
            }
          >
            Open
          </Button>
          {file.removable ? (
            <ConfirmedCommand
              label="Remove"
              spec={{
                title: `Remove ${file.name}?`,
                description: 'The school will no longer see this file.',
                confirmLabel: 'Remove file',
                destructive: true,
                accepted: 'File removed.',
                run: async () =>
                  unwrap(
                    await client.POST(
                      `${filePath}/removal`,
                      target(file.fileId),
                    ),
                  ),
                refresh: reload,
              }}
            />
          ) : null}
        </Inline>
      ))}
      <MutationNotice error={download.error} refreshError={null} />
      {item.state === 'requested' &&
      item.source === 'elsewhere' &&
      item.files.length < 10 ? (
        <AddEvidence recognitionId={item.recognitionId} reload={reload} />
      ) : null}
    </>
  );
}

function AddEvidence({
  recognitionId,
  reload,
}: {
  recognitionId: string;
  reload: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'file',
          label: 'Certificate or other proof',
          validate: applicationFileError,
          renderControl: ({ value, onChange, disabled }) => (
            <DocumentUploadField
              label="File"
              accept={documentTypes.join(',')}
              file={value instanceof File ? value : null}
              disabled={disabled}
              progress={progress}
              fileDescription="PDF, PNG, JPEG or WebP, up to 25 MB."
              onFileChange={(file) => {
                setProgress({ kind: 'idle' });
                onChange(file ?? '');
              }}
            />
          ),
        },
      ]}
      submitLabel="Add file"
      successLabel="File added."
      renderResult={() => null}
      refresh={reload}
      onSubmit={async (values) => {
        const file = values['file'];
        const contentType =
          file instanceof File ? documentType(file.type) : undefined;
        if (!(file instanceof File) || !contentType)
          throw new Error('Choose a file.');
        try {
          return await runDocumentUpload(
            file,
            {
              transfer: putToStorage,
              reserve: async (sha256) =>
                unwrap(
                  await client.POST(`${recognitionPath}/files/uploads`, {
                    headers,
                    params: { path: { recognitionId } },
                    body: {
                      idempotencyKey: values.idempotencyKey,
                      fileName: file.name.trim(),
                      contentType,
                      size: file.size,
                      sha256,
                    },
                  }),
                ),
              finish: async (reserved) =>
                unwrap(
                  await client.POST(`${filePath}/finish`, {
                    headers,
                    params: {
                      path: { recognitionId, fileId: reserved.uploadId },
                    },
                  }),
                ),
            },
            setProgress,
          );
        } catch (error) {
          setProgress(uploadFailed(error));
          throw error;
        }
      }}
    />
  );
}
