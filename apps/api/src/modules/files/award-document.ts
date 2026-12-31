import { createHash } from 'node:crypto';
import qrcode from 'qrcode-generator';
import {
  escapeDocumentText,
  type RenderedDocument,
} from './document-renderer.js';

/** What a certificate or badge prints, all of it frozen when it was issued. */
export interface AwardDocument {
  issuance_id: string;
  award_kind: 'completion_certificate' | 'digital_badge';
  title: string;
  issuer_name: string;
  /** Who ran the program, when another organization issues. */
  delivered_by?: string | null;
  class_title: string;
  recipient_name: string;
  issued_at: Date;
  expires_at?: Date | null;
  /** The clock its dates are read on, the school's own. */
  time_zone?: string | null;
  award_source:
    'class_completion' | 'program_completion' | 'verified_activity_time';
  verified_minutes: string | null;
  skills?: string[] | null;
  signatory_name?: string | null;
  signatory_title?: string | null;
}

/** A picture checked and placed in the page itself; the page loads nothing. */
export interface EmbeddedImage {
  type: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
}

const ink = '#101d39';
const muted = '#52627c';

function text(value: string): string {
  return escapeDocumentText(
    // Strip C0 control characters that are not valid in XML text.
    // eslint-disable-next-line no-control-regex
    value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''),
  );
}

function day(
  value: Date,
  { time_zone }: Pick<AwardDocument, 'time_zone'>,
): string {
  return value.toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: time_zone ?? 'UTC',
  });
}

/** The address anyone can open to check the award. */
export function verificationUrl(
  origin: string | undefined,
  code: string | null | undefined,
): string | null {
  return origin && code
    ? new URL(`/verify/${encodeURIComponent(code)}`, origin).href
    : null;
}

