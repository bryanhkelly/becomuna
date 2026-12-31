import { momentOfInput } from '../lib/calendar-time.js';
import {
  WebsiteBrandPage as WebsiteBrandView,
  type AdministrationFormState,
  type WebsiteBrandPreview,
  type WebsiteBrandDraft,
  type WebsiteBrandStudioAuthoring,
  type WebsiteBrandVersionDraft,
  type WebsiteBrandWebsite,
  type WebsiteBrandWorkspace,
  type WebsiteRevisionDraft,
} from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { referenceEntry } from '../components/form-pickers.js';
import { documentPicker } from '../components/document-choice.js';
import { choicePicker } from '../components/record-choice.js';
import { WebsiteContent } from '../components/website-content.js';
import { WebsiteDraftRendering } from '../components/website-draft-rendering.js';
import { WebsiteQuestionForm } from '../components/website-question-form.js';
import { WritingHelp } from '../components/writing-help.js';
import { WebsiteFileForm } from '../components/website-file-form.js';
import { saveWebsiteRevision } from '../lib/save-website-revision.js';
import { beyondStudio } from '../lib/website-file.js';
import { useSavedSiteStory, useSiteStoryConsent } from '../lib/site-story.js';
import {
  VersionedBrandForm,
  VersionedWebsiteDraftForm,
  type VersionedTemplateOption,
} from '../components/versioned-website-authoring.js';
import { isVersionedWebsiteTemplate } from '../lib/versioned-website-draft.js';
import {
  ReleasedContributorPicker,
  websiteContributorReferences,
} from '../components/released-contributor-picker.js';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { formatDateTime } from '../lib/format.js';
import { listedChoices, websiteVersionChoices } from '../lib/listed-choices.js';
import { domainFacts, websiteAddressFact } from '../lib/public-website.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { launchReturnHref } from '../lib/launch-setup.js';
import {
  compileStudioWebsite,
  designChoice,
  initialStudioDraft,
  isDesignPack,
  restoreStudioDraft,
  siteStorySuggestion,
  studioBrandTokens,
  studioDraftPreview,
  studioPages,
  studioPaletteChoices,
  studioPalettes,
  studioTypography,
  studioWireframe,
  validStudioDraft,
} from '../lib/website-studio.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

