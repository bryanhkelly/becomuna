import { Notice, Panel } from '@becomuna/brentwood';
import { FeaturedPeople } from './featured-people.js';
import { parseFeaturedPeople } from '../lib/featured-people.js';
import { renderedSiteEmbedsOfferings } from '../lib/public-website.js';

type WebsiteContentProps = {
  content: Record<string, unknown>;
  brandTokens: Record<string, unknown>;
  templateContract?: Record<string, unknown>;
  media: { purpose: string; url: string; contentType: string }[];
  /** The website is the page itself, not a preview on another one. */
  fillScreen?: boolean;
  /** The address of the website's own first page, when its pages have one. */
  pageAddress?: string | undefined;
};

function plainText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function plainList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function httpsImage(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function WebsiteContent({
  content,
  media,
  templateContract,
  fillScreen = false,
  pageAddress,
}: WebsiteContentProps) {
  const kind = templateContract?.['kind'];
  if (
    kind === 'becomuna-website-pack/v1' ||
    kind === 'becomuna-website-pack/v2'
  ) {
    const rendered = content['renderedWebsite'];
    if (!rendered || typeof rendered !== 'object' || Array.isArray(rendered)) {
      return <Notice tone="danger">Website preview unavailable.</Notice>;
    }
    const result = rendered as Record<string, unknown>;
    if (
      typeof result['html'] !== 'string' ||
      result['html'].length > 1500000 ||
      typeof result['title'] !== 'string' ||
      !result['title'].trim() ||
      typeof result['definitionDigest'] !== 'string' ||
      !/^[a-f0-9]{64}$/.test(result['definitionDigest'])
    ) {
      return <Notice tone="danger">Website preview unavailable.</Notice>;
    }
    // The website's own pages: forms work, scripts and Becomuna's session do
    // not, and only a click may open an offering in the whole window.
    if (pageAddress)
      return (
        <iframe
          key={pageAddress}
          title={result['title']}
          sandbox="allow-forms allow-top-navigation-by-user-activation"
          referrerPolicy="no-referrer"
          src={pageAddress}
          style={{ width: '100%', minHeight: '100vh' }}
        />
      );
    // This is the public partner document, not authenticated app styling.
    // No scripts, same-origin access, forms or popups. A document that
    // embeds live offerings may navigate the top level only on a person's
    // click; the server allows such links solely to Becomuna /discover/{id}.
    return (
      <iframe
        key={result['definitionDigest']}
        title={result['title']}
        sandbox={
          renderedSiteEmbedsOfferings(content)
            ? 'allow-top-navigation-by-user-activation'
            : ''
        }
        referrerPolicy="no-referrer"
        srcDoc={result['html']}
        style={{ width: '100%', minHeight: fillScreen ? '100vh' : '75vh' }}
      />
    );
  }

  const identity = plainText(content['identity']);
  const about = plainText(content['about']);
  const contact = plainText(content['contact']);
  const featuredPeople = parseFeaturedPeople(content['featuredPeople']);
  const programs = plainList(content['programs']);
  const audiences = plainList(content['audiences']);
  const images = media.filter(
    (item) => item.contentType.startsWith('image/') && httpsImage(item.url),
  );
  return (
    <div className="record-stack">
      <Panel title={identity || 'Site information'}>
        {about ? <p>{about}</p> : null}
        {images.map((item) => (
          <img
            key={item.url}
            src={item.url}
            alt={item.purpose}
            referrerPolicy="no-referrer"
            style={{ maxWidth: '100%', height: 'auto' }}
          />
        ))}
      </Panel>
      <FeaturedPeople people={featuredPeople} />
      {programs.length ? (
        <Panel title="Programs">
          <ul>
            {programs.map((item, index) => (
              <li key={`${index}:${item}`}>{item}</li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {audiences.length ? (
        <Panel title="Audiences">
          <ul>
            {audiences.map((item, index) => (
              <li key={`${index}:${item}`}>{item}</li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {contact ? <Panel title="Contact">{contact}</Panel> : null}
    </div>
  );
}
