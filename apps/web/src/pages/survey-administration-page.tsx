import {
  type SurveyBranchDraft,
  type SurveyCampaignDraft,
  type SurveyCampaignOpeningDraft,
  type SurveyDefinitionDraft,
  type SurveyInvitationDraft,
  type SurveyPublicationDraft,
  type SurveyQuestionDraft,
  SurveyAdministrationPage as BrentwoodSurveyAdministrationPage,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useCommandForm } from '../lib/command-form.js';
import { useSession } from '../lib/session.js';
import { surveyConfiguration, surveyPredicate } from '../lib/survey-input.js';

function requireConfirmation(draft: { confirmed: boolean }) {
  if (!draft.confirmed) throw new Error('Confirm the action first.');
}

function dateTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Enter a valid date.');
  return date.toISOString();
}

const purposes = [
  'feedback',
  'qualification',
  'needs',
  'impact',
  'other',
] as const;

export function SurveyAdministrationPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    session?.workspace.organizationId !== organizationId ||
    !session.workspace.capabilities.includes('manage_organization')
  ) {
    return (
      <BrentwoodSurveyAdministrationPage
        presentation="commands"
        frameId="main-content"
        unavailable
      />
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
  const { context, client } = useApiContext();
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
  const definition = useCommandForm<SurveyDefinitionDraft>({
    initial: { code: '', title: '', purpose: 'feedback', locale: 'en-US' },
    validate: (draft) =>
      formErrors<SurveyDefinitionDraft>({
        code: requiredError(draft.code),
        title: requiredError(draft.title),
        purpose: requiredError(draft.purpose),
        locale: requiredError(draft.locale),
      }),
    submit: async (draft) => {
      const purpose = purposes.find((item) => item === draft.purpose);
      if (!purpose) {
        throw new Error('Select a survey purpose.');
      }
      const record = unwrap(
        await client.POST('/api/v1/organizations/{organizationId}/surveys', {
          headers,
          params: { path: { organizationId } },
          body: {
            ...draftIds,
            code: draft.code.trim(),
            title: draft.title.trim(),
            purpose,
            locale: draft.locale.trim(),
          },
        }),
      );
      setVersionId(record.versionId);
      setQuestions([]);
      setPublishedId('');
      setDraftIds({
        surveyId: crypto.randomUUID(),
        versionId: crypto.randomUUID(),
      });
      return record;
    },
  });
  const question = useCommandForm<SurveyQuestionDraft>({
    initial: {
      versionId,
      key: '',
      position: '1',
      prompt: '',
      kind: 'text',
      options: '',
      minimum: '1',
      maximum: '5',
      required: false,
    },
    draftKey: versionId,
    validate: (draft) =>
      formErrors<SurveyQuestionDraft>({
        versionId: requiredError(draft.versionId),
        key: requiredError(draft.key),
        position: requiredError(draft.position),
        prompt: requiredError(draft.prompt),
        kind: undefined,
        options: undefined,
        minimum: undefined,
        maximum: undefined,
        required: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      const key = draft.key.trim();
      const position = Number(draft.position);
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(key))
        throw new Error('Use a lowercase question key.');
      if (!Number.isInteger(position) || position < 1 || position > 100)
        throw new Error('Use a position from 1 to 100.');
      const { kind, configuration } = surveyConfiguration(draft);
      const version = draft.versionId.trim();
      const prompt = draft.prompt.trim();
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
          {
            headers,
            params: { path: { organizationId, versionId: version } },
            body: {
              id: idempotencyKey,
              key,
              position,
              prompt,
              kind,
              required: draft.required,
              configuration,
            },
          },
        ),
      );
      setQuestions((current) => [
        ...current.filter((item) => item.id !== record.questionId),
        { id: record.questionId, versionId: version, position, prompt },
      ]);
      return record;
    },
  });
  const branch = useCommandForm<SurveyBranchDraft>({
    initial: {
      versionId,
      sourceId: '',
      targetId: '',
      valueKind: 'string',
      value: '',
    },
    draftKey: versionId,
    validate: (draft) =>
      formErrors<SurveyBranchDraft>({
        versionId: requiredError(draft.versionId),
        sourceId: requiredError(draft.sourceId),
        targetId: requiredError(draft.targetId),
        valueKind: undefined,
        value: requiredError(draft.value),
      }),
    submit: async (draft, idempotencyKey) => {
      const version = draft.versionId.trim();
      const sourceId = draft.sourceId.trim();
      const targetId = draft.targetId.trim();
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
              id: idempotencyKey,
              sourceId,
              targetId,
              predicate: surveyPredicate(draft.valueKind, draft.value),
            },
          },
        ),
      );
    },
  });
  const publication = useCommandForm<SurveyPublicationDraft>({
    initial: { versionId, confirmed: false },
    draftKey: versionId,
    validate: (draft) =>
      formErrors<SurveyPublicationDraft>({
        versionId: requiredError(draft.versionId),
        confirmed: undefined,
      }),
    submit: async (draft) => {
      requireConfirmation(draft);
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
          {
            headers,
            params: {
              path: { organizationId, versionId: draft.versionId.trim() },
            },
          },
        ),
      );
      setPublishedId(record.versionId);
      return record;
    },
  });
  const campaign = useCommandForm<SurveyCampaignDraft>({
    initial: {
      versionId: publishedId,
      scopeId: '',
      mode: 'anonymous',
      startsAt: '',
      endsAt: '',
      minCellSize: '5',
      confirmed: false,
    },
    draftKey: publishedId,
    validate: (draft) =>
      formErrors<SurveyCampaignDraft>({
        versionId: requiredError(draft.versionId),
        scopeId: requiredError(draft.scopeId),
        mode: undefined,
        startsAt: requiredError(draft.startsAt),
        endsAt: undefined,
        minCellSize: requiredError(draft.minCellSize),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      requireConfirmation(draft);
      const mode = draft.mode;
      if (
        mode !== 'anonymous' &&
        mode !== 'confidential' &&
        mode !== 'identified'
      )
        throw new Error('Select a response identity mode.');
      const startsAt = dateTime(draft.startsAt);
      const endsAt = draft.endsAt ? dateTime(draft.endsAt) : null;
      if (
        endsAt &&
        (endsAt <= startsAt || new Date(endsAt).getTime() <= Date.now())
      )
        throw new Error('Choose a valid future end.');
      const minCellSize = Number(draft.minCellSize);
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
              id: idempotencyKey,
              versionId: draft.versionId.trim(),
              scopeId: draft.scopeId.trim(),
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
    },
  });
  const opening = useCommandForm<SurveyCampaignOpeningDraft>({
    initial: { campaignId, confirmed: false },
    draftKey: campaignId,
    validate: (draft) =>
      formErrors<SurveyCampaignOpeningDraft>({
        campaignId: requiredError(draft.campaignId),
        confirmed: undefined,
      }),
    submit: async (draft) => {
      requireConfirmation(draft);
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/open',
          {
            headers,
            params: {
              path: { organizationId, campaignId: draft.campaignId.trim() },
            },
          },
        ),
      );
      setOpenCampaignId(record.campaignId);
      return record;
    },
  });
  const invitation = useCommandForm<SurveyInvitationDraft>({
    initial: {
      campaignId: openCampaignId,
      recipientId: '',
      expiresAt: '',
      confirmed: false,
    },
    draftKey: openCampaignId,
    accepted: 'Invitation recorded. External delivery is not confirmed.',
    validate: (draft) =>
      formErrors<SurveyInvitationDraft>({
        campaignId: requiredError(draft.campaignId),
        recipientId: requiredError(draft.recipientId),
        expiresAt: requiredError(draft.expiresAt),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      requireConfirmation(draft);
      const expiresAt = dateTime(draft.expiresAt);
      if (new Date(expiresAt).getTime() <= Date.now())
        throw new Error('Choose a future expiration.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
          {
            headers,
            params: {
              path: { organizationId, campaignId: draft.campaignId.trim() },
            },
            body: {
              id: idempotencyKey,
              recipientId: draft.recipientId.trim(),
              expiresAt,
            },
          },
        ),
      );
    },
  });
  return (
    <BrentwoodSurveyAdministrationPage
      presentation="commands"
      frameId="main-content"
      campaignsHref={`/organizations/${organizationId}/campaigns`}
      definition={definition}
      question={question}
      questionReceipts={questions.map((item) => ({
        id: item.id,
        position: String(item.position),
        prompt: item.prompt,
      }))}
      branch={branch}
      publication={publication}
      campaign={campaign}
      opening={opening}
      invitation={invitation}
    />
  );
}
