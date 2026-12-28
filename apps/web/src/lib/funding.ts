import type { paths } from '@becomuna/sdk';
import { formatDate } from './format.js';
import { formatPrice, isZeroAmount } from './learner-purchase.js';

export type MyFunding =
  paths['/api/v1/me/funding']['get']['responses'][200]['content']['application/json']['items'][number];

/** How a sponsor's award counts what it covers. */
export const fundingUnits = [
  { value: 'money', label: 'Money' },
  { value: 'session', label: 'Sessions' },
  { value: 'class', label: 'Classes' },
  { value: 'credit', label: 'Credits' },
];

const plural = { session: 'sessions', class: 'classes', credit: 'credits' };
const count = (value: string) =>
  value.includes('.') ? value.replace(/\.?0+$/, '') : value;

/** What is left, for example "USD 150.00 of USD 200.00 left". */
export function fundingLeft(
  item: Pick<MyFunding, 'unit' | 'currency' | 'quantity' | 'remaining'>,
): string {
  if (isZeroAmount(item.remaining)) return 'All used';
  if (item.unit === 'money') {
    const currency = item.currency ?? '';
    return `${formatPrice(item.remaining, currency)} of ${formatPrice(item.quantity, currency)} left`;
  }
  return `${count(item.remaining)} of ${count(item.quantity)} ${plural[item.unit]} left`;
}

export const fundingDetail = (item: MyFunding) =>
  [
    ...(item.programName ? [item.programName] : []),
    fundingLeft(item),
    ...(item.validTo ? [`Until ${formatDate(item.validTo)}`] : []),
  ].join(' · ');
