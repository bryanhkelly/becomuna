import type { WebsiteBrandDraft } from '@becomuna/brentwood/pages';
import launchStarterCopy from './launch-starter-copy.json';

/**
 * The six-step website studio's draft and the design-pack revision it saves.
 * A revision's content is exactly `{ website }` (website-templates-website/v1)
 * and its brand version holds website-templates-brand/v1 tokens, so a saved
 * draft is restored from those two alone. The pinned renderer validates both
 * when the revision is previewed or published.
 */

export const designPackKind = 'becomuna-website-pack/v2';

export function isDesignPack(contract: Record<string, unknown>) {
  return contract['kind'] === designPackKind;
}

/** A design pack's card: its display name and the principle it is built on. */
export function designChoice(template: {
  versionId: string;
  name: string;
  contract: Record<string, unknown>;
}) {
  const pack = template.contract['pack'];
  const principle =
    pack && typeof pack === 'object' && !Array.isArray(pack)
      ? (pack as Record<string, unknown>)['principle']
      : undefined;
  return {
    id: template.versionId,
    name: template.name,
    description: typeof principle === 'string' ? principle : '',
  };
}

type Palette = {
  id: string;
  label: string;
  ink: string;
  canvas: string;
  accent: string;
};

/** Each pairs text and accent with the canvas at 4.5:1 or more. */
export const studioPalettes: readonly Palette[] = [
  {
    id: 'evergreen',
    label: 'Evergreen',
    ink: '#1f2933',
    canvas: '#ffffff',
    accent: '#0b6e4f',
  },
  {
    id: 'harbor',
    label: 'Harbor',
    ink: '#102a43',
    canvas: '#f7fafc',
    accent: '#1d4ed8',
  },
  {
    id: 'ember',
    label: 'Ember',
    ink: '#2d1b14',
    canvas: '#fffaf5',
    accent: '#b4441d',
  },
  {
    id: 'grove',
    label: 'Grove',
    ink: '#1c2a1e',
    canvas: '#f6fbf4',
    accent: '#2f6b2f',
  },
  {
    id: 'plum',
    label: 'Plum',
    ink: '#2a1631',
    canvas: '#fdf8ff',
    accent: '#7a2e8e',
  },
  {
    id: 'slate',
    label: 'Slate',
    ink: '#111827',
    canvas: '#f9fafb',
    accent: '#374151',
  },
];

export const studioPaletteChoices = studioPalettes.map((palette) => ({
  id: palette.id,
  label: palette.label,
  swatches: [
    { label: 'Text', color: palette.ink },
    { label: 'Background', color: palette.canvas },
    { label: 'Accent', color: palette.accent },
  ],
}));

/** The renderer's typography roles, by the label the studio shows. */
const typography = {
  'Formal serif': 'formal-serif',
  'Neutral sans': 'neutral-sans',
  'Humanist sans': 'humanist-sans',
  'Expressive display': 'expressive-display',
  'Editorial serif': 'editorial-serif',
  'Professional sans': 'professional-sans',
} as const;
export const studioTypography = Object.keys(typography);

export const studioPages = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About us' },
  { id: 'leadership', label: 'Leadership' },
  { id: 'programs', label: 'Programs' },
  { id: 'contact', label: 'Contact' },
] as const;

export function initialStudioDraft(
  identity: string,
  designId: string,
): WebsiteBrandDraft {
  return {
    identity,
    about: '',
    contact: '',
    palette: studioPalettes[0]!.id,
    typography: studioTypography[0]!,
    faculty: '',
    templateCode: '',
    designId,
    pageOrder: studioPages.map((page) => page.id),
  };
}

const text = (value: string | undefined) => value?.trim() ?? '';
const within = (value: string | undefined, maximum: number) =>
  value === undefined || value.length <= maximum;

function pageOrder(draft: WebsiteBrandDraft): string[] {
  return [...(draft.pageOrder ?? studioPages.map((page) => page.id))];
}

/** Whether the draft can be saved as a revision. */
export function validStudioDraft(draft: WebsiteBrandDraft): boolean {
  const order = pageOrder(draft);
  return (
    order[0] === 'home' &&
    order.includes('contact') &&
    new Set(order).size === order.length &&
    order.every((id) => studioPages.some((page) => page.id === id)) &&
    !!text(draft.identity) &&
    draft.identity.length <= 200 &&
    !!text(draft.about) &&
    draft.about.length <= 4000 &&
    !!text(draft.contact) &&
    draft.contact.length <= 200 &&
    within(draft.faculty, 200) &&
    (
      [
        'heroHeadline',
        'welcomeMessage',
        'vision',
        'communityStory',
        'leadershipWelcome',
      ] as const
    ).every((key) => within(draft[key], 2000)) &&
    studioPalettes.some((palette) => palette.id === draft.palette) &&
    Object.hasOwn(typography, draft.typography) &&
    !!draft.designId
  );
}