function textList(value: string): string[] {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** The words of a website a draft can be asked for. The leader's welcome is
 * theirs to write, so it is not one of them. */
const websiteWords = [
  { name: 'heroHeadline', label: 'Homepage headline' },
  { name: 'welcomeMessage', label: 'Welcome message' },
  { name: 'about', label: 'About' },
  { name: 'vision', label: 'Our vision' },
  { name: 'communityStory', label: 'Community story' },
] as const;

/** State that starts over whenever `key` changes, as a keyed child remounts. */
function useKeyedState<T>(key: string, initial: T) {
  const [state, setState] = useState({ key, value: initial });
  const current = state.key === key ? state.value : initial;
  if (state.key !== key) setState({ key, value: initial });
  return [current, (value: T) => setState({ key, value })] as const;
}

export function WebsiteBrandPage() {
  const { organizationId = '', operationId = '', siteId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <WebsiteBrand
      key={`${scopeKey}:${organizationId}:${operationId}:${siteId}`}
      scope={{ organizationId, operationId, siteId }}
    />
  );
}

function WebsiteBrand({ scope }: { scope: SiteScope }) {
  const { client, scopeKey } = useScopedSdk();
  const [searchParams] = useSearchParams();
  const launchId = searchParams.get('launchId') ?? '';
  const returnToLaunchHref = launchReturnHref(searchParams);
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const launchStreamPath =
    '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}' as const;
  const websiteBrief = useSdkQuery(
    `${scopeKey}:website-brief:${launchId || 'none'}`,
    async (signal) => {
      if (!launchId) return null;
      return unwrap(
        await client.GET(launchStreamPath, {
          headers,
          signal,
          params: {
            path: { ...scope, launchId, workstream: 'website_brand' },
          },
        }),
      );
    },
  );
  const [websiteId, setWebsiteId] = useState('');
  const [brandVersionId, setBrandVersionId] = useState('');
  const [versionedBrandId, setVersionedBrandId] = useState('');
  const templates = useSdkQuery(
    `${scopeKey}:website-brand:templates`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/website-templates', { headers, signal }),
      ),
  );

  const available = templates.data ?? [];
  const versionedTemplates = available
    .filter((template) => isVersionedWebsiteTemplate(template.contract))
    .map((template) => ({
      value: template.versionId,
      label: template.name,
      contract: template.contract,
    }));

  // A website created here is a new key, so the list always includes it.
  const siteWebsites = useSdkQuery(
    `${scopeKey}:site-website-choices:${websiteId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
              {
                headers,
                signal,
                params: {
                  path: scope,
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 5, signal },
      ),
  );

  const brandForm = useAdministrationForm<WebsiteBrandVersionDraft>({
    initial: {
      name: '',
      primary: '',
      secondary: '',
      heading: 'system-ui',
      body: 'system-ui',
      parent: '',
    },
    validate: (draft) =>
      formErrors<WebsiteBrandVersionDraft>({
        name: requiredError(draft.name),
        primary: requiredError(draft.primary),
        secondary: requiredError(draft.secondary),
        heading: requiredError(draft.heading),
        body: requiredError(draft.body),
        parent: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      const primary = draft.primary.trim();
      const secondary = draft.secondary.trim();
      if (
        ![primary, secondary].every((color) => /^#[0-9a-f]{6}$/i.test(color))
      ) {
        throw new Error('Enter six-digit hexadecimal brand colors.');
      }
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
          {
            headers,
            params: { path: scope },
            body: {
              name: draft.name.trim(),
              tokens: {
                colors: { primary, secondary },
                typography: {
                  heading: draft.heading.trim(),
                  body: draft.body.trim(),
                },
              },
              parentVersionId: draft.parent.trim() || null,
              idempotencyKey,
            },
          },
        ),
      );
      setBrandVersionId(record.versionId);
      return record;
    },
  });
  const createWebsiteForm = useAdministrationForm({
    initial: { name: '' },
    validate: (draft) =>
      formErrors<{ name: string }>({ name: requiredError(draft.name) }),
    submit: async (draft, idempotencyKey) => {
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
          {
            headers,
            params: { path: scope },
            body: { name: draft.name.trim(), idempotencyKey },
          },
        ),
      );
      setWebsiteId(record.id);
      return record;
    },
  });
  const openWebsiteForm = useAdministrationForm({
    initial: { websiteId: '' },
    validate: (draft) =>
      formErrors<{ websiteId: string }>({
        websiteId: requiredError(draft.websiteId),
      }),
    submit: async (draft) => {
      const id = draft.websiteId.trim();
      const result = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
          {
            headers,
            params: {
              path: { ...scope, websiteId: id },
              query: { limit: 1 },
            },
          },
        ),
      );
      setWebsiteId(id);
      return { websiteId: id, publicationRead: result.items.length };
    },
  });

  const designs = available
    .filter((template) => isDesignPack(template.contract))
    .map(designChoice);
  const navigate = useNavigate();
  const studio = useWebsiteStudio({
    scope,
    designs,
    brief: websiteBrief.data,
    websiteId,
    onWebsite: setWebsiteId,
    ...(returnToLaunchHref
      ? { onReturn: () => void navigate(returnToLaunchHref) }
      : {}),
  });
  const activeWebsiteId = designs.length ? studio.websiteId : websiteId;
  // A complete website comes from its file, and stays with it: the studio
  // edits only the pages it writes.
  const fromFile =
    designs.length > 0 &&
    (searchParams.get('source') === 'file' || studio.beyondStudio);
  const launchPath = `/organizations/${scope.organizationId}/sites/${scope.siteId}/launch`;

  const { published, ...website } = useWebsiteRevision({
    scope,
    launchId,
    websiteId: activeWebsiteId,
    websiteName:
      siteWebsites.data?.items.find((item) => item.id === activeWebsiteId)
        ?.name ?? 'This website',
    savedRevisionId: designs.length ? studio.savedRevisionId : '',
    brandVersionId,
    versionedBrandId,
    briefRevision: websiteBrief.data?.briefRevision ?? 0,
    briefGenerationReady: websiteBrief.data?.generation?.ready ?? false,
    versionedTemplates: designs.length ? [] : versionedTemplates,
    templates: available
      .filter(
        (template) =>
          !designs.length &&
          !isVersionedWebsiteTemplate(template.contract) &&
          !isDesignPack(template.contract),
      )
      .map((template) => ({
        value: template.versionId,
        label: template.name,
      })),
  });

  const workspace: WebsiteBrandWorkspace = {
    ...(designs.length && !fromFile ? { studio: studio.authoring } : {}),
    links: {
      siteLaunchHref: launchPath,
      ...(launchId
        ? {
            launchHref: `/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/launches/${launchId}`,
          }
        : fromFile
          ? { launchHref: launchPath }
          : {}),
      templatesHref: '/website-templates',
    },
    ...(fromFile
      ? {
          versionedBrandForm: (
            <WebsiteFileForm
              scope={scope}
              designs={designs}
              {...studio.file}
              onSaved={setWebsiteId}
            />
          ),
        }
      : {
          brandForm: {
            ...brandForm,
            controls: {
              parent: choicePicker(
                brandForm,
                'parent',
                scope.organizationId,
                'brand_version',
                // A new version belongs to the brand it is based on.
                { fill: (version) => ({ name: version.label }) },
              ),
            },
          },
          createWebsiteForm,
          openWebsiteForm: {
            ...openWebsiteForm,
            choices: {
              websiteId: listedChoices(siteWebsites, ({ items }) =>
                items.map((item) => ({
                  value: item.id,
                  label: item.name,
                  description: item.publishedRevision
                    ? 'Published'
                    : 'Not published',
                })),
              ),
            },
          },
        }),
    ...(!fromFile && versionedTemplates.length
      ? {
          versionedBrandForm: (
            <VersionedBrandForm scope={scope} onCreated={setVersionedBrandId} />
          ),
        }
      : {}),
    ...(activeWebsiteId ? { website } : {}),
    templates: queryView(templates, 'Loading templates.'),
    templateCount: templates.data?.length ?? 0,
    onRetryTemplates: () => void templates.refetch(),
  };
  return (
    <>
      <WebsiteBrandView
        frameId="main-content"
        workspace={workspace}
        {...(returnToLaunchHref ? { returnToLaunchHref } : {})}
      />
      {workspace.studio ? (
        <WritingHelp
          organizationId={scope.organizationId}
          target={{
            kind: 'website',
            subjectId: scope.siteId,
            operationId: scope.operationId,
          }}
          title="Help me write the website"
          notePlaceholder="A small church-based learning site for adults, friendly and plain"
          parts={websiteWords.map(({ name, label }) => ({
            name,
            label,
            text: studio.authoring.draft[name] ?? '',
            use: (text) =>
              studio.authoring.onDraftChange({
                ...studio.authoring.draft,
                [name]: text,
              }),
          }))}
        />
      ) : null}
      {activeWebsiteId ? (
        <WebsiteQuestionForm
          key={activeWebsiteId}
          scope={scope}
          websiteId={activeWebsiteId}
          published={published}
        />
      ) : null}
    </>
  );
}

/**
 * One website's revision, review, publication and distribution commands.
 * Everything here starts over when the website changes; drafts that start
 * from the latest revision or Go Link start over when that changes.
 */
function useWebsiteRevision({
  scope,
  launchId,
  websiteId,
  websiteName,
  savedRevisionId,
  brandVersionId,
  versionedBrandId,
  briefRevision,
  briefGenerationReady,
  versionedTemplates,
  templates,
}: {
  scope: SiteScope;
  launchId: string;
  websiteId: string;
  websiteName: string;
  /** The latest saved revision, which the review and publication forms start from. */
  savedRevisionId: string;
  brandVersionId: string;
  versionedBrandId: string;
  briefRevision: number;
  briefGenerationReady: boolean;
  versionedTemplates: VersionedTemplateOption[];
  templates: { value: string; label: string }[];
}): WebsiteBrandWebsite & {
  /** Whether visitors can open it now; undefined until that is known. */
  published: boolean | undefined;
} {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const [revisionId, setRevisionId] = useKeyedState(
    `${websiteId}:${savedRevisionId}`,
    savedRevisionId,
  );
  const publications = useSdkQuery(
    `${scopeKey}:website:${websiteId}:publications`,
    async (signal) =>
      websiteId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
              { headers, signal, params: { path, query: { limit: 50 } } },
            ),
          )
        : null,
  );

  // A revision saved here is a new key, so the list always includes it.
  const revisions = useSdkQuery(
    `${scopeKey}:website:${websiteId}:revision-choices:${revisionId}`,
    async (signal) =>
      websiteId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
                  {
                    headers,
                    signal,
                    params: {
                      path,
                      query: { limit: 50, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: 4, signal },
          )
        : { items: [], complete: true, nextCursor: null },
  );
  const versions = (accepted?: readonly string[]) =>
    listedChoices(revisions, ({ items }) =>
      websiteVersionChoices(items, accepted),
    );

  const revisionForm = useAdministrationForm<WebsiteRevisionDraft>({
    initial: {
      templateVersionId: '',
      brandVersionId,
      identity: '',
      about: '',
      programs: '',
      audiences: '',
      featuredProfileSelections: [],
      contact: '',
      actions: '',
    },
    draftKey: `${websiteId}:${brandVersionId}`,
    validate: (draft) =>
      formErrors<WebsiteRevisionDraft>({
        templateVersionId: choiceError(
          draft.templateVersionId,
          templates,
          true,
        ),
        brandVersionId: requiredError(draft.brandVersionId),
        identity: requiredError(draft.identity),
        about: requiredError(draft.about),
        programs: undefined,
        audiences: undefined,
        featuredProfileSelections: undefined,
        contact: requiredError(draft.contact),
        actions: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      const actions = textList(draft.actions);
      if (actions.some((action) => !/^\/(?!\/)[^\\]*$/.test(action))) {
        throw new Error('Action paths must be local website paths.');
      }
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
          {
            headers,
            params: { path },
            body: {
              templateVersionId: draft.templateVersionId,
              brandVersionId: draft.brandVersionId.trim(),
              content: {
                identity: draft.identity,
                about: draft.about,
                programs: textList(draft.programs),
                audiences: textList(draft.audiences),
                featuredProfileSelections: websiteContributorReferences(
                  draft.featuredProfileSelections,
                ),
                contact: draft.contact,
                actions,
              },
              idempotencyKey,
            },
          },
        ),
      );
      setRevisionId(record.id);
      return record;
    },
  });

  const approveForm = useAdministrationForm({
    initial: { revisionId, evidenceId: '', confirmed: false },
    draftKey: `${websiteId}:${revisionId}`,
    validate: (draft) =>
      formErrors<{
        revisionId: string;
        evidenceId: string;
        confirmed: boolean;
      }>({
        revisionId: requiredError(draft.revisionId),
        evidenceId: undefined,
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) throw new Error('Confirm review first.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
          {
            headers,
            params: { path: { ...path, revisionId: draft.revisionId.trim() } },
            body: {
              evidenceId: draft.evidenceId.trim() || null,
              idempotencyKey,
            },
          },
        ),
      );
    },
    refresh: [revisions.refetch],
  });
  const address = useSdkQuery(
    `${scopeKey}:website:${websiteId}:address`,
    async (signal) =>
      websiteId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/address',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const publicAddress = websiteAddressFact(
    address.data,
    window.location.origin,
  );
  const publishForm = useAdministrationForm({
    initial: { revisionId, confirmed: false },
    draftKey: `${websiteId}:${revisionId}`,
    validate: (draft) =>
      formErrors<{ revisionId: string; confirmed: boolean }>({
        revisionId: requiredError(draft.revisionId),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) throw new Error('Confirm publication first.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
          {
            headers,
            params: { path: { ...path, revisionId: draft.revisionId.trim() } },
            body: { idempotencyKey },
          },
        ),
      );
    },
    refresh: [publications.refetch, address.refetch, revisions.refetch],
  });
  const withdrawForm = useAdministrationForm({
    initial: { confirmed: false },
    draftKey: websiteId,
    validate: () => ({}),
    submit: async (draft) => {
      if (!draft.confirmed) throw new Error('Confirm withdrawal first.');
      return unwrap(
        await client.DELETE(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publication',
          { headers, params: { path } },
        ),
      );
    },
    refresh: [publications.refetch, address.refetch, revisions.refetch],
  });

  const preview = useWebsitePreview(scope, websiteId, revisionId);
  const distribution = useWebsiteDistribution(
    scope,
    websiteId,
    address.data?.siteAddress ?? null,
  );

  const pending = revisionForm.command?.kind === 'pending';
  return {
    name: websiteName,
    ...(templates.length
      ? {
          revisionForm: {
            ...revisionForm,
            templates,
            controls: {
              brandVersionId: choicePicker(
                revisionForm,
                'brandVersionId',
                scope.organizationId,
                'brand_version',
                { required: true },
              ),
              featuredProfileSelections: (
                <ReleasedContributorPicker
                  id=""
                  scope={path}
                  value={revisionForm.draft.featuredProfileSelections}
                  onChange={(value) =>
                    revisionForm.onDraftChange({
                      ...revisionForm.draft,
                      featuredProfileSelections: value,
                    })
                  }
                  disabled={pending}
                />
              ),
            },
          },
        }
      : {}),
    ...(versionedTemplates.length && launchId && briefRevision > 0
      ? {
          versionedDraftForm: (
            <VersionedWebsiteDraftForm
              launch={{ ...scope, launchId }}
              scope={scope}
              websiteId={websiteId}
              brandVersionId={versionedBrandId}
              briefRevision={briefRevision}
              generationReady={briefGenerationReady}
              templates={versionedTemplates}
              onCreated={setRevisionId}
            />
          ),
        }
      : versionedTemplates.length
        ? { versionedDraftNeedsLaunch: true }
        : {}),
    preview: {
      ...preview,
      form: { ...preview.form, choices: { revisionId: versions() } },
    },
    approveForm: {
      ...approveForm,
      choices: { revisionId: versions(['draft', 'approved']) },
      controls: {
        evidenceId: documentPicker(
          approveForm,
          'evidenceId',
          scope.organizationId,
          { addTo: scope.operationId },
        ),
      },
    },
    publishForm: {
      ...publishForm,
      choices: { revisionId: versions(['approved']) },
      ...(publicAddress
        ? {
            receipt: [
              {
                label: 'Web address',
                value: publicAddress.href ? (
                  <a
                    href={publicAddress.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {publicAddress.text}
                  </a>
                ) : (
                  publicAddress.text
                ),
              },
            ],
          }
        : {}),
    },
    ...distribution,
    published: publications.data?.items.some((item) => !item.withdrawnAt),
    publications: queryView(publications, 'Loading publications.'),
    publicationItems: (publications.data?.items ?? []).map((item) => ({
      id: item.id,
      revision: String(item.revision),
      state: item.withdrawnAt
        ? 'Withdrawn'
        : publicAddress
          ? `Published. ${publicAddress.text}`
          : 'Published',
      published: formatDateTime(item.publishedAt),
    })),
    publicationsIncomplete: !!publications.data?.nextCursor,
    onRetryPublications: () => void publications.refetch(),
    withdrawForm,
  };
}

type DesignChoice = ReturnType<typeof designChoice>;

/**
 * The six-step studio over the site's latest website: its latest revision
 * reopens as the draft, and saving creates the website on first save, a brand
 * version when the palette or typography changed, then a revision whose
 * content is the compiled website for the chosen design pack.
 */
function useWebsiteStudio({
  scope,
  designs,
  brief,
  websiteId: createdWebsiteId,
  onWebsite,
  onReturn,
}: {
  scope: SiteScope;
  designs: DesignChoice[];
  /** Launch Studio's website brief, when the page was opened from a launch. */
  brief: Parameters<typeof siteStorySuggestion>[1];
  websiteId: string;
  onWebsite: (websiteId: string) => void;
  onReturn?: () => void;
}): {
  websiteId: string;
  savedRevisionId: string;
  authoring: WebsiteBrandStudioAuthoring;
  /** The saved website holds more than the studio can edit. */
  beyondStudio: boolean;
  file: Pick<
    Parameters<typeof WebsiteFileForm>[0],
    'websiteId' | 'websiteName' | 'latest' | 'refresh'
  >;
} {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const enabled = designs.length > 0;
  const websites = useSdkQuery(
    `${scopeKey}:site-websites:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
              {
                headers,
                signal,
                params: { path: scope, query: { limit: 50 } },
              },
            ),
          )
        : null,
  );
  const latestWebsite = [...(websites.data?.items ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )[0];
  const websiteId = createdWebsiteId || latestWebsite?.id || '';
  const revisions = useSdkQuery(
    `${scopeKey}:website:${websiteId}:revisions`,
    async (signal) =>
      websiteId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
              {
                headers,
                signal,
                params: {
                  path: { ...scope, websiteId },
                  query: { limit: 20 },
                },
              },
            ),
          )
        : null,
  );
  const latest = revisions.data?.items[0];
  const saved =
    latest && designs.some((design) => design.id === latest.templateVersionId)
      ? restoreStudioDraft(
          latest.content,
          latest.brandTokens,
          latest.templateVersionId,
        )
      : null;
  const baseline =
    saved ??
    initialStudioDraft(latestWebsite?.name ?? '', designs[0]?.id ?? '');
  const [draft, setDraft] = useKeyedState<WebsiteBrandDraft>(
    `${websiteId}:${latest?.id ?? 'new'}:${designs[0]?.id ?? ''}`,
    baseline,
  );
  const changed = JSON.stringify(draft) !== JSON.stringify(baseline);
  const consent = useSiteStoryConsent(scope, enabled);
  const savedStory = useSavedSiteStory(scope, enabled);
  const consentGranted = consent.granted;
  const siteStory = siteStorySuggestion(
    savedStory.saved,
    brief,
    consentGranted,
  );
  const save = useSdkMutation<{ websiteId: string; revisionId: string }>();

  const onSave = () =>
    void save.execute(
      (idempotencyKey) =>
        saveWebsiteRevision(
          client,
          scope,
          {
            websiteId,
            // The brand is named after the website, which keeps its name, so a
            // later save continues the same brand even when the identity
            // changes.
            websiteName: latestWebsite?.name ?? draft.identity.trim(),
            templateVersionId: draft.designId,
            brand: (id) => studioBrandTokens(draft, id),
            content: (id) => compileStudioWebsite(draft, id),
            latest,
          },
          idempotencyKey,
        ),
      {
        intent: JSON.stringify([websiteId, draft]),
        onAccepted: (result) => onWebsite(result.websiteId),
        refresh: [websites.refetch, revisions.refetch],
      },
    );

  return {
    websiteId,
    savedRevisionId: latest?.id ?? '',
    beyondStudio: !!latest && beyondStudio(latest),
    file: {
      websiteId,
      websiteName: latestWebsite?.name ?? '',
      latest,
      refresh: [websites.refetch, revisions.refetch],
    },
    authoring: {
      draft,
      onDraftChange: setDraft,
      designs,
      palettes: studioPalettes.map((palette) => palette.id),
      paletteChoices: studioPaletteChoices,
      typographyOptions: studioTypography,
      pageChoices: [...studioPages],
      faculty: '',
      // Cards stay plain: one rendering per design would be eleven requests.
      renderWireframe: (designId, page, viewport, thumbnail) =>
        thumbnail || !designId ? null : (
          <WebsiteDraftRendering
            scope={scope}
            templateVersionId={designId}
            viewport={viewport}
            {...studioWireframe(draft, page)}
          />
        ),
      ...(validStudioDraft(draft)
        ? {
            draftPreview: (
              <WebsiteDraftRendering
                scope={scope}
                templateVersionId={draft.designId}
                {...studioDraftPreview(draft, websiteId)}
              />
            ),
          }
        : {}),
      siteStoryConsent: consentGranted,
      ...(consent.loaded
        ? {
            onSiteStoryConsentChange: consent.onChange,
            siteStoryConsentState: consent.state,
          }
        : {}),
      ...(siteStory
        ? {
            siteStorySuggestion: siteStory,
            onApplySiteStory: () =>
              setDraft({ ...draft, communityStory: siteStory }),
          }
        : {}),
      canSave: changed && validStudioDraft(draft),
      draftChanged: changed,
      onSave,
      ...(onReturn ? { onReturn } : {}),
      save: commandState(save, 'Website revision saved.'),
    },
  };
}

