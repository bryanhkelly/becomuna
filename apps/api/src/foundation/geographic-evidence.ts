import type { GeographicMatch } from './geography.js';

export type CensusAreaKind = 'state' | 'county' | 'census_tract';

export interface CensusAreaCandidate {
  namespace: 'us_census';
  kind: CensusAreaKind;
  code: string;
  name: string;
}

export interface CensusClassificationEvidence {
  state: 'candidate' | 'incomplete' | 'conflicting';
  benchmark: string;
  vintage: string;
  retrievedAt: string;
  areas: CensusAreaCandidate[];
}

/** Maps the requested Census layers to source-qualified candidate identities.
 * A rolling source is not an authoritative boundary version. No assignment,
 * address update, geographic hierarchy or residency is established here.
 */
export function classifyCensusMatch(
  match: Readonly<GeographicMatch>,
): CensusClassificationEvidence {
  const time = new Date(match.retrievedAt);
  if (
    match.source !== 'us_census' ||
    match.precision !== 'address_range' ||
    !match.benchmark.trim() ||
    !match.vintage.trim() ||
    !Number.isFinite(time.getTime()) ||
    !Number.isFinite(match.latitude) ||
    !Number.isFinite(match.longitude) ||
    Math.abs(match.latitude) > 90 ||
    Math.abs(match.longitude) > 180
  ) {
    throw new Error('Invalid geographic observation');
  }
  const areas = new Map<CensusAreaKind, CensusAreaCandidate>();
  const evidence = {
    benchmark: match.benchmark,
    vintage: match.vintage,
    retrievedAt: time.toISOString(),
  };
  const conflict = (): CensusClassificationEvidence => ({
    ...evidence,
    state: 'conflicting',
    areas: [],
  });

  for (const area of match.areas) {
    let kind: CensusAreaKind;
    let digits: number;
    switch (area.layer) {
      case 'States':
        kind = 'state';
        digits = 2;
        break;
      case 'Counties':
        kind = 'county';
        digits = 5;
        break;
      case 'Census Tracts':
        kind = 'census_tract';
        digits = 11;
        break;
      default:
        continue;
    }
    const name = area.name.trim();
    if (!/^\d+$/.test(area.code) || area.code.length !== digits || !name) {
      return conflict();
    }
    const previous = areas.get(kind);
    if (previous && (previous.code !== area.code || previous.name !== name)) {
      return conflict();
    }
    areas.set(kind, {
      namespace: 'us_census',
      kind,
      code: area.code,
      name,
    });
  }

  const state = areas.get('state');
  const county = areas.get('county');
  const tract = areas.get('census_tract');
  if (
    (state && county && !county.code.startsWith(state.code)) ||
    (state && tract && !tract.code.startsWith(state.code)) ||
    (county && tract && !tract.code.startsWith(county.code))
  ) {
    return conflict();
  }
  const ordered = [state, county, tract].filter(
    (area): area is CensusAreaCandidate => area !== undefined,
  );
  return {
    ...evidence,
    state: ordered.length === 3 ? 'candidate' : 'incomplete',
    areas: ordered,
  };
}
