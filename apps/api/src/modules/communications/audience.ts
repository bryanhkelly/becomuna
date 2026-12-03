/** Deterministic bounded campaign preview. The database is authoritative for
 * the frozen recipient snapshot and must recheck consent at dispatch time.
 * This is an in-memory preview only, never a persisted audience or send receipt.
 */
import { decideExternalDelivery } from './policy.js';

const EMAIL_PATTERN =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/;

export interface AudienceCandidate {
  prospectId: string;
  destination: string;
  personId: string | null;
  consentGranted: boolean;
  preference: 'opted_in' | 'opted_out' | null;
  suppressed: boolean;
}

export interface AudiencePreview {
  eligible: { prospectId: string; normalizedDestination: string }[];
  excluded: { prospectId: string; reason: string }[];
  complete: boolean;
}

/** Only provider-independent email normalization is supported at this stage.
 * E.164 phone handling requires a separately verified SMS provider adapter.
 */
export function normalizeCampaignEmail(address: string): string | null {
  const normalized = address.trim().toLowerCase();
  if (
    normalized.length > 254 ||
    normalized.includes('..') ||
    !EMAIL_PATTERN.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function previewEmailAudience(
  candidates: readonly AudienceCandidate[],
  senderVerified: boolean,
  complete: boolean,
): AudiencePreview {
  if (candidates.length > 1000) {
    throw new RangeError('Campaign preview exceeds 1,000 candidates.');
  }
  const eligible: AudiencePreview['eligible'] = [];
  const excluded: AudiencePreview['excluded'] = [];
  const seen = new Set<string>();
  for (const candidate of [...candidates].sort((a, b) =>
    a.prospectId.localeCompare(b.prospectId),
  )) {
    const address = normalizeCampaignEmail(candidate.destination);
    if (!address) {
      excluded.push({
        prospectId: candidate.prospectId,
        reason: 'invalid_destination',
      });
      continue;
    }
    if (seen.has(address)) {
      excluded.push({
        prospectId: candidate.prospectId,
        reason: 'duplicate_destination',
      });
      continue;
    }
    seen.add(address);
    const decision = decideExternalDelivery({
      senderVerified,
      consentGranted: candidate.consentGranted && candidate.personId !== null,
      channelChoice: candidate.preference,
      destinationSuppressed: candidate.suppressed,
    });
    if (decision.state === 'suppressed') {
      excluded.push({
        prospectId: candidate.prospectId,
        reason: decision.reason,
      });
      continue;
    }
    eligible.push({
      prospectId: candidate.prospectId,
      normalizedDestination: address,
    });
  }
  return { eligible, excluded, complete };
}
