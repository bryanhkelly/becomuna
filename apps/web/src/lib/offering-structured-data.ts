import { publicOfferingDestination } from './public-website.js';

/** schema.org structured data for a published website's public offerings, so
 * search engines can show dates and prices. Built only from the public
 * offering contract; links point at the Becomuna page where a signed-in
 * person buys or registers. */
export interface PublicOfferingFacts {
  deploymentId: string;
  title: string;
  description: string;
  startsAt: string | null;
  endsAt: string | null;
  registrationClosesAt: string | null;
  prices: { amount: string; currency: string; validTo: string | null }[];
  action: { path: string };
  entry: { step: string };
}

/** A program nobody can enter today keeps its course and dates; a price there
 * would tell search engines that it can be bought. */
const notOffered = new Set(['wait_until_open', 'wait_for_class', 'closed']);

/** Decimal text without trailing fractional zeros: "120.000000" -> "120". */
function decimal(amount: string): string {
  return amount.includes('.')
    ? amount.replace(/0+$/, '').replace(/\.$/, '')
    : amount;
}

function earliest(...values: (string | null)[]): string | undefined {
  const times = values
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return times[0];
}

export function offeringStructuredData(
  items: readonly PublicOfferingFacts[],
  appOrigin: string,
): Record<string, unknown> | undefined {
  const courses = items.flatMap((offering) => {
    const destination = publicOfferingDestination(offering);
    if (!destination) return [];
    const url = new URL(destination, appOrigin).href;
    const instance: Record<string, unknown> = { '@type': 'CourseInstance' };
    if (offering.startsAt) instance['startDate'] = offering.startsAt;
    if (offering.endsAt) instance['endDate'] = offering.endsAt;
    const sold = notOffered.has(offering.entry.step) ? [] : offering.prices;
    const offers = sold.map((price) => {
      const offer: Record<string, unknown> = {
        '@type': 'Offer',
        price: decimal(price.amount),
        priceCurrency: price.currency,
        category: /^0+(\.0+)?$/.test(price.amount) ? 'Free' : 'Paid',
        url,
      };
      const validThrough = earliest(
        price.validTo,
        offering.registrationClosesAt,
      );
      if (validThrough) offer['validThrough'] = validThrough;
      return offer;
    });
    const course: Record<string, unknown> = {
      '@type': 'Course',
      '@id': url,
      name: offering.title,
      url,
      hasCourseInstance: [instance],
    };
    if (offering.description) course['description'] = offering.description;
    if (offers.length) course['offers'] = offers;
    return [course];
  });
  return courses.length
    ? { '@context': 'https://schema.org', '@graph': courses }
    : undefined;
}

/** JSON for an inline script element: "<" is escaped so organization-authored
 * text can never close the element. */
export function structuredDataJson(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
