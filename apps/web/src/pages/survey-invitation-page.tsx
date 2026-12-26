import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  type PageCommandState,
  type QueryViewState,
} from '@becomuna/brentwood';
import {
  type SurveyResponseField,
  SurveyInvitationPage as BrentwoodSurveyInvitationPage,
} from '@becomuna/brentwood/pages';
import {
  decodeUuidPathParam,
  prepareSurveySubmission,
  projectQuestionnaire,
  type paths,
  type QuestionnaireAnswer,
} from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { requestId, unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';

type InvitationForm =
  paths['/api/v1/me/survey-invitations/{invitationId}/form']['get']['responses'][200]['content']['application/json'];
type PreparedSubmission = ReturnType<typeof prepareSurveySubmission>;

const notificationsHref = '/notifications';

function SurveyForm({
  form,
  invitation,
  onRetry,
}: {
  form: InvitationForm;
  invitation: QueryViewState;
  onRetry: () => void;
}) {
  const { client, organizationHeaders } = useScopedSdk();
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

  const status =
    submitted || form.state === 'redeemed'
      ? 'received'
      : form.mode === 'confidential'
        ? 'consent-required'
        : projected
          ? 'open'
          : 'unsupported';
  const fields: SurveyResponseField[] = (projected?.fields ?? [])
    .filter((field) => field.visible)
    .map((field) => ({
      id: field.id,
      prompt: field.prompt,
      required: field.required,
      kind: field.kind,
      ...(field.options ? { options: field.options } : {}),
      ...(field.min !== undefined ? { min: field.min } : {}),
      ...(field.max !== undefined ? { max: field.max } : {}),
      invalid: field.issue === 'invalid',
    }));
  const submission: PageCommandState = pending
    ? { kind: 'pending' }
    : error
      ? { kind: 'failed', detail: error }
      : { kind: 'idle' };
  return (
    <BrentwoodSurveyInvitationPage
      presentation="questionnaire"
      frameId="main-content"
      notificationsHref={notificationsHref}
      invitation={invitation}
      onRetry={onRetry}
      status={status}
      mode={form.mode}
      fields={fields}
      answers={draft}
      onAnswerChange={(id, value) => {
        if (pending || prepared) return;
        setDraft((previous) => {
          const next = { ...previous };
          if (value === undefined) delete next[id];
          else next[id] = value as QuestionnaireAnswer;
          return next;
        });
      }}
      prepared={Boolean(prepared)}
      complete={Boolean(projected?.complete)}
      submission={submission}
      onSubmit={() => void submit()}
    />
  );
}

function AuthorizedSurvey({ invitationId }: { invitationId: string }) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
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
  const invitation = queryView(form, 'Loading your invitation.');
  const retry = () => void form.refetch();
  return form.data && invitation.kind === 'ready' ? (
    <SurveyForm
      key={form.data.versionId}
      form={form.data}
      invitation={invitation}
      onRetry={retry}
    />
  ) : (
    <BrentwoodSurveyInvitationPage
      presentation="questionnaire"
      frameId="main-content"
      notificationsHref={notificationsHref}
      invitation={invitation}
      onRetry={retry}
    />
  );
}

export function SurveyInvitationPage() {
  const { invitationId = '' } = useParams();
  const id = decodeUuidPathParam(invitationId);
  return id ? (
    <AuthorizedSurvey key={id} invitationId={id} />
  ) : (
    <BrentwoodSurveyInvitationPage
      presentation="questionnaire"
      frameId="main-content"
      notificationsHref={notificationsHref}
      invalidLink
      invitation={{ kind: 'ready' }}
    />
  );
}
