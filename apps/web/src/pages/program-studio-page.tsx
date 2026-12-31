import {
  type AdministrationFormState,
  ProgramStudioPage as ProgramStudioView,
  type ProgramAudienceDraft,
  type ProgramAdmissionDraft,
  type ProgramCalendarDraft,
  type ProgramOutcomesDraft,
  type ProgramPricingDraft,
  type ProgramReviewDraft,
  type ProgramRulesDraft,
  type ProgramStudioPublishAction,
  type ProgramWebsiteDraft,
  type ProgramStartDraft,
  type ProgramStudioCurrentStep,
  type ProgramStudioStep,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RecoveredDraftNotice } from '../components/recovered-draft-notice.js';
import { WritingHelp } from '../components/writing-help.js';
import {
  formErrors,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { useKeepDeviceDraft } from '../lib/device-draft.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { readDeviceDraft } from '../lib/device-draft-storage.js';
import {
  listDraft,
  pageSection,
  pageSections,
  withPageSection,
} from '../lib/writing-help.js';
import { commandState, queryView, switchCommands } from '../lib/page-state.js';
import {
  answeredAudience,
  audienceBody,
  audienceErrors,
  audienceKeys,
  blueprintAudience,
  blueprintCard,
  blueprintsPath,
  admissionBody,
  admissionCheck,
  admissionKeys,
  admissionOptions,
  calendarBody,
  calendarCheck,
  calendarChoicesPath,
  calendarOptions,
  calendarRules,
  configurationPath,
  credentialBody,
  credentialOptions,
  eligibilityKindOptions,
  issuerOptions,
  issuersPath,
  obligations,
  optionsPath,
  organizationPath,
  outcomesCheck,
  pageBody,
  pageCheck,
  pricingBody,
  pricingCheck,
  pricingKeys,
  pricingOptions,
  programFacts,
  reviewCheck,
  reviewPath,
  reviewSections,
  rulesBody,
  rulesCheck,
  rulesFor,
  rulesKeys,
  savedAdmission,
  savedAudience,
  savedCalendar,
  savedOutcomes,
  savedPage,
  savedPricing,
  savedReview,
  savedRules,
  unitOptions,
  verificationOptions,
  type Configuration,
  type Settings,
} from '../lib/program-configuration.js';
import {
  studioDraftKey,
  useStudioAdvance,
} from '../lib/program-studio-step.js';
import { programPath } from '../lib/programs.js';
import { useSdkQuery } from '../lib/query.js';
import { applicationUrl } from '../lib/share.js';
import { useAddressName } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Program Studio's ten steps, in studio order. */
const stepTitles = [
  ['start', 'Start from', 'A blueprint or a blank program'],
  ['audience', "Who it's for", 'Ages, grades and families'],
  ['outcomes', 'What learners earn', 'Credit and certificates'],
  ['rules', 'Rules', 'Attendance and requirements'],
  ['calendar', 'Calendar', 'Terms and sessions'],
  ['admission', 'Admission', 'How learners are admitted'],
  ['pricing', 'Pricing', 'Tuition and fees'],
  ['website', 'Website', 'The public program page'],
  ['review', 'Review', 'Check everything'],
  ['publish', 'Publish', 'Open the program'],
] as const;
type StepId =
  | 'start'
  | 'audience'
  | 'outcomes'
  | 'rules'
  | 'calendar'
  | 'admission'
  | 'pricing'
  | 'website'
  | 'review'
  | 'publish';
const builtSteps: readonly StepId[] = [
  'start',
  'audience',
  'outcomes',
  'rules',
  'calendar',
  'admission',
  'pricing',
  'website',
  'review',
  'publish',
];

/** The catalogs and blueprints every step reads, for the selected organization. */
function useProgramCatalogs(organizationId: string) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId } };
  const options = useSdkQuery(
    `${scopeKey}:program-configuration-options:${organizationId}`,
    async (signal) =>
      unwrap(await client.GET(optionsPath, { headers, params, signal })),
  );
  const blueprints = useSdkQuery(
    `${scopeKey}:program-blueprints:${organizationId}`,
    async (signal) =>
      unwrap(await client.GET(blueprintsPath, { headers, params, signal })),
  );
  return { options, blueprints };
}

