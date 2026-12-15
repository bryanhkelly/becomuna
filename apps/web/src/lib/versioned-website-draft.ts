/** Explicit operator-authored content only. No private brief, source evidence,
 * invented program detail, publication authority or executable actions. */
function bounded(value: unknown, maximum: number, label: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    [...value.trim()].length > maximum ||
    !value.isWellFormed() ||
    value.includes('\0')
  ) {
    throw new Error(label + ' must contain 1–' + maximum + ' characters.');
  }
  return value.trim();
}

export function isVersionedWebsiteTemplate(contract: Record<string, unknown>) {
  return contract['kind'] === 'becomuna-website-pack/v1';
}

export function buildVersionedBrand(values: Readonly<Record<string, unknown>>) {
  const color = (name: string) => {
    const result = bounded(values[name], 7, name);
    if (!/^#[0-9a-f]{6}$/i.test(result)) {
      throw new Error('Enter a six-digit hexadecimal ' + name + ' color.');
    }
    return result.toLowerCase();
  };
  const font = values['font'];
  if (font !== 'serif' && font !== 'sans') throw new Error('Select a font.');
  const brand = {
    primary: color('primary'),
    surface: color('surface'),
    ink: color('ink'),
    font,
  };
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const c = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const foreground of [brand.ink, brand.primary]) {
    const colors = [luminance(foreground), luminance(brand.surface)];
    if ((Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05) < 4.5) {
      throw new Error(
        'Text and primary color must contrast with the surface by at least 4.5:1.',
      );
    }
  }
  return brand;
}

export function buildVersionedWebsite(
  values: Readonly<Record<string, unknown>>,
  contract: Record<string, unknown>,
  websiteId: string,
) {
  if (!isVersionedWebsiteTemplate(contract))
    throw new Error('Select an installed versioned template.');
  const pack = contract['pack'];
  if (!pack || typeof pack !== 'object' || Array.isArray(pack))
    throw new Error('Template contract unavailable.');
  const patterns = (pack as Record<string, unknown>)['patterns'];
  if (!Array.isArray(patterns) || !patterns.includes('home'))
    throw new Error('Template does not support a home page.');
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(websiteId)) {
    throw new Error('Website reference is invalid.');
  }
  const name = bounded(values['identity'], 160, 'Institution name');
  const headline = bounded(values['headline'], 200, 'Headline');
  const summary = bounded(values['summary'], 5000, 'Introduction');
  const about = bounded(values['about'], 5000, 'About');
  const audience = bounded(values['audience'], 5000, 'Audience');
  const contact = bounded(values['contact'], 5000, 'Public contact');
  const programText = values['programs'];
  if (typeof programText !== 'string') throw new Error('Invalid program list.');
  const programs = programText
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
  if (programs.length > 30 || new Set(programs).size !== programs.length)
    throw new Error('Enter up to 30 unique planned program names.');
  if (programs.length && !patterns.includes('collection'))
    throw new Error('Template does not support a program collection.');
  const content = [
    { id: 'intro', title: headline, body: summary, items: [] },
    { id: 'about', title: 'About', body: about, items: [] },
    { id: 'audience', title: 'Who we serve', body: audience, items: [] },
    { id: 'contact', title: 'Contact', body: contact, items: [] },
  ];
  const pages = [
    {
      id: 'home',
      slug: '/',
      parent: null as string | null,
      title: name,
      pattern: 'home',
      sections: [
        { kind: 'hero', ref: 'intro' },
        { kind: 'text', ref: 'about' },
        { kind: 'text', ref: 'audience' },
        { kind: 'text', ref: 'contact' },
      ],
    },
  ];
  const navigation = ['home'];
  if (programs.length) {
    const items = programs.map((title) => ({
      title: bounded(title, 200, 'Program name'),
      body: 'Details to be confirmed.',
      page: null,
    }));
    const programContent = {
      id: 'programs',
      title: 'Planned programs',
      body: 'Program details and availability have not been confirmed.',
      items,
    };
    // The planned collection is deliberately not an enrollment or catalog claim.
    return {
      website: {
        id: 'site-' + websiteId.toLowerCase(),
        name,
        home: 'home',
        pages: [
          ...pages,
          {
            id: 'offerings',
            slug: '/programs',
            parent: 'home',
            title: 'Planned programs',
            pattern: 'collection',
            sections: [{ kind: 'collection', ref: 'programs' }],
          },
        ],
        navigation: [...navigation, 'offerings'],
      },
      content: [...content, programContent],
    };
  }
  return {
    website: {
      id: 'site-' + websiteId.toLowerCase(),
      name,
      home: 'home',
      pages,
      navigation,
    },
    content,
  };
}
