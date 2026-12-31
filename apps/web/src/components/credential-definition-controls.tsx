import { Checkbox, QueryState, Notice } from '@becomuna/brentwood';
import {
  credentialTransitionCandidates,
  latestCredentialVersions,
  useCredentialCommands,
  useDeploymentCredentialClasses,
  type CredentialScope,
  type CredentialVersion,
} from '../lib/credential-administration.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  OperationForm,
  formText,
  type OperationField,
} from './operation-form.js';

type Refresh = () => Promise<void>;

function draftFields(versions: readonly CredentialVersion[]): OperationField[] {
  return [
    {
      name: 'definitionId',
      label: 'Existing definition (optional)',
      type: 'select',
      options: latestCredentialVersions(versions).map((version) => ({
        value: version.definitionId,
        label: `${version.title} · latest revision ${version.revision}`,
      })),
    },
    {
      name: 'title',
      label: 'Credential title',
      required: true,
      validate: (value) =>
        formText(value).trim() ? undefined : 'Enter a credential title.',
    },
    {
      name: 'kind',
      label: 'Credential type',
      type: 'select',
      required: true,
      options: [
        { value: 'completion_certificate', label: 'Certificate of completion' },
        { value: 'digital_badge', label: 'Digital badge' },
      ],
    },
    {
      name: 'revision',
      label: 'Revision',
      type: 'number',
      initialValue: 1,
      required: true,
      validate: (value) =>
        Number.isInteger(Number(value)) && Number(value) > 0
          ? undefined
          : 'Enter a positive whole revision.',
    },
  ];
}

function draftValues(values: Record<string, unknown>) {
  const kind = formText(values['kind']);
  if (kind !== 'completion_certificate' && kind !== 'digital_badge')
    throw new Error('Select a credential type.');
  const definitionId = formText(values['definitionId']);
  const title = formText(values['title']).trim();
  const revision = Number(values['revision']);
  if (!title || !Number.isInteger(revision) || revision < 1)
    throw new Error('Enter a credential title and positive whole revision.');
  return {
    ...(definitionId ? { definitionId } : {}),
    title,
    revision,
    kind,
    idempotencyKey: formText(values['idempotencyKey']),
  } as const;
}

export function ClassCredentialDraft({
  scope,
  versions,
  refresh,
}: {
  scope: CredentialScope;
  versions: readonly CredentialVersion[];
  refresh: Refresh;
}) {
  const commands = useCredentialCommands(scope);
  return (
    <OperationForm
      fields={draftFields(versions)}
      submitLabel="Create draft"
      onSubmit={(values) => commands.createDraft(draftValues(values))}
      refresh={[refresh]}
      renderResult={() => (
        <p>Draft created. It must be approved before it can be issued.</p>
      )}
    />
  );
}