function steps(
  current: StepId,
  complete: readonly string[],
): ProgramStudioStep[] {
  return stepTitles.map(([id, title, description]) => ({
    id,
    title,
    description,
    status:
      id === current
        ? 'current'
        : complete.includes(id)
          ? 'complete'
          : 'upcoming',
  }));
}

const emptyStart: ProgramStartDraft = {
  blueprintId: null,
  title: '',
  description: '',
};

/**
 * Program Studio for a new program: choose a starting point, then say who it
 * is for. Saving who it's for creates the draft program and continues in its
 * studio.
 */
export function NewProgramStudioPage() {
  const { client, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const navigate = useNavigate();
  const { options, blueprints } = useProgramCatalogs(organizationId);
  const [step, setStep] = useState<'start' | 'audience'>('start');
  const setupKey = useDeviceDraftKey('program-setup');
  const [kept, setKept] = useState(() =>
    readDeviceDraft<ProgramStartDraft>(setupKey('new.start'), ''),
  );
  const [start, setStart] = useState<ProgramStartDraft>(() => ({
    ...emptyStart,
    ...kept,
  }));
  const blueprint = blueprints.data?.items.find(
    (item) => item.blueprintVersionId === start.blueprintId,
  );
  const startErrors = formErrors<ProgramStartDraft>({
    blueprintId: undefined,
    title: !start.title.trim()
      ? 'Name the program.'
      : start.title.trim().length > 120
        ? 'Use 120 characters or fewer.'
        : undefined,
    description: !start.description.trim()
      ? 'Describe the program in a sentence or two.'
      : undefined,
  });
  const audience = useAdministrationForm<ProgramAudienceDraft, Configuration>({
    initial: blueprintAudience(blueprint?.fields),
    draftKey: `new:${start.blueprintId ?? 'blank'}`,
    recoverKey: setupKey(`new.${start.blueprintId ?? 'blank'}`),
    validate: audienceErrors,
    accepted: 'Program created.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST(`${organizationPath}/configured-programs`, {
          headers: { 'x-becomuna-organization': organizationId },
          params: { path: { organizationId } },
          body: {
            blueprintVersionId: start.blueprintId,
            title: start.title.trim(),
            description: start.description.trim(),
            audience: audienceBody(draft),
            idempotencyKey,
          },
        }),
      ),
    onAccepted: (program) =>
      navigate(`${programPath(program.programId)}/studio?step=outcomes`, {
        replace: true,
      }),
  });
  const [startOwner] = useState(() => Symbol('program-start'));
  useKeepDeviceDraft(
    startOwner,
    setupKey('new.start'),
    '',
    start,
    !audience.acceptedResult && Boolean(start.title || start.description),
  );
  // The name and description travel with the create command, so changing
  // them starts a new command rather than retrying the last one with a
  // different payload.
  const startForm: AdministrationFormState<ProgramStartDraft> = {
    draft: start,
    onDraftChange: (next) => {
      setStart(next);
      audience.onDraftChange(audience.draft);
    },
    errors: startErrors,
    dirty: Boolean(start.title || start.description),
    command: { kind: 'idle' },
    onSubmit: () => setStep('audience'),
  };
  const view: ProgramStudioCurrentStep =
    step === 'start'
      ? {
          kind: 'start',
          blueprints: (blueprints.data?.items ?? []).map(blueprintCard),
          form: startForm,
        }
      : {
          kind: 'audience',
          bands: options.data?.bands ?? [],
          rules: rulesFor(
            blueprint?.fields,
            audienceKeys,
            blueprint?.title ?? '',
          ),
          ...(blueprint && answeredAudience(blueprint.fields)
            ? { answeredBy: blueprint.title }
            : {}),
          form: audience,
        };
  return (
    <>
      <ProgramStudioView
        frameId="main-content"
        programName={step === 'start' ? undefined : start.title.trim()}
        steps={steps(step, step === 'audience' ? ['start'] : [])}
        onStepChange={(id) => {
          if (id === 'start') setStep('start');
          else if (id === 'audience' && !Object.keys(startErrors).length)
            setStep('audience');
        }}
        state={queryView(
          options.error != null ? options : blueprints,
          'Loading Program Studio.',
          'Program Studio could not be loaded.',
        )}
        onRetry={() => {
          void options.refetch().catch(() => undefined);
          void blueprints.refetch().catch(() => undefined);
        }}
        step={view}
        notice={
          step === 'start' ? (
            kept && startForm.dirty ? (
              <RecoveredDraftNotice
                onStartOver={() => {
                  setKept(undefined);
                  startForm.onDraftChange(emptyStart);
                }}
              />
            ) : null
          ) : audience.recovered ? (
            <RecoveredDraftNotice onStartOver={audience.recovered.startOver} />
          ) : null
        }
        back={{ label: 'Back to programs', href: '/programs' }}
      />
      {step === 'start' && organizationId ? (
        <WritingHelp
          organizationId={organizationId}
          target={{ kind: 'program' }}
          title="Help me describe the program"
          notePlaceholder="A 12-week course for adults who want to lead in their neighborhood"
          context={{ title: start.title }}
          parts={[
            {
              name: 'description',
              label: 'Description',
              text: start.description,
              use: (description) =>
                startForm.onDraftChange({ ...start, description }),
            },
          ]}
        />
      ) : null}
    </>
  );
}

