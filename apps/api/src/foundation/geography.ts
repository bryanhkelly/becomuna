import { z } from 'zod';

export interface SiteAddress {
  street: string;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
}

export interface GeographicMatch {
  source: 'us_census';
  benchmark: string;
  vintage: string;
  retrievedAt: string;
  matchedAddress: string;
  latitude: number;
  longitude: number;
  precision: 'address_range';
  areas: { layer: string; code: string; name: string }[];
}

export interface AddressGeocoder {
  geocodePublicSite(address: Readonly<SiteAddress>): Promise<GeographicMatch[]>;
}

function addressPart(input: string, maximum: number): string {
  if (
    input.length > maximum ||
    [...input].some((char) => char.charCodeAt(0) < 32)
  ) {
    throw new Error('Invalid site address');
  }
  const value = input.trim().replace(/ +/g, ' ');
  if (!value) throw new Error('Invalid site address');
  return value;
}

/** Normalization is not postal validation or proof of occupancy. */
export function normalizeSiteAddress(
  input: Readonly<SiteAddress>,
): SiteAddress {
  const countryCode = addressPart(input.countryCode, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error('Invalid country code');
  }
  const region = addressPart(input.region, 100);
  const postalCode = addressPart(input.postalCode, 20);
  if (
    countryCode === 'US' &&
    (!/^[A-Z]{2}$/i.test(region) || !/^\d{5}(?:-\d{4})?$/.test(postalCode))
  ) {
    throw new Error('Invalid US address');
  }
  return {
    street: addressPart(input.street, 200),
    city: addressPart(input.city, 100),
    region: countryCode === 'US' ? region.toUpperCase() : region,
    postalCode,
    countryCode,
  };
}

const version = z.object({ id: z.string(), benchmarkName: z.string() });
const vintage = z.object({ id: z.string(), vintageName: z.string() });
const area = z.object({ GEOID: z.string().min(1), NAME: z.string().min(1) });
const responseSchema = z.object({
  result: z.object({
    input: z.object({ benchmark: version, vintage }),
    addressMatches: z
      .array(
        z.object({
          matchedAddress: z.string().min(1).max(500),
          coordinates: z.object({
            x: z.number().min(-180).max(180),
            y: z.number().min(-90).max(90),
          }),
          geographies: z.record(z.string(), z.array(area)),
        }),
      )
      .max(20),
  }),
});

async function boundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing geocoder response');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      const chunk: unknown = item.value;
      if (!(chunk instanceof Uint8Array)) {
        throw new Error('Geocoder response chunk invalid');
      }
      size += chunk.byteLength;
      if (size > 512 * 1024) {
        throw new Error('Geocoder response too large');
      }
      chunks.push(Buffer.from(chunk));
    }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return result;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Explicit public institutional-site adapter only. Never submit a learner or
 * household address without a separate authorized processing policy.
 * A match is candidate geographic evidence, not an authoritative assignment.
 */
export function createCensusGeocoder(
  request: typeof fetch = fetch,
  clock: () => Date = () => new Date(),
): AddressGeocoder {
  return {
    async geocodePublicSite(input) {
      const address = normalizeSiteAddress(input);
      if (address.countryCode !== 'US') {
        throw new Error('Unsupported geocoding country');
      }
      const url = new URL(
        'https://geocoding.geo.census.gov/geocoder/geographies/address',
      );
      url.search = new URLSearchParams({
        street: address.street,
        city: address.city,
        state: address.region,
        zip: address.postalCode,
        benchmark: 'Public_AR_Current',
        vintage: 'Current_Current',
        layers: 'States,Counties,Census Tracts',
        format: 'json',
      }).toString();
      try {
        const response = await request(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new Error('Geocoding unavailable');
        }
        const { result } = responseSchema.parse(await boundedJson(response));
        const benchmark = result.input.benchmark;
        const sourceVintage = result.input.vintage;
        if (
          benchmark.benchmarkName !== 'Public_AR_Current' ||
          sourceVintage.vintageName !== 'Current_Current'
        ) {
          throw new Error('Geocoder source mismatch');
        }
        const retrievedAt = clock().toISOString();
        return result.addressMatches.map((match) => ({
          source: 'us_census',
          benchmark: benchmark.id + ':' + benchmark.benchmarkName,
          vintage: sourceVintage.id + ':' + sourceVintage.vintageName,
          retrievedAt,
          matchedAddress: match.matchedAddress,
          latitude: match.coordinates.y,
          longitude: match.coordinates.x,
          precision: 'address_range',
          areas: Object.entries(match.geographies).flatMap(([layer, rows]) =>
            rows.map((row) => ({ layer, code: row.GEOID, name: row.NAME })),
          ),
        }));
      } catch {
        throw new Error('Geocoding unavailable');
      }
    },
  };
}
