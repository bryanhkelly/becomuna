import type { paths } from '@becomuna/sdk';
import { requestErrorMessage } from './api-error.js';
import { formatDate, formatDateTime } from './format.js';

/** One record a Brentwood record field offers by name. */
export type ListedChoice = {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
};

/** A line that explains a list. It can never be chosen. */
export function choiceNote(label: string): ListedChoice[] {
  return [{ value: 'note', label, disabled: true }];
}

/**
 * The records of a list read, or a line saying why there are none, so a list
 * that is loading or failed never looks like an empty one.
 */
export function listedChoices<T>(
  query: { loading: boolean; error: unknown; data: T | undefined },
  choices: (data: T) => ListedChoice[],
  empty?: string,
): ListedChoice[] {
  if (query.error != null)
    return choiceNote(
      requestErrorMessage(query.error, 'This list could not be loaded.'),
    );
  if (query.data === undefined) return choiceNote('Loading...');
  const listed = choices(query.data);
  return listed.length || !empty ? listed : choiceNote(empty);
}

type RosterItem =
  paths['/api/v1/supervision-blocks/{blockId}/presence/roster']['get']['responses'][200]['content']['application/json']['items'][number];
type Collector =
  paths['/api/v1/room-presence/{presenceId}/release-collectors']['get']['responses'][200]['content']['application/json']['items'][number];

/** Children signed in now who leave only with an approved adult. */
export function presentChildren(
  rooms: readonly {
    spaceName: string;
    learners: readonly Pick<
      RosterItem,
      | 'presenceId'
      | 'givenName'
      | 'familyName'
      | 'onSite'
      | 'arrivedAt'
      | 'departure'
    >[];
  }[],
): ListedChoice[] {
  const children = new Map<string, ListedChoice>();
  for (const room of rooms)
    for (const learner of room.learners) {
      if (!learner.onSite || !learner.presenceId) continue;
      if (learner.departure === 'self') continue;
      children.set(learner.presenceId, {
        value: learner.presenceId,
        label: `${learner.givenName} ${learner.familyName}`.trim(),
        description: [
          room.spaceName,
          learner.arrivedAt && `arrived ${formatDateTime(learner.arrivedAt)}`,
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
  return [...children.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The adults the server says may collect one child, each listed once. */
export function approvedCollectors(
  items: readonly Collector[],
): ListedChoice[] {
  const adults = new Map<string, ListedChoice>();
  for (const item of items)
    if (!adults.has(item.collectorId))
      adults.set(item.collectorId, {
        value: item.collectorId,
        label: `${item.givenName} ${item.familyName}`.trim(),
        ...(item.relationship ? { description: item.relationship } : {}),
      });
  return [...adults.values()];
}

/** A website's versions. Those a command refuses are shown but not offered. */
export function websiteVersionChoices(
  revisions: readonly {
    id: string;
    revision: number;
    state: string;
    createdAt: string;
  }[],
  accepted?: readonly string[],
): ListedChoice[] {
  return revisions.map((item) => ({
    value: item.id,
    label: `Version ${item.revision}`,
    description: `${item.state.replaceAll('_', ' ')} · ${formatDate(item.createdAt)}`,
    ...(accepted && !accepted.includes(item.state) ? { disabled: true } : {}),
  }));
}

/** Learners by their person record, for the chosen site program when there is one. */
export function enrolledLearners(
  enrollments: readonly {
    label: string;
    detail: string | null;
    relatedId: string | null;
    reference: string | null;
  }[],
  deploymentId: string,
): ListedChoice[] {
  const learners = new Map<string, ListedChoice>();
  for (const item of enrollments) {
    if (!item.relatedId || learners.has(item.relatedId)) continue;
    if (deploymentId && item.reference !== deploymentId) continue;
    learners.set(item.relatedId, {
      value: item.relatedId,
      label: item.label,
      ...(item.detail ? { description: item.detail } : {}),
    });
  }
  return [...learners.values()];
}