type PreviewGrant = {
  id: string;
  token: string;
  expiresAt: string;
};

type PreviewRead = {
  content: Record<string, unknown>;
  brandTokens: Record<string, unknown>;
  templateContract: Record<string, unknown>;
  media: { purpose: string; url: string; contentType: string }[];
};

/** A private preview grant for one revision, held only in memory. */
function useWebsitePreview(
  scope: SiteScope,
  websiteId: string,
  revisionId: string,
): Omit<WebsiteBrandPreview, 'form'> & {
  form: AdministrationFormState<{ revisionId: string; expiresAt: string }>;
} {
  const { context, client } = useApiContext();
  const publicClient = useMemo(
    () => createApi({ ...context, accessToken: '' }),
    [context],
  );
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const key = `${websiteId}:${revisionId}`;
  const keyRef = useRef(key);
  keyRef.current = key;
  const [grant, setGrant] = useKeyedState<PreviewGrant | undefined>(
    key,
    undefined,
  );
  const [read, setRead] = useKeyedState<{
    loading: boolean;
    error?: string;
    preview?: PreviewRead;
  }>(key, { loading: false });

  async function readPreview(current: PreviewGrant) {
    const owner = key;
    setRead({ loading: true });
    try {
      const record = unwrap(
        await publicClient.GET('/api/v1/public/website-preview', {
          headers: { 'x-becomuna-preview-token': current.token },
          cache: 'no-store',
        }),
      );
      if (keyRef.current === owner)
        setRead({ loading: false, preview: record });
    } catch (caught) {
      if (keyRef.current === owner)
        setRead({
          loading: false,
          error:
            caught instanceof Error ? caught.message : 'Preview unavailable.',
        });
    }
  }

  const form = useAdministrationForm({
    initial: { revisionId, expiresAt: '' },
    draftKey: key,
    validate: (draft) =>
      formErrors<{ revisionId: string; expiresAt: string }>({
        revisionId: requiredError(draft.revisionId),
        expiresAt: requiredError(draft.expiresAt),
      }),
    submit: async (draft, idempotencyKey) => {
      const expiration = momentOfInput(draft.expiresAt);
      if (!expiration || expiration.getTime() <= Date.now()) {
        throw new Error('Choose a future expiration.');
      }
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
          {
            headers,
            params: { path: { ...path, revisionId: draft.revisionId.trim() } },
            body: { expiresAt: expiration.toISOString(), idempotencyKey },
          },
        ),
      );
      setGrant(record);
      await readPreview(record);
      return { grantId: record.id, expiresAt: record.expiresAt };
    },
  });

  const revocation = useSdkMutation<unknown>();
  const revoke = () => {
    if (!grant || read.loading || revocation.pending) return;
    setRead({ loading: false });
    void revocation.execute(
      async () =>
        unwrap(
          await client.DELETE(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/preview-grants/{grantId}',
            { headers, params: { path: { ...path, grantId: grant.id } } },
          ),
        ),
      { intent: grant.id, onAccepted: () => setGrant(undefined) },
    );
  };

  return {
    form,
    granted: !!grant,
    onRefresh: () => {
      if (grant && !read.loading) void readPreview(grant);
    },
    onRevoke: revoke,
    revocation: commandState(
      revocation,
      'Preview grant revoked.',
      'Revocation failed.',
    ),
    state: read.loading
      ? { kind: 'loading', message: 'Checking preview authorization.' }
      : read.error
        ? { kind: 'error', message: read.error }
        : { kind: 'ready' },
    ...(read.preview ? { content: <WebsiteContent {...read.preview} /> } : {}),
  };
}