/** The brand tokens a draft's palette and typography make. */
export function studioBrandTokens(draft: WebsiteBrandDraft, websiteId: string) {
  const palette =
    studioPalettes.find((item) => item.id === draft.palette) ??
    studioPalettes[0]!;
  return {
    format: 'website-templates-brand/v1',
    id: 'site-' + websiteId.toLowerCase() + '-brand',
    version: '1.0.0',
    typography:
      typography[draft.typography as keyof typeof typography] ?? 'formal-serif',
    colors: {
      ink: palette.ink,
      canvas: palette.canvas,
      accent: palette.accent,
    },
  };
}

type Item = {
  id: string;
  kind: 'article' | 'person';
  title: string;
  summary?: string;
  body?: string[];
};

const starterPage = (id: string) => {
  const page = launchStarterCopy.pages.find((entry) => entry.id === id);
  if (!page) throw new Error('Launch starter copy is missing page ' + id);
  return page;
};
type Page = {
  id: string;
  intent: string;
  title: string;
  description?: string;
  items: string[];
  offerings?: 'open-registration';
};

/** The revision content a draft saves: exactly `{ website }`. */
export function compileStudioWebsite(
  draft: WebsiteBrandDraft,
  websiteId: string,
) {
  const identity = text(draft.identity);
  const items: Item[] = [];
  const pages: Page[] = [];
  const article = (id: string, title: string, summary: string) => {
    items.push({
      id,
      kind: 'article',
      title,
      ...(summary ? { summary, body: [summary] } : {}),
    });
    return id;
  };
  for (const id of pageOrder(draft)) {
    if (id === 'home') {
      // Without a headline or welcome the home page has nothing to add to the
      // site's name, so it carries no card.
      const headline = text(draft.heroHeadline);
      const welcome = text(draft.welcomeMessage);
      pages.push({
        id,
        intent: starterPage('home').intent,
        title: identity,
        items:
          headline || welcome
            ? [article('welcome', headline || identity, welcome)]
            : [],
      });
    } else if (id === 'about') {
      const about = [article('about', 'About', text(draft.about))];
      if (text(draft.vision))
        about.push(article('vision', 'Our vision', text(draft.vision)));
      if (text(draft.communityStory))
        about.push(
          article(
            'community-story',
            'Community story',
            text(draft.communityStory),
          ),
        );
      pages.push({
        id,
        intent: starterPage('about').intent,
        title: starterPage('about').title ?? 'About',
        items: about,
      });
    } else if (id === 'leadership') {
      // Published once it has something to say; restoring offers it again.
      if (!text(draft.faculty) && !text(draft.leadershipWelcome)) continue;
      const leadership: string[] = [];
      if (text(draft.faculty)) {
        items.push({
          id: 'faculty',
          kind: 'person',
          title: text(draft.faculty),
        });
        leadership.push('faculty');
      }
      pages.push({
        id,
        intent: starterPage('leadership').intent,
        title: starterPage('leadership').title ?? 'Leadership',
        ...(text(draft.leadershipWelcome)
          ? { description: text(draft.leadershipWelcome) }
          : {}),
        items: leadership,
      });
    } else if (id === 'programs') {
      // The site's current programs are merged in at public delivery.
      pages.push({
        id,
        intent: starterPage('programs').intent,
        title: starterPage('programs').title ?? 'Programs',
        items: [],
        offerings: 'open-registration',
      });
    } else if (id === 'contact') {
      // Keep the contact item so an earlier saved revision still restores.
      pages.push({
        id,
        intent: starterPage('contact').intent,
        title: starterPage('contact').title ?? 'Contact',
        description: text(draft.contact),
        items: [article('contact', 'Contact', text(draft.contact))],
      });
    }
  }
  return {
    website: {
      format: 'website-templates-website/v1',
      id: 'site-' + websiteId.toLowerCase(),
      version: '1.0.0',
      name: identity,
      items,
      pages,
      nav: pages.map((page) => ({ id: page.id })),
    },
  };
}

/** The saved pages in order, with Leadership back in its usual place when it was
 * left out. It is left out while blank, and a blank page publishes nothing, so
 * text written later is never lost to an unselected page. */
function restoredPageOrder(pages: readonly Page[]): string[] {
  const order = pages.map((page) => page.id);
  if (order.includes('leadership')) return order;
  const usual: string[] = studioPages.map((page) => page.id);
  const following = usual.slice(usual.indexOf('leadership') + 1);
  const at = order.findIndex((id) => following.includes(id));
  order.splice(at < 0 ? order.length : at, 0, 'leadership');
  return order;
}

