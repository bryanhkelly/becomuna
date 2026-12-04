import { z } from 'zod';

const margins = z.strictObject({
  top: z.number().min(0.5).max(1.5),
  right: z.number().min(0.5).max(1.5),
  bottom: z.number().min(0.5).max(1.5),
  left: z.number().min(0.5).max(1.5),
});

const designSchema = z.strictObject({
  version: z.literal(1).default(1),
  format: z.enum(['Letter', 'A4']).default('Letter'),
  margins: margins.default({ top: 0.75, right: 0.75, bottom: 1, left: 0.75 }),
  fontFamily: z.enum(['sans', 'serif']).default('sans'),
  bodySizePt: z.number().min(9).max(16).default(11),
  lineHeight: z.number().min(1.2).max(2).default(1.5),
  headerText: z.string().max(160).default(''),
  footerText: z.string().max(160).default(''),
  pageNumbers: z.boolean().default(true),
  watermark: z.string().max(60).default(''),
});

export type DocumentDesign = z.input<typeof designSchema>;
export type ResolvedDocumentDesign = z.output<typeof designSchema>;

export function resolveDocumentDesign(
  input: Readonly<DocumentDesign> = {},
): ResolvedDocumentDesign {
  return designSchema.parse(input);
}

/** Optional, trusted, application-supplied font asset. No URL resolution. */
export interface DocumentFont {
  woff2: Uint8Array;
}