/** Dark modules as one path, in module units with the quiet zone around it. */
function qrPath(url: string): { size: number; path: string } {
  const code = qrcode(0, 'M');
  code.addData(url, 'Byte');
  code.make();
  const count = code.getModuleCount();
  const quiet = 4;
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (code.isDark(row, column))
        path += `M${column + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return { size: count + quiet * 2, path };
}

/** Breaks text into lines of about `width` characters. */
function lines(value: string, width: number): string[] {
  const result: string[] = [];
  let line = '';
  for (const word of value.trim().split(/\s+/)) {
    let rest = word;
    if (line && line.length + 1 + rest.length <= width) {
      line += ` ${rest}`;
      continue;
    }
    if (line) result.push(line);
    while (rest.length > width) {
      result.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    line = rest;
  }
  if (line) result.push(line);
  return result;
}

/** A badge image names the achievement and issuer. It leaves the learner's
 * name out, because the image is made to be posted anywhere. */
export function badgeDocument(
  award: AwardDocument,
  url: string | null = null,
): RenderedDocument {
  const [size, width] =
    award.title.length <= 60
      ? [34, 22]
      : award.title.length <= 110
        ? [26, 29]
        : [19, 40];
  const title = lines(award.title, width);
  const issuer = lines(award.issuer_name, 44).slice(0, 2);
  const lineHeight = size * 1.2;
  const top = 268 - ((title.length - 1) * lineHeight) / 2 + size / 3;
  const qr = url ? qrPath(url) : null;
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600" role="img" aria-labelledby="title desc">' +
    `<title id="title">${text(award.title)}</title>` +
    `<desc id="desc">Digital badge issued by ${text(award.issuer_name)} on ${day(award.issued_at, award)}</desc>` +
    `<path d="M300 14l248 143v286L300 586 52 443V157z" fill="#fff" stroke="${ink}" stroke-width="14" stroke-linejoin="round"/>` +
    `<path d="M300 44l222 128v256L300 556 78 428V172z" fill="none" stroke="${ink}" stroke-width="2"/>` +
    `<g text-anchor="middle" font-family="Arial,Helvetica,sans-serif" fill="${ink}">` +
    '<circle cx="300" cy="112" r="30"/>' +
    '<path d="M286 113l10 10 19-22" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>' +
    `<g font-size="${size}" font-weight="bold">` +
    title
      .map(
        (line, index) =>
          `<text x="300" y="${(top + index * lineHeight).toFixed(1)}">${text(line)}</text>`,
      )
      .join('') +
    '</g><g font-size="18">' +
    issuer
      .map(
        (line, index) =>
          `<text x="300" y="${388 + index * 22}">${text(line)}</text>`,
      )
      .join('') +
    `</g><g font-size="14" fill="${muted}"><text x="300" y="434">Issued ${day(award.issued_at, award)}</text>` +
    (award.expires_at
      ? `<text x="300" y="453">Valid until ${day(award.expires_at, award)}</text>`
      : '') +
    '</g></g>' +
    (qr
      ? `<svg x="264" y="462" width="72" height="72" viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges"><title>Check this badge</title><path fill="#fff" d="M0 0h${qr.size}v${qr.size}H0z"/><path d="${qr.path}"/></svg>`
      : `<text x="300" y="490" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="9" fill="${muted}">Record ${text(award.issuance_id)}</text>`) +
    '</svg>';
  const bytes = Buffer.from(markup, 'utf8');
  return {
    bytes,
    contentType: 'image/svg+xml',
    renderer: 'badge-svg-v2',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function titleSize(length: number): number {
  if (length <= 40) return 31;
  if (length <= 90) return 24;
  return 18;
}

/** One landscape page: who earned what, from whom, signed, and where to check
 * it. Every value is escaped and the page loads nothing. */
export function certificateMarkup(
  award: AwardDocument,
  url: string | null = null,
  logo: EmbeddedImage | null = null,
): string {
  const time = award.award_source === 'verified_activity_time';
  const heading = time
    ? 'Certificate of participation'
    : 'Certificate of completion';
  const minutes = Number(award.verified_minutes);
  const facts = [
    ...(award.class_title && award.class_title !== award.title
      ? [award.class_title]
      : []),
    ...(award.delivered_by ? [`Delivered by ${award.delivered_by}`] : []),
    ...(Number.isFinite(minutes) && minutes > 0
      ? [`${Math.round((minutes / 60) * 100) / 100} verified hours`]
      : []),
  ];
  const skills = award.skills ?? [];
  const qr = url ? qrPath(url) : null;
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
    `<title>${text(`${heading}: ${award.title}`)}</title><style>` +
    '@page{size:11in 8.5in;margin:0}*{box-sizing:border-box}' +
    `body{margin:0;width:11in;height:8.5in;padding:.35in;font-family:Georgia,"Times New Roman",serif;color:${ink};-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
    `.frame{height:100%;border:2.5pt solid ${ink};padding:4pt}.sheet{height:100%;border:.75pt solid ${ink};display:flex;overflow:hidden}` +
    '.main{flex:1;min-width:0;padding:.5in .45in .4in .55in;display:flex;flex-direction:column}' +
    `p,h1,h2{margin:0;overflow-wrap:anywhere}.logo{display:block;align-self:flex-start;max-width:3.2in;max-height:.8in;margin-bottom:.12in}.issuer{font-size:16pt;font-weight:bold}.small{font:9.5pt/1.45 Arial,Helvetica,sans-serif;color:${muted}}` +
    '.name{font-size:30pt;line-height:1.15;font-weight:normal;margin:.08in 0 .16in}' +
    '.title{line-height:1.15;margin:.08in 0 .1in}.facts{font-size:12pt}' +
    `.skills{margin-top:.16in;font:9.5pt/1.5 Arial,Helvetica,sans-serif}.foot{margin-top:auto;display:flex;gap:.4in;align-items:flex-end}` +
    `.sign{min-width:2.6in;max-width:3.6in;border-top:.75pt solid ${ink};padding-top:5pt;font-size:12pt}` +
    `.band{width:2.35in;background:#eef2f7;border-left:.75pt solid ${ink};padding:.5in .2in .4in;display:flex;flex-direction:column;align-items:center;text-align:center}` +
    '.band h1{font-size:15pt;line-height:1.25;margin-bottom:.3in}.check{margin-top:auto}.check a{color:inherit;overflow-wrap:anywhere}' +
    '</style></head><body><div class="frame"><div class="sheet"><div class="main">' +
    (logo
      ? `<img class="logo" alt="" src="data:${logo.type};base64,${Buffer.from(logo.bytes).toString('base64')}">`
      : '') +
    `<p class="issuer">${text(award.issuer_name)}</p>` +
    `<p class="small" style="margin-top:.32in">${day(award.issued_at, award)}</p>` +
    `<h2 class="name">${text(award.recipient_name)}</h2>` +
    `<p class="small">${time ? 'has completed verified learning time in' : 'has successfully completed'}</p>` +
    `<h2 class="title" style="font-size:${titleSize(award.title.length)}pt">${text(award.title)}</h2>` +
    facts.map((fact) => `<p class="facts">${text(fact)}</p>`).join('') +
    (skills.length
      ? `<p class="skills"><strong>Skills:</strong> ${skills.map(text).join(' · ')}</p>`
      : '') +
    '<div class="foot">' +
    (award.signatory_name
      ? `<div class="sign">${text(award.signatory_name)}<p class="small">${text(
          [award.signatory_title, award.issuer_name].filter(Boolean).join(', '),
        )}</p></div>`
      : '') +
    (award.expires_at
      ? `<p class="small">Valid until ${day(award.expires_at, award)}</p>`
      : '') +
    '</div></div><div class="band">' +
    `<h1>${heading}</h1>` +
    `<svg width="108" height="108" viewBox="0 0 108 108" aria-hidden="true"><circle cx="54" cy="54" r="50" fill="none" stroke="${ink}" stroke-width="3"/><circle cx="54" cy="54" r="42" fill="${ink}"/><path d="M36 55l13 13 25-29" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>` +
    '<div class="check small">' +
    (qr && url
      ? `<svg width="112" height="112" viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges" role="img" aria-label="Code to check this certificate"><path fill="#fff" d="M0 0h${qr.size}v${qr.size}H0z"/><path d="${qr.path}"/></svg>` +
        `<p style="margin-top:6pt">Check this certificate and its current status at<br><a href="${text(url)}">${text(url.replace(/^https?:\/\//, ''))}</a></p>`
      : `<p>${text(award.issuer_name)} confirms the current status of this certificate.<br>Record ${text(award.issuance_id)}</p>`) +
    '<p style="margin-top:8pt">This certificate is not academic credit.</p>' +
    '</div></div></div></div></body></html>'
  );
}
