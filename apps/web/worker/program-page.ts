import { namedResourceSegment, parseResourceSegment } from '@becomuna/sdk';

/**
 * What search engines and link previews read about a program's public page.
 * They read the file the server sends, before any script runs, so the program's
 * name and summary are written into it here. The page itself is the web app's.
 */
interface PublicProgram {
  programId: string;
  title: string;
  organizationName: string;
  offerings: {
    organizationName: string;
    siteNames: string[];
    startsAt: string | null;
    endsAt: string | null;
  }[];
  settings: {
    page: { headline?: string | null; summary?: string | null } | null;
    calendar: { deliveryMode?: string | null } | null;
    pricing: {
      priceModel?: string | null;
      amount?: string | number | null;
      currency?: string | null;
    } | null;
  };
}

/** Longer than this, the page opens without the added description. */
const patience = 2_500;

export function programOfPath(pathname: string): string | null {
  const segment = /^\/public\/programs\/([A-Za-z0-9_-]{1,300})$/.exec(
    pathname,
  )?.[1];
  return segment ? (parseResourceSegment(segment)?.id ?? null) : null;
}

const htmlText = (value: string) =>
  value.replace(
    /[<>&'"]/g,
    (character) => `&#${String(character.charCodeAt(0))};`,
  );

const modes: Record<string, string> = {
  onsite: 'Onsite',
  online_live: 'Online',
  self_paced: 'Online',
  blended: 'Blended',
};

/** The program as schema.org describes a course, with only what is known. */
export function courseData(program: PublicProgram, url: string): object {
  const { page, calendar, pricing } = program.settings;
  const mode = modes[calendar?.deliveryMode ?? ''];
  const price =
    pricing?.priceModel === 'free'
      ? { category: 'Free', price: 0 }
      : pricing?.amount && pricing.currency
        ? {
            category: 'Paid',
            price: Number(pricing.amount),
            priceCurrency: pricing.currency,
          }
        : null;
  const instances = program.offerings
    .filter((item) => item.startsAt)
    .slice(0, 20)
    .map((item) => ({
      '@type': 'CourseInstance',
      startDate: item.startsAt,
      ...(item.endsAt ? { endDate: item.endsAt } : {}),
      ...(mode ? { courseMode: mode } : {}),
      ...(item.siteNames.length
        ? { location: { '@type': 'Place', name: item.siteNames.join(', ') } }
        : {}),
      organizer: { '@type': 'Organization', name: item.organizationName },
    }));
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: program.title,
    description: page?.summary ?? page?.headline ?? program.title,
    url,
    provider: { '@type': 'Organization', name: program.organizationName },
    ...(price ? { offers: { '@type': 'Offer', ...price } } : {}),
    ...(instances.length ? { hasCourseInstance: instances } : {}),
  };
}

export function describeProgram(
  html: string,
  program: PublicProgram,
  origin: string,
): string {
  const title = `${program.title}, ${program.organizationName}`;
  const { page } = program.settings;
  const description = (page?.summary ?? page?.headline ?? '').slice(0, 300);
  const url = `${origin}/public/programs/${namedResourceSegment(program.programId, program.title)}`;
  const tags = [
    ...(description
      ? [
          `<meta name="description" content="${htmlText(description)}" />`,
          `<meta property="og:description" content="${htmlText(description)}" />`,
        ]
      : []),
    `<meta property="og:title" content="${htmlText(title)}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${htmlText(url)}" />`,
    '<meta name="twitter:card" content="summary" />',
    // "<" is escaped so no text can end the element.
    `<script type="application/ld+json">${JSON.stringify(courseData(program, url)).replaceAll('<', '\\u003c')}</script>`,
  ].join('\n    ');
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${htmlText(title)}</title>`)
    .replace('</head>', () => `  ${tags}\n  </head>`);
}

/** The web app's file, with the program described when it can be read in time. */
export async function programPage(
  request: Request,
  programId: string,
  apiOrigin: string,
  assets: (request: Request) => Promise<Response>,
): Promise<Response> {
  const [file, program] = await Promise.all([
    // Always the whole file: a "not changed" answer has nothing to describe.
    assets(new Request(request.url, { headers: { Accept: 'text/html' } })),
    fetch(new URL(`/api/v1/public/programs/${programId}`, apiOrigin), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(patience),
    })
      .then(async (answer) =>
        answer.ok ? ((await answer.json()) as PublicProgram) : null,
      )
      .catch(() => null),
  ]);
  if (
    !program ||
    !file.ok ||
    !file.headers.get('content-type')?.includes('text/html')
  )
    return file;
  const headers = new Headers(file.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('Cache-Control', 'no-cache');
  return new Response(
    describeProgram(await file.text(), program, new URL(request.url).origin),
    { status: file.status, headers },
  );
}
