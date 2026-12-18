import {
  CredentialAdministrationPage as CredentialAdministrationView,
  type CredentialDefinitionDraft,
  type CredentialDefinitionRow,
  type CredentialIssuanceRow,
  type CredentialIssueDraft,
  type CredentialResponsibilityMode,
  type CredentialRevocationDraft,
  type CredentialVersionChoiceDraft,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import {
  credentialResponsibilities,
  credentialTransitionCandidates,
  latestCredentialVersions,
  useCredentialCommands,
  useCredentialDefinitions,
  useCredentialEligibility,
  useCredentialIssuances,
  useDeploymentCredentialClasses,
  type CredentialIssuance,
  type CredentialPermission,
  type CredentialScope,
  type CredentialVersion,
} from '../lib/credential-administration.js';
import { formatDate } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const modes: Record<CredentialPermission, CredentialResponsibilityMode> = {
  author_learning_credential: 'author',
  approve_learning_credential: 'approve',
  issue_learning_credential: 'issue',
  revoke_learning_credential: 'revoke',
};

function definitionRow(row: CredentialVersion): CredentialDefinitionRow {
  return {
    id: row.id,
    title: row.title,
    type: row.kind === 'digital_badge' ? 'Badge' : 'Certificate',
    evidence:
      'requiredClassIds' in row && 'minimumVerifiedMinutes' in row
        ? row.minimumVerifiedMinutes === null
          ? `${row.requiredClassIds.length} completed Classes`
          : `${row.minimumVerifiedMinutes} verified minutes`
        : 'Class completion',
    revision: String(row.revision),
    state: row.state,
  };
}

function issuanceRow(row: CredentialIssuance): CredentialIssuanceRow {
  return {
    id: row.id,
    learner: row.learnerName,
    title: row.title,
    issued:
      'issuedAt' in row
        ? formatDate(row.issuedAt, { empty: 'Not recorded' })
        : 'Not recorded',
    history: row.revokedAt ? 'Revoked' : row.replaced ? 'Replaced' : 'Issued',
  };
}

function issuanceOptions(heads: readonly CredentialIssuance[]) {
  return heads.map((row) => ({
    value: row.id,
    label: `${row.learnerName} · ${row.title}`,
  }));
}

const kindOptions = [
  { value: 'completion_certificate' },
  { value: 'digital_badge' },
];
const sourceOptions = [
  { value: 'program_completion' },
  { value: 'verified_activity_time' },
];
const emptyDraft: CredentialDefinitionDraft = {
  definitionId: '',
  title: '',
  kind: '',
  revision: '1',
  requiredClassIds: [],
  source: '',
  minutes: '',
};

/** The typed number as the old number field read it: empty, or a number. */
function numberValue(text: string): number | '' {
  return text.trim() === '' ? '' : Number(text);
}

function draftValues(draft: CredentialDefinitionDraft, idempotencyKey: string) {
  const kind = draft.kind;
  if (kind !== 'completion_certificate' && kind !== 'digital_badge')
    throw new Error('Select a credential type.');
  const definitionId = draft.definitionId;
  const title = draft.title.trim();
  const revision = Number(numberValue(draft.revision));
  if (!title || !Number.isInteger(revision) || revision < 1)
    throw new Error('Enter a credential title and positive whole revision.');
  return {
    ...(definitionId ? { definitionId } : {}),
    title,
    revision,
    kind,
    idempotencyKey,
  } as const;
}

export function CredentialAdministration({
  kind,
  id,
}: {
  kind: CredentialScope['kind'];
  id: string | undefined | null;
}) {
  const { session, scopeKey } = useScopedSdk();
  const available = credentialResponsibilities.filter((item) =>
    session?.workspace.capabilities.includes(item.value),
  );
  const [selected, setSelected] = useState('');
  const permission =
    available.find((item) => item.value === selected)?.value ??
    available[0]?.value;
  const responsibilities = available.map((item) => ({
    value: modes[item.value],
    label: item.label,
  }));
  const onResponsibilityChange = (mode: CredentialResponsibilityMode) =>
    setSelected(
      available.find((item) => modes[item.value] === mode)?.value ?? '',
    );
  const backHref = `${kind === 'class' ? '/classes' : '/deployments'}${id ? `/${id}` : ''}`;
  if (!id || !permission || session?.workspace.siteScoped)
    return (
      <CredentialAdministrationView
        frameId="main-content"
        kind={kind}
        backHref={backHref}
        authorized={false}
        responsibilities={responsibilities}
        onResponsibilityChange={onResponsibilityChange}
        definitions={{ kind: 'ready' }}
        definitionItems={[]}
      />
    );
  return (
    <CredentialWorkspace
      key={`${scopeKey}:${kind}:${id}:${permission}`}
      scope={{ kind, id }}
      permission={permission}
      backHref={backHref}
      responsibilities={responsibilities}
      onResponsibilityChange={onResponsibilityChange}
    />
  );
}

function CredentialWorkspace({
  scope,
  permission,
  backHref,
  responsibilities,
  onResponsibilityChange,
}: {
  scope: CredentialScope;
  permission: CredentialPermission;
  backHref: string;
  responsibilities: readonly {
    value: CredentialResponsibilityMode;
    label: string;
  }[];
  onResponsibilityChange: (mode: CredentialResponsibilityMode) => void;
}) {
  const { session } = useScopedSdk();
  const commands = useCredentialCommands(scope);
  const isClass = scope.kind === 'class';
  const authoring = permission === 'author_learning_credential';
  const issuing =
    permission === 'issue_learning_credential' ||
    permission === 'revoke_learning_credential';

  const definitions = useCredentialDefinitions(scope, permission);
  const versions = definitions.data?.items ?? [];
  const published = versions.filter((row) => row.state === 'published');

  // Program credentials name the classes whose evidence they require.
  const classes = useDeploymentCredentialClasses(
    scope.id,
    authoring && !isClass,
  );
  const classItems = classes.data?.items ?? [];

  const records = useCredentialIssuances(
    scope,
    permission === 'revoke_learning_credential'
      ? permission
      : 'issue_learning_credential',
    issuing,
  );
  const issuances = records.data?.items ?? [];
  const heads = issuances.filter((row) => !row.replaced);

  // Deployments choose the published award before eligibility is read.
  const [award, setAward] = useState('');
  const awardId = published.some((row) => row.id === award) ? award : '';
  const issuingVersionId = isClass ? undefined : awardId;
  const eligible = useCredentialEligibility(
    scope,
    issuingVersionId,
    permission === 'issue_learning_credential' && (isClass || !!awardId),
  );
  const eligibleItems = eligible.data?.items ?? [];

  const existingDefinitions = latestCredentialVersions(versions).map(
    (version) => ({
      value: version.definitionId,
      label: `${version.title} · latest revision ${version.revision}`,
    }),
  );
  const classOptions = classItems.map((row) => ({
    value: row.id,
    label: row.title,
  }));

  const draftForm = useAdministrationForm({
    initial: emptyDraft,
    validate: (draft) => {
      const revision = numberValue(draft.revision);
      return formErrors<CredentialDefinitionDraft>({
        requiredClassIds:
          isClass || draft.requiredClassIds.length > 0
            ? undefined
            : 'Select at least one Class.',
        definitionId: choiceError(draft.definitionId, existingDefinitions),
        title: draft.title.trim() ? undefined : 'Enter a credential title.',
        kind: choiceError(draft.kind, kindOptions, true),
        revision:
          Number.isInteger(Number(revision)) && Number(revision) > 0
            ? undefined
            : 'Enter a positive whole revision.',
        source: isClass
          ? undefined
          : choiceError(draft.source, sourceOptions, true),
        minutes: undefined,
      });
    },
    submit: (draft, idempotencyKey) => {
      if (isClass)
        return commands.createDraft(draftValues(draft, idempotencyKey));
      const source = draft.source;
      if (
        source !== 'program_completion' &&
        source !== 'verified_activity_time'
      )
        throw new Error('Choose an evidence requirement.');
      const requiredClassIds = draft.requiredClassIds.filter((id) =>
        classItems.some((row) => row.id === id),
      );
      if (!requiredClassIds.length)
        throw new Error('Select at least one Class.');
      const minimumVerifiedMinutes =
        source === 'verified_activity_time'
          ? Number(numberValue(draft.minutes))
          : null;
      if (
        minimumVerifiedMinutes !== null &&
        (!Number.isFinite(minimumVerifiedMinutes) ||
          minimumVerifiedMinutes <= 0)
      )
        throw new Error('Enter positive verified minutes.');
      return commands.createDraft(draftValues(draft, idempotencyKey), {
        requiredClassIds,
        minimumVerifiedMinutes,
      });
    },
    refresh: [definitions.refetch],
  });

  const publishOptions = credentialTransitionCandidates(
    versions,
    session?.actor.personId,
    'published',
  ).map((version) => ({
    value: version.id,
    label: `${version.title} · revision ${version.revision}`,
  }));
  const retireOptions = credentialTransitionCandidates(
    versions,
    session?.actor.personId,
    'retired',
  ).map((version) => ({
    value: version.id,
    label: `${version.title} · revision ${version.revision}`,
  }));
  const publishForm = useAdministrationForm({
    initial: { versionId: '' },
    validate: (draft) =>
      formErrors<CredentialVersionChoiceDraft>({
        versionId: choiceError(draft.versionId, publishOptions, true),
      }),
    submit: (draft) => commands.transition(draft.versionId, 'published'),
    refresh: [definitions.refetch],
  });
  const retireForm = useAdministrationForm({
    initial: { versionId: '' },
    validate: (draft) =>
      formErrors<CredentialVersionChoiceDraft>({
        versionId: choiceError(draft.versionId, retireOptions, true),
      }),
    submit: (draft) => commands.transition(draft.versionId, 'retired'),
    refresh: [definitions.refetch],
  });

  const versionOptions = published.map((row) => ({
    value: row.id,
    label: `${row.title} · revision ${row.revision}`,
  }));
  const eligibleOptions = eligibleItems.map((row) => ({
    value: row.id,
    label: row.learnerName,
  }));
  const priorOptions = issuanceOptions(heads);
  const issueForm = useAdministrationForm({
    initial: {
      versionId: '',
      eligibleId: '',
      priorIssuanceId: '',
    },
    draftKey: issuingVersionId ?? scope.id,
    validate: (draft) =>
      formErrors<CredentialIssueDraft>({
        versionId: isClass
          ? choiceError(draft.versionId, versionOptions, true)
          : undefined,
        eligibleId: choiceError(draft.eligibleId, eligibleOptions, true),
        priorIssuanceId: choiceError(draft.priorIssuanceId, priorOptions),
      }),
    submit: (draft, idempotencyKey) =>
      commands.issue({
        versionId: issuingVersionId ?? draft.versionId,
        eligibleId: draft.eligibleId,
        priorIssuanceId: draft.priorIssuanceId || null,
        idempotencyKey,
      }),
    refresh: [records.refetch, eligible.refetch],
  });

  const revokeOptions = issuanceOptions(heads.filter((row) => !row.revokedAt));
  const revokeForm = useAdministrationForm({
    initial: { issuanceId: '', reason: '' },
    validate: (draft) =>
      formErrors<CredentialRevocationDraft>({
        issuanceId: choiceError(draft.issuanceId, revokeOptions, true),
        reason: requiredError(draft.reason),
      }),
    submit: (draft) => commands.revoke(draft.issuanceId, draft.reason),
    refresh: [records.refetch],
  });

  return (
    <CredentialAdministrationView
      frameId="main-content"
      kind={scope.kind}
      backHref={backHref}
      authorized
      responsibilities={responsibilities}
      responsibility={modes[permission]}
      onResponsibilityChange={onResponsibilityChange}
      definitions={queryView(
        definitions,
        'Loading authorized credential definitions.',
      )}
      definitionItems={versions.map(definitionRow)}
      definitionsIncomplete={definitions.data?.complete === false}
      onRetryDefinitions={() => void definitions.refetch()}
      {...(authoring
        ? {
            draftForm: {
              ...draftForm,
              existingDefinitions,
              ...(isClass
                ? {}
                : {
                    classes: {
                      state: queryView(classes, 'Loading classes.'),
                      options: classOptions,
                      incomplete: classes.data?.complete === false,
                      onRetry: () => void classes.refetch(),
                    },
                  }),
            },
          }
        : {})}
      {...(permission === 'approve_learning_credential'
        ? {
            publishForm: { ...publishForm, options: publishOptions },
            retireForm: { ...retireForm, options: retireOptions },
          }
        : {})}
      {...(issuing
        ? {
            issuances: {
              state: queryView(records, 'Loading authorized issuance history.'),
              items: issuances.map(issuanceRow),
              incomplete: records.data?.complete === false,
              onRetry: () => void records.refetch(),
            },
          }
        : {})}
      {...(permission === 'issue_learning_credential' && !isClass
        ? {
            awardChoice: {
              options: published.map((row) => ({
                value: row.id,
                label: row.title,
              })),
              selected: awardId,
              onChange: setAward,
            },
          }
        : {})}
      {...(permission === 'issue_learning_credential' && (isClass || awardId)
        ? {
            issueForm: {
              ...issueForm,
              ...(isClass ? { versionOptions } : {}),
              eligibility: queryView(
                eligible,
                'Checking authorized completion evidence.',
              ),
              eligibleOptions,
              eligibilityIncomplete: eligible.data?.complete === false,
              onRetryEligibility: () => void eligible.refetch(),
              priorOptions,
            },
          }
        : {})}
      {...(permission === 'revoke_learning_credential'
        ? { revokeForm: { ...revokeForm, options: revokeOptions } }
        : {})}
    />
  );
}