/** The draft a saved revision was made from, or null when it is not one. */
export function restoreStudioDraft(
  content: Record<string, unknown>,
  brandTokens: Record<string, unknown>,
  designId: string,
): WebsiteBrandDraft | null {
  const website = content['website'] as
    | {
        name?: unknown;
        items?: unknown;
        pages?: unknown;
      }
    | undefined;
  if (
    !website ||
    typeof website.name !== 'string' ||
    !Array.isArray(website.items) ||
    !Array.isArray(website.pages)
  ) {
    return null;
  }
  const items = new Map(
    (website.items as Item[]).map((item) => [item.id, item]),
  );
  const pages = website.pages as Page[];
  const summary = (id: string) => items.get(id)?.summary ?? '';
  const pageDescription = (id: string) => {
    const description = pages.find((page) => page.id === id)?.description;
    return typeof description === 'string' ? description : '';
  };
  const colors = (brandTokens['colors'] ?? {}) as Record<string, unknown>;
  const palette = studioPalettes.find(
    (item) =>
      item.ink === colors['ink'] &&
      item.canvas === colors['canvas'] &&
      item.accent === colors['accent'],
  );
  const role = Object.entries(typography).find(
    ([, value]) => value === brandTokens['typography'],
  );
  const headline = items.get('welcome')?.title ?? '';
  const draft: WebsiteBrandDraft = {
    identity: website.name,
    about: summary('about') || pageDescription('about'),
    contact: summary('contact') || pageDescription('contact'),
    palette: (palette ?? studioPalettes[0]!).id,
    typography: role?.[0] ?? studioTypography[0]!,
    faculty: items.get('faculty')?.title ?? '',
    templateCode: '',
    designId,
    pageOrder: restoredPageOrder(pages),
  };
  const optional = {
    heroHeadline: headline === website.name ? '' : headline,
    welcomeMessage: summary('welcome'),
    vision: summary('vision'),
    communityStory: summary('community-story'),
    leadershipWelcome: summary('leadership') || pageDescription('leadership'),
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value) draft[key as keyof typeof optional] = value;
  }
  return draft;
}

/** Placeholder copy a wireframe shows where the draft has none yet. */
const wireframeCopy = {
  identity: 'Your organization',
  heroHeadline: 'A headline about what learners find here',
  welcomeMessage: 'A short welcome that says who the site serves.',
  about: 'Who you are, the community you serve and how learning happens.',
  vision: 'Where your learning community is going.',
  communityStory: 'A story from your community.',
  leadershipWelcome: 'A welcome from the people who lead the site.',
  faculty: 'Site leader',
  contact: 'How to reach you',
} as const;

/** Grayscale brand tokens: a wireframe shows structure, not the brand. */
export const wireframeBrandTokens = {
  format: 'website-templates-brand/v1',
  id: 'studio-wireframe',
  version: '1.0.0',
  typography: 'neutral-sans',
  colors: { ink: '#1f1f1f', canvas: '#ffffff', accent: '#595959' },
} as const;

/**
 * Show one page first. The renderer opens a document on the page whose id is
 * `home`, so the chosen page and the home page trade ids, with the
 * navigation following them.
 */
export function focusStudioPage(
  content: ReturnType<typeof compileStudioWebsite>,
  pageId: string,
) {
  const { website } = content;
  if (pageId === 'home' || !website.pages.some((page) => page.id === pageId))
    return content;
  const swap = (id: string) =>
    id === pageId ? 'home' : id === 'home' ? pageId : id;
  return {
    website: {
      ...website,
      pages: website.pages.map((page) => ({ ...page, id: swap(page.id) })),
      nav: website.nav.map((entry) => ({ id: swap(entry.id) })),
    },
  };
}

/**
 * A design's wireframe of one page: the draft's pages and copy, with
 * placeholders where it has none, in grayscale.
 */
export function studioWireframe(draft: WebsiteBrandDraft, pageId: string) {
  const filled: WebsiteBrandDraft = { ...draft };
  for (const [key, placeholder] of Object.entries(wireframeCopy)) {
    const field = key as keyof typeof wireframeCopy;
    if (!text(filled[field])) filled[field] = placeholder;
  }
  return {
    brandTokens: wireframeBrandTokens,
    content: focusStudioPage(compileStudioWebsite(filled, 'wireframe'), pageId),
  };
}

/** The unsaved draft as it would be saved, for the studio's live preview. */
export function studioDraftPreview(
  draft: WebsiteBrandDraft,
  websiteId: string,
) {
  const id = websiteId || 'draft';
  return {
    brandTokens: studioBrandTokens(draft, id),
    content: compileStudioWebsite(draft, id),
  };
}

type BriefField = { state: string; value?: unknown };

/**
 * The Site Story the studio may suggest: the site's own story from Launch
 * Studio (0181), or, when none is saved, the website brief's community
 * story. Offered only while the site's recorded consent permits reuse
 * (0179); applying it is still the editor's explicit choice.
 */
export function siteStorySuggestion(
  siteStory: string,
  brief: { fields: Record<string, BriefField> } | null | undefined,
  consentGranted: boolean,
) {
  if (!consentGranted) return '';
  const field = brief?.fields['community.story'];
  const fromBrief =
    field?.state === 'known' && typeof field.value === 'string'
      ? field.value
      : '';
  return (siteStory.trim() || fromBrief.trim()).slice(0, 2000);
}
