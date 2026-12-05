import { WorkspacePanel } from '@becomuna/brentwood';
import { FeaturedPeople } from './featured-people.js';
import { parseFeaturedPeople } from '../lib/featured-people.js';

type WebsiteContentProps = {
  content: Record<string, unknown>;
  brandTokens: Record<string, unknown>;
  media: { purpose: string; url: string; contentType: string }[];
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

export function WebsiteContent({ content, media }: WebsiteContentProps) {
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
      <WorkspacePanel title={identity || 'Site information'}>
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
      </WorkspacePanel>
      <FeaturedPeople people={featuredPeople} />
      {programs.length ? (
        <WorkspacePanel title="Programs">
          <ul>
            {programs.map((item, index) => (
              <li key={`${index}:${item}`}>{item}</li>
            ))}
          </ul>
        </WorkspacePanel>
      ) : null}
      {audiences.length ? (
        <WorkspacePanel title="Audiences">
          <ul>
            {audiences.map((item, index) => (
              <li key={`${index}:${item}`}>{item}</li>
            ))}
          </ul>
        </WorkspacePanel>
      ) : null}
      {contact ? (
        <WorkspacePanel title="Contact">{contact}</WorkspacePanel>
      ) : null}
    </div>
  );
}
