import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';
import { generationSpecSchema } from './generation-spec.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Deterministic private reading candidate, not a verified PDF or actual audio transcript. */
export function renderPrivateTextCandidate(input: unknown, specDigest: string) {
  const spec = generationSpecSchema.parse(input);
  if (
    specDigest !==
    semanticDigest(
      spec.schema,
      [spec.knowledgeDigest, spec.instructionDigest],
      spec,
    )
  ) {
    throw new Error('Invalid spec identity');
  }
  if (spec.kind !== 'speech' && spec.kind !== 'study_guide') {
    throw new Error('Unsupported text candidate');
  }
  const segments = spec.kind === 'speech' ? spec.segments : spec.sections;
  const role = spec.kind === 'speech' ? 'intended_transcript' : 'study_guide';
  const body = segments
    .map(({ text }) => '<p>' + escapeHtml(text) + '</p>')
    .join('\n');
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
    (spec.kind === 'speech' ? 'Intended transcript' : 'Study guide') +
    '</title><main><h1>' +
    (spec.kind === 'speech' ? 'Intended transcript' : 'Study guide') +
    '</h1>\n' +
    body +
    '\n</main></html>';
  return {
    role,
    specDigest,
    mime: 'text/html',
    html,
    size: Buffer.byteLength(html, 'utf8'),
    digest: sha256(html),
    readyForRelease: false as const,
  };
}