/** Program Studio for an existing program, one step at a time. */
export function ProgramStudioPage() {
  const { programId = '' } = useParams();
  const { scopeKey } = useScopedSdk();
  return (
    <ProgramStudio key={`${scopeKey}:${programId}`} programId={programId} />
  );
}

function ProgramStudio({ programId }: { programId: string }) {
  const { client, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const [search, setSearch] = useSearchParams();
  const headers = { 'x-becomuna-organization': organizationId };
  const { options, blueprints } = useProgramCatalogs(organizationId);
  const configuration = useSdkQuery(
    `${scopeKey}:program-configuration:${organizationId}:${programId}`,
    async (signal) =>
      unwrap(
        await client.GET(configurationPath, {
          headers,
          signal,
          params: { path: { organizationId, programId } },
        }),
      ),
  );
  // Who may issue the program's credentials: the organization and the
  // organizations it works with.
  const issuers = useSdkQuery(
    `${scopeKey}:program-issuers:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(issuersPath, {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  // The organization's sites and academic years, for the calendar.
  const calendarChoices = useSdkQuery(
    `${scopeKey}:program-calendar-choices:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(calendarChoicesPath, {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  const data = configuration.data;
  useAddressName(programId, data?.title);
  const settings = data?.settings ?? null;
  const fields = data?.blueprint?.fields;
  const source = data?.blueprint?.title ?? '';
  const complete = (data?.steps ?? [])
    .filter((item) => item.complete)
    .map((item) => item.id);
  const requested = search.get('step');
  const current: StepId = builtSteps.includes(requested as StepId)
    ? (requested as StepId)
    : (builtSteps.find((id) => !complete.includes(id)) ?? 'publish');
  const writable =
    data !== undefined && data.editable && data.versionState === 'draft';
  const locked = !data
    ? undefined
    : !data.configured
      ? 'This program was published before Program Studio, so who it is for and what learners earn are not set here.'
      : data.versionState !== 'draft'
        ? `This version is ${data.versionState}. Its answers can't be changed.`
        : !data.editable
          ? "You can read this program's setup, but changing it needs program authoring access."
          : undefined;
  const versionPath = {
    organizationId,
    programVersionId: data?.programVersionId ?? '',
  };
  const refresh = [configuration.refetch];
  const advance = useStudioAdvance(requested, (step) =>
    setSearch({ step }, { replace: true }),
  );

  // Prices are not kept on the device; every other step is.
  const setupKey = useDeviceDraftKey('program-setup');
  const recoverStep = (step: string) =>
    writable && settings && data
      ? setupKey(`${data.programVersionId}.${step}`)
      : undefined;
  const audienceDraft = settings
    ? savedAudience(settings.audience)
    : blueprintAudience(fields);
  const audience = useAdministrationForm<ProgramAudienceDraft, Settings>({
    initial: audienceDraft,
    draftKey: studioDraftKey(data?.programVersionId, audienceDraft),
    recoverKey: recoverStep('audience'),
    commandScope: data?.programVersionId ?? '',
    validate: audienceErrors,
    accepted: "Who it's for saved.",
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/audience`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              audience: audienceBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('outcomes', refresh),
  });

  const outcomesDraft = savedOutcomes(settings, fields);
  const outcomes = useAdministrationForm<ProgramOutcomesDraft, Settings>({
    initial: outcomesDraft,
    draftKey: studioDraftKey(data?.programVersionId, outcomesDraft),
    recoverKey: recoverStep('outcomes'),
    commandScope: data?.programVersionId ?? '',
    validate: (draft) => outcomesCheck(draft, options.data).errors,
    accepted: 'What learners earn saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/outcomes`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              isCredit: draft.isCredit === true,
              isCertificate: draft.isCertificate === true,
              credentials: draft.credentials.map(credentialBody),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('rules', refresh),
  });

  const rulesDraft = savedRules(settings, fields);
  const rules = useAdministrationForm<ProgramRulesDraft, Settings>({
    initial: rulesDraft,
    draftKey: studioDraftKey(data?.programVersionId, rulesDraft),
    recoverKey: recoverStep('rules'),
    commandScope: data?.programVersionId ?? '',
    validate: (draft) => rulesCheck(draft).errors,
    accepted: 'Rules saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/rules`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              ...rulesBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('calendar', refresh),
  });

  const calendarDraft = savedCalendar(settings, fields, calendarChoices.data);
  const calendar = useAdministrationForm<ProgramCalendarDraft, Settings>({
    initial: calendarDraft,
    draftKey: studioDraftKey(data?.programVersionId, calendarDraft),
    recoverKey: recoverStep('calendar'),
    commandScope: data?.programVersionId ?? '',
    validate: (draft) => calendarCheck(draft).errors,
    accepted: 'Calendar saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/calendar`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              ...calendarBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('admission', refresh),
  });

  const admissionDraft = savedAdmission(settings, fields);
  const admission = useAdministrationForm<ProgramAdmissionDraft, Settings>({
    initial: admissionDraft,
    draftKey: studioDraftKey(data?.programVersionId, admissionDraft),
    recoverKey: recoverStep('admission'),
    commandScope: data?.programVersionId ?? '',
    validate: (draft) => admissionCheck(draft).errors,
    accepted: 'Admission saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/admission`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              ...admissionBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('pricing', refresh),
  });

  const pricingDraft = savedPricing(settings, fields);
  const pricing = useAdministrationForm<ProgramPricingDraft, Settings>({
    initial: pricingDraft,
    draftKey: studioDraftKey(data?.programVersionId, pricingDraft),
    commandScope: data?.programVersionId ?? '',
    validate: pricingCheck,
    accepted: 'Pricing saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/pricing`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              ...pricingBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('website', refresh),
  });

  // What follows from the answers, read again whenever they change.
  const review = useSdkQuery(
    `${scopeKey}:program-review:${organizationId}:${data?.programVersionId ?? ''}:${settings?.revision ?? 0}`,
    async (signal) =>
      data?.configured
        ? unwrap(
            await client.GET(reviewPath, {
              headers,
              signal,
              params: { path: versionPath },
            }),
          )
        : undefined,
  );
  const facts = programFacts(settings, options.data, calendarChoices.data);

  const pageDraft = savedPage(settings, data);
  const page = useAdministrationForm<ProgramWebsiteDraft, Settings>({
    initial: pageDraft,
    draftKey: studioDraftKey(data?.programVersionId, pageDraft),
    recoverKey: recoverStep('page'),
    commandScope: data?.programVersionId ?? '',
    validate: (draft) => pageCheck(draft).errors,
    accepted: 'Page saved.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(
          `${organizationPath}/program-versions/{programVersionId}/page`,
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision: settings?.revision ?? 1,
              ...pageBody(draft),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: advance('review', refresh),
  });

  const unfinished = stepTitles
    .filter(
      ([id]) =>
        !['start', 'review', 'publish'].includes(id) && !complete.includes(id),
    )
    .map(([, title]) => title);
  const confirmation = useAdministrationForm<ProgramReviewDraft, Settings>({
    initial: savedReview(settings),
    // Confirming covers one exact revision, so any later change clears it.
    draftKey: `${data?.programVersionId ?? ''}:${settings?.revision ?? 0}`,
    validate: (draft) => reviewCheck(draft, unfinished),
    accepted: 'Review confirmed.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.PUT(reviewPath, {
          headers,
          params: { path: versionPath },
          body: {
            expectedRevision: settings?.revision ?? 1,
            jurisdictionId: draft.jurisdictionId || null,
            idempotencyKey,
          },
        }),
      ),
    onAccepted: advance('publish', [configuration.refetch, review.refetch]),
  });

  // Publishing: three separate commands, each with its own lifecycle.
  const release = data?.release ?? null;
  const publication = useSdkMutation<unknown>();
  const registration = useSdkMutation<unknown>();
  const livePage = useSdkMutation<unknown>();
  const registrationCommands = switchCommands(
    registration,
    Boolean(release?.registrationOpen),
    { on: 'Registration is open.', off: 'Registration is closed.' },
  );
  const pageCommands = switchCommands(livePage, Boolean(release?.pageLive), {
    on: 'The page is live.',
    off: 'The page is down.',
  });
  const publish = () =>
    void publication.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(
            `${organizationPath}/program-versions/{programVersionId}/publication`,
            {
              headers,
              params: { path: versionPath },
              body: {
                expectedRevision: settings?.revision ?? 1,
                idempotencyKey,
              },
            },
          ),
        ),
      { refresh },
    );
  const setRegistration = (open: boolean) =>
    void registration.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.PUT(
            `${organizationPath}/program-versions/{programVersionId}/registration`,
            {
              headers,
              params: { path: versionPath },
              body: {
                expectedRevision: release?.revision ?? 1,
                open,
                idempotencyKey,
              },
            },
          ),
        ),
      { refresh, intent: `registration:${String(open)}` },
    );
  const setPageLive = (live: boolean) =>
    void livePage.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.PUT(
            `${organizationPath}/program-versions/{programVersionId}/page-state`,
            {
              headers,
              params: { path: versionPath },
              body: {
                expectedRevision: release?.revision ?? 1,
                live,
                idempotencyKey,
              },
            },
          ),
        ),
      { refresh, intent: `page:${String(live)}` },
    );
  const reviewed = complete.includes('review');
  // Only a draft can be published. Once published the version is no longer
  // editable, but its author still opens and closes registration and the page.
  const canPublish = data?.editable === true;
  const publishActions: ProgramStudioPublishAction[] = [
    {
      id: 'publish',
      title: 'Publish the program',
      description:
        'Publishes these answers and creates the offering families register through. The answers no longer change.',
      state: release ? 'done' : reviewed ? 'available' : 'blocked',
      ...(release ? { doneAt: release.publishedAt } : {}),
      ...(!release && !reviewed
        ? { blockedReason: 'Confirm the review first.' }
        : {}),
      command: commandState(publication, 'Program published.'),
      ...(!release && reviewed && canPublish ? { onAction: publish } : {}),
    },
    {
      id: 'open_registration',
      title: 'Open registration',
      description: 'Families may register for the program.',
      state: release?.registrationOpen
        ? 'done'
        : release
          ? 'available'
          : 'blocked',
      ...(release?.registrationOpen && release.registrationChangedAt
        ? { doneAt: release.registrationChangedAt }
        : {}),
      ...(!release ? { blockedReason: 'Publish the program first.' } : {}),
      command: registrationCommands.action,
      ...(release && !release.registrationOpen
        ? { onAction: () => setRegistration(true) }
        : {}),
      ...(release?.registrationOpen
        ? {
            undo: {
              label: 'Close registration',
              onAction: () => setRegistration(false),
              command: registrationCommands.undo,
            },
          }
        : {}),
    },
    {
      id: 'go_live',
      title: 'Put the page live',
      description: release?.pageLive
        ? `Anyone can read the program's page at ${applicationUrl(`/public/programs/${programId}`)}.`
        : "Anyone can read the program's page.",
      state: release?.pageLive ? 'done' : release ? 'available' : 'blocked',
      ...(release?.pageLive && release.pageChangedAt
        ? { doneAt: release.pageChangedAt }
        : {}),
      ...(!release ? { blockedReason: 'Publish the program first.' } : {}),
      command: pageCommands.action,
      ...(release && !release.pageLive
        ? { onAction: () => setPageLive(true) }
        : {}),
      ...(release?.pageLive
        ? {
            undo: {
              label: 'Take the page down',
              onAction: () => setPageLive(false),
              command: pageCommands.undo,
            },
          }
        : {}),
    },
  ];

  const chosen = data?.blueprint
    ? (blueprints.data?.items.find(
        (item) =>
          item.blueprintVersionId === data.blueprint?.blueprintVersionId,
      ) ?? null)
    : null;
  const view: ProgramStudioCurrentStep =
    current === 'start'
      ? {
          kind: 'start',
          blueprints: [],
          chosen: data?.blueprint
            ? chosen
              ? blueprintCard(chosen)
              : {
                  id: data.blueprint.blueprintVersionId,
                  title: data.blueprint.title,
                  summary: '',
                }
            : null,
        }
      : current === 'audience'
        ? {
            kind: 'audience',
            bands: options.data?.bands ?? [],
            rules: rulesFor(fields, audienceKeys, source),
            ...(writable && settings ? { form: audience } : {}),
            ...(locked ? { locked } : {}),
          }
        : current === 'calendar'
          ? {
              kind: 'calendar',
              ...calendarOptions(options.data, calendarChoices.data),
              adoptedDates:
                calendar.draft.calendarSource === 'academic_year' &&
                settings &&
                calendar.draft.academicYearId ===
                  settings.calendar.academicYearId
                  ? settings.calendar.adoptedDates.map((item) => ({
                      ...item,
                      endsOn: item.endsOn ?? '',
                    }))
                  : [],
              dateErrors: calendarCheck(calendar.draft).dateErrors,
              rules: calendarRules(fields, source),
              ...(writable && settings ? { form: calendar } : {}),
              ...(locked ? { locked } : {}),
            }
          : current === 'admission'
            ? {
                kind: 'admission',
                ...admissionOptions(options.data),
                windowErrors: admissionCheck(admission.draft).windowErrors,
                rules: rulesFor(fields, admissionKeys, source),
                ...(writable && settings ? { form: admission } : {}),
                ...(locked ? { locked } : {}),
              }
            : current === 'website'
              ? {
                  kind: 'website',
                  facts,
                  claims: (review.data?.claims ?? []).map((claim) => ({
                    id: claim.id,
                    label: claim.label,
                    state: claim.state,
                    reason: claim.reason,
                  })),
                  sectionErrors: pageCheck(page.draft).sectionErrors,
                  questionErrors: pageCheck(page.draft).questionErrors,
                  ...(writable && settings ? { form: page } : {}),
                  ...(locked ? { locked } : {}),
                }
              : current === 'review'
                ? {
                    kind: 'review',
                    sections: reviewSections(
                      stepTitles,
                      complete,
                      facts,
                      settings,
                    ),
                    organization: obligations(review.data?.organization),
                    families: obligations(review.data?.families),
                    acknowledgements: obligations(
                      review.data?.acknowledgements,
                    ),
                    jurisdictions: (review.data?.jurisdictions ?? []).map(
                      (item) => ({
                        value: item.jurisdictionId,
                        label: item.name,
                      }),
                    ),
                    ...(writable && settings ? { form: confirmation } : {}),
                    ...(locked ? { locked } : {}),
                  }
                : current === 'publish'
                  ? {
                      kind: 'publish',
                      actions: publishActions,
                      ...(data && !data.configured && locked ? { locked } : {}),
                    }
                  : current === 'pricing'
                    ? {
                        kind: 'pricing',
                        ...pricingOptions(options.data),
                        rules: rulesFor(fields, pricingKeys, source),
                        ...(writable && settings ? { form: pricing } : {}),
                        ...(locked ? { locked } : {}),
                      }
                    : current === 'rules'
                      ? {
                          kind: 'rules',
                          eligibilityKinds: eligibilityKindOptions(
                            options.data,
                          ),
                          verifications: verificationOptions(options.data),
                          eligibilityErrors: rulesCheck(rules.draft)
                            .eligibilityErrors,
                          rules: rulesFor(fields, rulesKeys, source),
                          ...(writable && settings ? { form: rules } : {}),
                          ...(locked ? { locked } : {}),
                        }
                      : {
                          kind: 'outcomes',
                          credentialTypes: credentialOptions(options.data),
                          unitTypes: unitOptions(options.data),
                          ...(issuers.data?.items.length
                            ? { issuers: issuerOptions(issuers.data.items) }
                            : {}),
                          credentialErrors: outcomesCheck(
                            outcomes.draft,
                            options.data,
                          ).credentialErrors,
                          rules: rulesFor(
                            fields,
                            [
                              'isCredit',
                              'isCertificate',
                              'credentialTypes',
                            ] as const,
                            source,
                          ),
                          ...(writable && settings ? { form: outcomes } : {}),
                          ...(locked ? { locked } : {}),
                        };
  const recovered = {
    audience,
    outcomes,
    rules,
    calendar,
    admission,
    website: page,
  }[current as string]?.recovered;
  return (
    <>
      <ProgramStudioView
        frameId="main-content"
        programName={data?.title}
        steps={steps(current, complete)}
        onStepChange={(id) => {
          if (builtSteps.includes(id as StepId))
            setSearch({ step: id }, { replace: true });
        }}
        state={queryView(
          configuration.error != null
            ? configuration
            : options.error != null
              ? options
              : options.data === undefined
                ? options
                : configuration,
          'Loading Program Studio.',
          'This program could not be loaded.',
        )}
        onRetry={() => {
          void configuration.refetch().catch(() => undefined);
          void options.refetch().catch(() => undefined);
        }}
        step={view}
        notice={
          recovered ? (
            <RecoveredDraftNotice onStartOver={recovered.startOver} />
          ) : null
        }
        back={{ label: 'Back to the program', href: programPath(programId) }}
      />
      {current === 'website' && writable && settings ? (
        <WritingHelp
          organizationId={organizationId}
          target={{ kind: 'program', subjectId: programId }}
          title="Help me write this page"
          notePlaceholder="Warm and direct, for adults who have been away from school"
          disabled={page.command.kind === 'pending'}
          parts={[
            {
              name: 'headline',
              label: 'Headline',
              text: page.draft.headline,
              use: (headline) =>
                page.onDraftChange({ ...page.draft, headline }),
            },
            {
              name: 'summary',
              label: 'Summary',
              text: page.draft.summary,
              use: (summary) => page.onDraftChange({ ...page.draft, summary }),
            },
            {
              name: 'highlights',
              label: 'Highlights',
              text: page.draft.highlights.join('\n'),
              use: (text) =>
                page.onDraftChange({
                  ...page.draft,
                  highlights: listDraft(text).slice(0, 6),
                }),
            },
            ...pageSections.map(({ name, heading }) => ({
              name,
              label: `Section “${heading}”`,
              text: pageSection(page.draft.sections, heading),
              use: (text: string) =>
                page.onDraftChange({
                  ...page.draft,
                  sections: withPageSection(page.draft.sections, heading, text),
                }),
            })),
          ]}
        />
      ) : null}
    </>
  );
}
