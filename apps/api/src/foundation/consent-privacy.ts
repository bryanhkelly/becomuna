/** Display projection of an authorized canonical consent head. Never replaces
 * the database's authority checks or a domain's decision to process data.
 */
export interface ConsentIdentity {
  subjectId: string;
  consentScopeId: string;
  policyRevision: string;
}

export interface ConsentHead extends ConsentIdentity {
  id: string;
  decision: 'granted' | 'denied' | 'revoked';
  isCurrent: boolean;
  recordedAt: Date;
  expiresAt: Date | null;
}

export type ConsentStatus =
  'missing' | 'granted' | 'denied' | 'revoked' | 'expired' | 'unconfirmed';

export interface ConsentStatusView {
  status: ConsentStatus;
  decisionId: string | null;
}

/** Caller supplies only consent facts visible through the domain authority.
 * This is a current-head projection at evaluation time, not a historical query.
 * Do not infer that a grant for a different scope or policy permits processing.
 */
export function projectConsentStatus(
  identity: Readonly<ConsentIdentity>,
  heads: readonly ConsentHead[],
  evaluatedAt: Date,
): ConsentStatusView {
  const at = evaluatedAt.getTime();
  if (!Number.isFinite(at)) {
    return { status: 'unconfirmed', decisionId: null };
  }
  const matching = heads.filter(
    (head) =>
      head.isCurrent &&
      head.subjectId === identity.subjectId &&
      head.consentScopeId === identity.consentScopeId,
  );
  if (matching.length === 0) {
    return { status: 'missing', decisionId: null };
  }
  const head = matching[0];
  if (matching.length !== 1 || !head) {
    return { status: 'unconfirmed', decisionId: null };
  }
  const recorded = head.recordedAt.getTime();
  const expires = head.expiresAt?.getTime();
  if (
    head.policyRevision !== identity.policyRevision ||
    !Number.isFinite(recorded) ||
    recorded > at ||
    !['granted', 'denied', 'revoked'].includes(head.decision) ||
    (expires !== undefined &&
      (!Number.isFinite(expires) || expires <= recorded))
  ) {
    return { status: 'unconfirmed', decisionId: null };
  }
  const status =
    head.decision === 'granted' && expires !== undefined && expires <= at
      ? 'expired'
      : head.decision;
  return { status, decisionId: head.id };
}
