import { DocumentPage } from '@becomuna/brentwood';
import {
  publicDocuments,
  type PublicDocumentKind,
} from '../content/public-documents.js';

/** Privacy, terms and help, readable signed in or out. */
export function PublicDocumentPage({
  kind,
  signedIn,
}: {
  kind: PublicDocumentKind;
  signedIn: boolean;
}) {
  const document = publicDocuments[kind];
  return (
    <DocumentPage
      frameId="main-content"
      eyebrow="Becomuna"
      title={document.title}
      subtitle={document.subtitle}
      updated={document.updated}
      sections={document.sections}
      related={(Object.keys(publicDocuments) as PublicDocumentKind[])
        .filter((other) => other !== kind)
        .map((other) => ({
          label: publicDocuments[other].title,
          href: publicDocuments[other].path,
        }))}
      back={
        signedIn
          ? { label: 'Back to Becomuna', href: '/' }
          : { label: 'Back to sign in', href: '/' }
      }
    />
  );
}
