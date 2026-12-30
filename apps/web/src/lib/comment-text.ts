export type CommentAnchor =
  | { kind: 'text'; start: number; end: number; quote: string }
  | { kind: 'file'; assetId: string; page?: number };

/** What part of the work a comment is about. */
export function commentPlace(anchor: CommentAnchor): string {
  if (anchor.kind === 'text') {
    const quote = anchor.quote.trim().replace(/\s+/g, ' ');
    return `On “${quote.length > 120 ? `${quote.slice(0, 119)}…` : quote}”`;
  }
  return anchor.page === undefined
    ? 'On the attached file'
    : `On page ${String(anchor.page)} of the attached file`;
}

/** Adds a kept comment to what is already written, on a line of its own. */
export function withSavedComment(text: string, comment: string): string {
  return text.trim() ? `${text.trimEnd()}\n${comment}` : comment;
}
