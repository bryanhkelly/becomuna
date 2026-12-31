import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  OperationForm,
  formText,
  type OperationField,
} from './operation-form.js';
import { documentField } from './document-choice.js';
import { useOpenUploadedDocument } from './uploaded-document.js';

const launch =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}' as const;
const inputPath = `${launch}/inputs` as const;
type Target = paths[typeof inputPath]['get']['parameters']['path'];
type InputBody =
  paths[typeof inputPath]['post']['requestBody']['content']['application/json'];
type Kind = InputBody['kind'];
type Workstream = NonNullable<InputBody['workstream']>;
const kindLabels: Record<Kind, string> = {
  text: 'Notes or pasted text',
  url: 'Website reference',
  document: 'Document',
};
const rights: OperationField = {
  name: 'rights',
  label: 'Rights basis',
  type: 'select',
  required: true,
  options: [
    { value: 'owned', label: 'Owned' },
    { value: 'licensed', label: 'Licensed' },
    { value: 'permission', label: 'Permission' },
    { value: 'public_reference', label: 'Public reference' },
    { value: 'unknown', label: 'Unknown' },
  ],
  initialValue: 'unknown',
};
function sourceField(kind: Kind, target: Target): OperationField {
  if (kind === 'text') {
    return {
      name: 'content',
      label: 'Notes or source text',
      type: 'textarea',
      required: true,
    };
  }
  if (kind === 'url') {
    return {
      name: 'sourceUri',
      label: 'Website address',
      required: true,
      description:
        'Reference only. Saving does not fetch or extract the website.',
      validate(value) {
        try {
          const url = new URL(formText(value));
          if (
            !['http:', 'https:'].includes(url.protocol) ||
            url.username ||
            url.password
          )
            return 'Enter a public web address without credentials.';
        } catch {
          return 'Enter a complete HTTP or HTTPS address.';
        }
        return undefined;
      },
    };
  }
  return documentField(
    {
      name: 'documentVersionId',
      label: 'Document',
      description:
        'Choose one your organization already has, or upload it here. Its text is not read.',
      required: true,
    },
    target.organizationId,
    { relatedId: target.operationId },
  );
}
export function LaunchInputs({
  target,
  selected,
  editable,
  labels,
}: {
  target: Target;
  selected: Workstream;
  /** False once the launch is finished: sources can only be removed. */
  editable: boolean;
  labels: Record<Workstream, string>;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const [kind, setKind] = useState<Kind>('text');
  const [cursor, setCursor] = useState<string>();
  const [redact, setRedact] = useState<string>();
  const document = useOpenUploadedDocument();
  const inputs = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-inputs', target, cursor]),
    async (signal) =>
      unwrap(
        await client.GET(inputPath, {
          headers,
          signal,
          params: {
            path: target,
            query: { limit: 20, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  return (
    <Panel title="Private source material">
      <Stack>
        <Notice tone="info">
          A recorded rights basis is not permission to send private data to an
          AI provider. Source references stay private; interpretation requires
          separate authorization.
        </Notice>
        {editable ? (
          <>
            <div className="action-row">
              {(['text', 'url', 'document'] as const).map((option) => (
                <Button
                  key={option}
                  variant={kind === option ? 'default' : 'outline'}
                  onClick={() => setKind(option)}
                  aria-pressed={kind === option}
                >
                  {kindLabels[option]}
                </Button>
              ))}
            </div>
            <OperationForm
              draftKey={`${selected}:${kind}`}
              fields={[
                { name: 'label', label: 'Source title', required: true },
                sourceField(kind, target),
                rights,
              ]}
              submitLabel="Save source to selected workstream"
              onSubmit={async (values) => {
                const body: InputBody = {
                  kind,
                  workstream: selected,
                  label: formText(values['label']),
                  rightsBasis: formText(
                    values['rights'],
                  ) as InputBody['rightsBasis'],
                  idempotencyKey: values.idempotencyKey,
                  ...(kind === 'text'
                    ? { content: formText(values['content']) }
                    : {}),
                  ...(kind === 'url'
                    ? { sourceUri: formText(values['sourceUri']).trim() }
                    : {}),
                  ...(kind === 'document'
                    ? {
                        documentVersionId: formText(
                          values['documentVersionId'],
                        ).trim(),
                      }
                    : {}),
                };
                return unwrap(
                  await client.POST(inputPath, {
                    headers,
                    params: { path: target },
                    body,
                  }),
                );
              }}
              refresh={[inputs.refetch]}
              successLabel="Source reference saved."
            />
          </>
        ) : null}
        <QueryState
          loading={inputs.loading ? 'Loading saved sources.' : undefined}
          error={
            inputs.error instanceof Error ? inputs.error.message : undefined
          }
          onRetry={() => void inputs.refetch()}
        >
          {inputs.data?.items.length === 0 ? (
            <p>No sources saved on this page.</p>
          ) : null}
          {document.problem ? (
            <Notice tone="danger">{document.problem}</Notice>
          ) : null}
          <ul className="workspace-list">
            {inputs.data?.items.map((input) => (
              <li key={input.id}>
                <strong>
                  {input.redactedAt ? 'Redacted source' : input.label}
                </strong>
                <small>
                  {input.workstream
                    ? labels[input.workstream as Workstream]
                    : 'Launch-wide'}{' '}
                  · {kindLabels[input.kind]}
                </small>
                {input.redactedAt ? (
                  <p>
                    Source removed; lineage retained. Prior derived content may
                    require separate review.
                  </p>
                ) : (
                  <>
                    <small>
                      Rights: {input.rightsBasis.replaceAll('_', ' ')}
                    </small>
                    {input.content ? <p>{input.content}</p> : null}
                    {input.sourceUri ? <p>{input.sourceUri}</p> : null}
                    {input.documentVersionId ? (
                      <div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Open ${input.label}`}
                          onClick={() =>
                            void document.open(input.documentVersionId ?? '')
                          }
                        >
                          Open document
                        </Button>
                      </div>
                    ) : null}
                    {redact === input.id ? (
                      <OperationForm
                        draftKey={input.id}
                        fields={[
                          {
                            name: 'reason',
                            label: 'Reason for removing source',
                            type: 'textarea',
                            required: true,
                          },
                        ]}
                        submitLabel="Remove source text or address"
                        submitTone="danger"
                        successLabel="Source redaction recorded."
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              `${inputPath}/{inputId}/redaction`,
                              {
                                headers,
                                params: {
                                  path: { ...target, inputId: input.id },
                                },
                                body: { reason: formText(values['reason']) },
                              },
                            ),
                          )
                        }
                        refresh={[inputs.refetch]}
                        onSuccess={() => setRedact(undefined)}
                      />
                    ) : (
                      <Button
                        variant="outline"
                        onClick={() => setRedact(input.id)}
                      >
                        Review removal
                      </Button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              variant="outline"
              disabled={!cursor || inputs.loading}
              onClick={() => setCursor(undefined)}
            >
              First page
            </Button>
            <Button
              variant="outline"
              disabled={!inputs.data?.nextCursor || inputs.loading}
              onClick={() => setCursor(inputs.data?.nextCursor || undefined)}
            >
              Next page
            </Button>
          </div>
        </QueryState>
      </Stack>
    </Panel>
  );
}