export function DeploymentCredentialDraft({
  deploymentId,
  versions,
  refresh,
}: {
  deploymentId: string;
  versions: readonly CredentialVersion[];
  refresh: Refresh;
}) {
  const classes = useDeploymentCredentialClasses(deploymentId);
  const commands = useCredentialCommands({
    kind: 'deployment',
    id: deploymentId,
  });
  const available = classes.data?.items ?? [];
  return (
    <QueryState
      loading={classes.loading ? 'Loading classes.' : undefined}
      error={classes.error instanceof Error ? classes.error.message : undefined}
      onRetry={() => void classes.refetch()}
    >
      <Notice tone="info">
        Program completion requires every selected Class. Activity awards count
        only independently verified time from the selected Classes, not
        estimated study time or attendance alone.
      </Notice>
      {classes.data && !classes.data.complete ? (
        <Notice tone="attention">More Classes may exist.</Notice>
      ) : null}
      <OperationForm
        fields={[
          {
            name: 'requiredClassIds',
            label: 'Required classes',
            validate: (value) =>
              Array.isArray(value) && value.length > 0
                ? undefined
                : 'Select at least one Class.',
            renderControl: ({ id, value, onChange, disabled }) => {
              const selected = Array.isArray(value)
                ? value.filter(
                    (item): item is string => typeof item === 'string',
                  )
                : [];
              return (
                <fieldset id={id} disabled={disabled}>
                  <legend>Required classes</legend>
                  {available.map((row) => (
                    <label key={row.id}>
                      <Checkbox
                        checked={selected.includes(row.id)}
                        disabled={disabled}
                        onChange={(event) =>
                          onChange(
                            event.target.checked
                              ? [...selected, row.id]
                              : selected.filter((item) => item !== row.id),
                          )
                        }
                      />
                      {row.title}
                    </label>
                  ))}
                </fieldset>
              );
            },
          },
          ...draftFields(versions),
          {
            name: 'source',
            label: 'Evidence requirement',
            type: 'select',
            required: true,
            options: [
              {
                value: 'program_completion',
                label: 'All selected Class completions',
              },
              {
                value: 'verified_activity_time',
                label: 'Verified activity time',
              },
            ],
          },
          {
            name: 'minutes',
            label: 'Minimum verified minutes (activity only)',
            type: 'number',
          },
        ]}
        submitLabel="Create draft"
        onSubmit={(values) => {
          const source = formText(values['source']);
          if (
            source !== 'program_completion' &&
            source !== 'verified_activity_time'
          )
            throw new Error('Choose an evidence requirement.');
          const raw = values['requiredClassIds'];
          const requiredClassIds = Array.isArray(raw)
            ? raw.filter(
                (id): id is string =>
                  typeof id === 'string' &&
                  available.some((row) => row.id === id),
              )
            : [];
          if (!requiredClassIds.length)
            throw new Error('Select at least one Class.');
          const minimumVerifiedMinutes =
            source === 'verified_activity_time'
              ? Number(values['minutes'])
              : null;
          if (
            minimumVerifiedMinutes !== null &&
            (!Number.isFinite(minimumVerifiedMinutes) ||
              minimumVerifiedMinutes <= 0)
          )
            throw new Error('Enter positive verified minutes.');
          return commands.createDraft(draftValues(values), {
            requiredClassIds,
            minimumVerifiedMinutes,
          });
        }}
        refresh={[refresh]}
        renderResult={() => (
          <p>Draft created. It must be approved before it can be issued.</p>
        )}
      />
    </QueryState>
  );
}

export function CredentialTransitionForms({
  scope,
  versions,
  refresh,
}: {
  scope: CredentialScope;
  versions: readonly CredentialVersion[];
  refresh: Refresh;
}) {
  const commands = useCredentialCommands(scope);
  const { session } = useScopedSdk();
  return (
    <>
      {(['published', 'retired'] as const).map((state) => (
        <OperationForm
          key={state}
          fields={[
            {
              name: 'versionId',
              label:
                state === 'published'
                  ? 'Draft to publish'
                  : 'Published version to retire',
              type: 'select',
              required: true,
              options: credentialTransitionCandidates(
                versions,
                session?.actor.personId,
                state,
                Boolean(
                  session?.workspace.capabilities.includes(
                    'manage_organization',
                  ),
                ),
              ).map((version) => ({
                value: version.id,
                label: `${version.title} · revision ${version.revision}`,
              })),
            },
          ]}
          submitLabel={
            state === 'published' ? 'Approve and publish' : 'Retire version'
          }
          {...(state === 'retired' ? { submitTone: 'danger' as const } : {})}
          onSubmit={(values) =>
            commands.transition(formText(values['versionId']), state)
          }
          refresh={[refresh]}
          renderResult={() => (
            <p>
              {state === 'published'
                ? 'Credential version published. Learners who already completed what it asks for receive it now.'
                : 'Credential version retired. Issued awards retain their history.'}
            </p>
          )}
        />
      ))}
    </>
  );
}