/** Domain requests and the website's managed Go Links. */
function useWebsiteDistribution(
  scope: SiteScope,
  websiteId: string,
  siteAddress: string | null,
): Pick<
  WebsiteBrandWebsite,
  'domainForm' | 'goLinkForm' | 'createdGoLinkHref' | 'revokeGoLinkForm'
> {
  const { client } = useApiContext();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const [link, setLink] = useKeyedState(websiteId, { id: '', code: '' });

  const domains = useSdkQuery(
    `${scope.organizationId}:${scope.operationId}:${scope.siteId}:website:${websiteId}:domains`,
    async (signal) =>
      websiteId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const [checked, setChecked] = useKeyedState<{
    hostname: string;
    state: string;
    connection: string;
  } | null>(websiteId, null);
  const domainForm = useAdministrationForm({
    // The default address is given, not asked for.
    initial: {
      hostname:
        domains.data?.items.find((item) => item.hostname !== siteAddress)
          ?.hostname ?? '',
    },
    draftKey: websiteId,
    accepted: 'Domain checked.',
    validate: (draft) =>
      formErrors<{ hostname: string }>({
        hostname: requiredError(draft.hostname),
      }),
    submit: async (draft, idempotencyKey) => {
      const domain = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
          {
            headers,
            params: { path },
            body: {
              hostname: draft.hostname.trim().toLowerCase(),
              idempotencyKey,
            },
          },
        ),
      );
      setChecked(domain);
      return domain;
    },
    refresh: [domains.refetch],
  });
  // The saved state, with the last check's answer where it says more.
  const domainReceipt = (domains.data?.items ?? []).flatMap((item) =>
    domainFacts(
      checked?.hostname === item.hostname ? checked : item,
      domains.data?.target ?? null,
    ),
  );
  const goLinkForm = useAdministrationForm({
    initial: { code: '', destination: '', expiresAt: '' },
    draftKey: websiteId,
    validate: (draft) =>
      formErrors<{ code: string; destination: string; expiresAt: string }>({
        code: requiredError(draft.code),
        destination: requiredError(draft.destination),
        expiresAt: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      const code = draft.code.trim();
      const destination = draft.destination.trim();
      const expiration = momentOfInput(draft.expiresAt);
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(code)) {
        throw new Error('Use a 6–80 character link code.');
      }
      if (!/^\/(learn|apply|events)\/[A-Za-z0-9/_-]+$/.test(destination)) {
        throw new Error('Use a local learning, application, or event path.');
      }
      if (
        draft.expiresAt &&
        (!expiration || expiration.getTime() <= Date.now())
      ) {
        throw new Error('Choose a future expiration.');
      }
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
          {
            headers,
            params: { path },
            body: {
              code,
              destination,
              expiresAt: expiration?.toISOString() ?? null,
              idempotencyKey,
            },
          },
        ),
      );
      setLink({ id: record.id, code: record.code });
      return record;
    },
  });
  const revokeGoLinkForm = useAdministrationForm({
    initial: { linkId: link.id, confirmed: false },
    draftKey: `${websiteId}:${link.id}`,
    validate: (draft) =>
      formErrors<{ linkId: string; confirmed: boolean }>({
        linkId: requiredError(draft.linkId),
        confirmed: undefined,
      }),
    submit: async (draft) => {
      if (!draft.confirmed) throw new Error('Confirm revocation first.');
      return unwrap(
        await client.DELETE(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links/{linkId}',
          {
            headers,
            params: { path: { ...path, linkId: draft.linkId.trim() } },
          },
        ),
      );
    },
  });
  return {
    domainForm: {
      ...domainForm,
      ...(domainReceipt.length ? { receipt: domainReceipt } : {}),
    },
    goLinkForm,
    ...(link.code ? { createdGoLinkHref: `/go/${link.code}` } : {}),
    revokeGoLinkForm: {
      ...revokeGoLinkForm,
      // No read lists a website's own Go Links, so an earlier one is typed in.
      ...(link.id
        ? {
            choices: {
              linkId: [{ value: link.id, label: `/go/${link.code}` }],
            },
          }
        : {
            controls: {
              linkId: referenceEntry(
                revokeGoLinkForm,
                'linkId',
                'Go Link reference',
              ),
            },
          }),
    },
  };
}
