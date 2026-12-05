import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  Checkbox,
  Input,
  Select,
  Textarea,
} from '@becomuna/brentwood';
import {
  decodeUuidPathParam,
  prepareSurveySubmission,
  projectQuestionnaire,
  type paths,
  type QuestionnaireField,
  type QuestionnaireAnswer,
} from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type InvitationForm =
  paths['/api/v1/me/survey-invitations/{invitationId}/form']['get']['responses'][200]['content']['application/json'];
type PreparedSubmission = ReturnType<typeof prepareSurveySubmission>;

function SurveyField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: QuestionnaireField;
  value: QuestionnaireAnswer | undefined;
  disabled: boolean;
  onChange: (value: QuestionnaireAnswer | undefined) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>
        {field.prompt}
        {field.required ? ' (required)' : ''}
      </legend>
      {field.kind === 'text' ? (
        <Textarea
          aria-label={field.prompt}
          maxLength={4000}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value || undefined)}
        />
      ) : field.kind === 'number' || field.kind === 'rating' ? (
        <Input
          aria-label={field.prompt}
          type="number"
          min={field.min}
          max={field.max}
          step="any"
          value={typeof value === 'number' ? value : ''}
          onChange={(event) =>
            onChange(
              event.target.value === ''
                ? undefined
                : event.target.valueAsNumber,
            )
          }
        />
      ) : field.kind === 'boolean' ? (
        <Select
          aria-label={field.prompt}
          value={typeof value === 'boolean' ? String(value) : ''}
          onChange={(event) =>
            onChange(
              event.target.value === ''
                ? undefined
                : event.target.value === 'true',
            )
          }
        >
          <option value="">Select an answer</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </Select>
      ) : field.kind === 'single_choice' ? (
        <Select
          aria-label={field.prompt}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value || undefined)}
        >
          <option value="">Select an answer</option>
          {field.options?.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      ) : (
        <div className="page-stack">
          {field.options?.map((option) => {
            const selected = Array.isArray(value) ? value : [];
            return (
              <label key={option}>
                <Checkbox
                  checked={selected.includes(option)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...selected, option]
                      : selected.filter((item) => item !== option);
                    onChange(next.length ? next : undefined);
                  }}
                />{' '}
                {option}
              </label>
            );
          })}
        </div>
      )}
      {field.issue === 'invalid' ? <p>Enter a valid answer.</p> : null}
    </fieldset>
  );
}

function SurveyForm({ form }: { form: InvitationForm }) {
  const { context } = useApiContext();
  const { organizationHeaders } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [draft, setDraft] = useState<Record<string, QuestionnaireAnswer>>({});
  const [prepared, setPrepared] = useState<PreparedSubmission>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [submitted, setSubmitted] = useState(false);
  const projected = useMemo(() => {
    try {
      return projectQuestionnaire(form, draft);
    } catch {
      return undefined;
    }
  }, [form, draft]);

  async function submit() {
    if (pending || submitted || form.mode === 'confidential') return;
    setError(undefined);
    setPending(true);
    try {
      const submission =
        prepared ??
        prepareSurveySubmission(
          form,
          {
            invitationId: form.invitationId,
            campaignId: form.campaignId,
            versionId: form.versionId,
            id: requestId(),
            receiptKey: requestId(),
          },
          draft,
        );
      setPrepared(submission);
      const receipt = unwrap(
        await client.POST(
          '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
          {
            headers: organizationHeaders,
            params: { path: submission.path },
            body: submission.body,
          },
        ),
      );
      if (receipt.state !== 'submitted') {
        throw new Error('No submission receipt was returned.');
      }
      setSubmitted(true);
      setDraft({});
    } catch {
      setError(
        'Submission could not be confirmed. Retry the same answers rather than starting another response.',
      );
    } finally {
      setPending(false);
    }
  }

  if (submitted || form.state === 'redeemed') {
    return <WorkspaceNotice tone="success">Response received.</WorkspaceNotice>;
  }
  if (form.mode === 'confidential') {
    return (
      <WorkspaceNotice tone="info">
        This confidential invitation requires a verified consent record. Ask the
        issuing organization to complete the consent process before submitting.
      </WorkspaceNotice>
    );
  }
  if (!projected) {
    return (
      <WorkspaceNotice tone="danger">
        This questionnaire definition is not supported.
      </WorkspaceNotice>
    );
  }

  return (
    <WorkspacePanel title="Questionnaire" description={form.mode + ' response'}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {projected.fields
          .filter((field) => field.visible)
          .map((field) => (
            <SurveyField
              key={field.id}
              field={field}
              value={draft[field.id]}
              disabled={pending || Boolean(prepared)}
              onChange={(value) =>
                setDraft((previous) => {
                  const next = { ...previous };
                  if (value === undefined) delete next[field.id];
                  else next[field.id] = value;
                  return next;
                })
              }
            />
          ))}
        {error ? (
          <WorkspaceNotice tone="danger">{error}</WorkspaceNotice>
        ) : null}
        <Button
          type="submit"
          loading={pending}
          disabled={pending || (!prepared && !projected.complete)}
        >
          {prepared ? 'Retry submission' : 'Submit response'}
        </Button>
      </form>
    </WorkspacePanel>
  );
}

function AuthorizedSurvey({ invitationId }: { invitationId: string }) {
  const { context } = useApiContext();
  const { organizationHeaders, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const form = useSdkQuery(
    `${scopeKey}:survey-invitation:${invitationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/survey-invitations/{invitationId}/form', {
          headers: organizationHeaders,
          signal,
          params: { path: { invitationId } },
        }),
      ),
  );
  return (
    <QueryState
      loading={form.loading ? 'Loading your invitation.' : undefined}
      error={form.error instanceof Error ? form.error.message : undefined}
      onRetry={() => void form.refetch()}
    >
      {form.data ? (
        <SurveyForm key={form.data.versionId} form={form.data} />
      ) : null}
    </QueryState>
  );
}

export function SurveyInvitationPage() {
  const { invitationId = '' } = useParams();
  const id = decodeUuidPathParam(invitationId);
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Your invitation"
        title="Survey"
        subtitle="Complete a questionnaire issued to your account."
      />
      <p>
        <Link to="/notifications">Back to Notifications</Link>
      </p>
      {id ? (
        <AuthorizedSurvey key={id} invitationId={id} />
      ) : (
        <EmptyState title="Invitation unavailable" />
      )}
    </PageFrame>
  );
}
