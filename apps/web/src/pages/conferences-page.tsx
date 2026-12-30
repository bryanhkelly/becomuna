import {
  Button,
  Drawer,
  Field,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { CollaborationDirectoryPage as ConferencesView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CollectionState } from '../components/collection-state.js';
import {
  BookConference,
  ConferenceDetails,
} from '../components/conferences/conference-booking.js';
import { OfferedConferences } from '../components/conferences/conference-series.js';
import { queryFailure } from '../lib/collection-view.js';
import {
  useConferenceBookings,
  useConferenceSeries,
  useConferenceSlots,
  useConnectedPeople,
} from '../lib/conference-queries.js';
import {
  availableSlots,
  conferenceOutcome,
  conferenceStatus,
  conferenceWhen,
  orderedConferences,
  requestedConference,
  type ConferenceSlot,
} from '../lib/conferences.js';
import { familyChildren, holdsAuthority } from '../lib/family.js';
import {
  useDependents,
  useGuardianAuthorities,
} from '../lib/family-queries.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { hasWorkspaceExperience } from '@becomuna/sdk';

/**
 * Conferences between families and teachers. A guardian books, moves or
 * cancels a time for a child; a teacher offers times, prepares and records
 * what happened. Everything is chosen by name.
 */
export function ConferencesPage() {
  const { session, operationId } = useSession();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [slot, setSlot] = useState<ConferenceSlot>();
  const self = isPersonalContext(session);
  const offers =
    self &&
    Boolean(operationId) &&
    Boolean(session?.workspace.capabilities.includes('write_conference'));
  const bookings = useConferenceBookings();
  const series = useConferenceSeries(offers);
  const people = useConnectedPeople();
  const dependents = useDependents();
  const authorities = useGuardianAuthorities();

  const children = familyChildren(dependents.data?.items ?? []);
  const bookable = !self
    ? []
    : [
        ...children.filter((child) =>
          holdsAuthority(
            authorities.data?.items ?? [],
            child.personId,
            'conference',
          ),
        ),
        // A learner may book for themselves.
        ...(session && hasWorkspaceExperience(session.workspace, 'learner')
          ? [{ personId: session.actor.personId, name: 'Myself' }]
          : []),
      ];
  const asked = params.get('learnerId');
  const learner =
    bookable.find((item) => item.personId === asked) ??
    (bookable.length === 1 ? bookable[0] : undefined);
  const slots = useConferenceSlots(learner?.personId);
  const open = availableSlots(slots.data?.items ?? []);

  const circles = people.data?.circles ?? [];
  const nameOf = (personId: string) => {
    if (personId === session?.actor.personId) return 'You';
    const child = children.find((item) => item.personId === personId);
    if (child) return child.name;
    const person = circles
      .flatMap((circle) => circle.people)
      .find((entry) => entry.personId === personId);
    return person
      ? `${person.givenName} ${person.familyName}`
      : 'A learner outside your classes';
  };
  const classesOf = (personId: string) => {
    const titles = circles.flatMap((circle) =>
      circle.kind === 'teaching' &&
      circle.people.some(
        (entry) =>
          entry.personId === personId && entry.relationship === 'learner',
      )
        ? [circle.label]
        : circle.kind === 'dependent' && circle.id === personId
          ? circle.people.flatMap((entry) =>
              entry.context ? entry.context.split(', ') : [],
            )
          : [],
    );
    return [...new Set(titles)].join(', ') || '—';
  };

  const organized = new Set(series.data?.items.map((item) => item.id));
  // The open conference is in the address, so links and Back both work.
  const requested = params.has('conference') || params.has('at');
  const booking = requestedConference(bookings.data?.items ?? [], params);
  const showConference = (id?: string) => {
    const next = new URLSearchParams(params);
    for (const name of ['conference', 'at', 'series']) next.delete(name);
    if (id) next.set('conference', id);
    setParams(next, { replace: !id });
  };
  const failure = queryFailure(bookings);
  const refresh = [bookings.refetch, slots.refetch];
  const wanted = query.trim().toLowerCase();
  const rows = orderedConferences(bookings.data?.items ?? [])
    .map((item) => ({
      id: item.id,
      title: item.title,
      person: nameOf(item.learnerId),
      date: conferenceWhen(item),
      context: classesOf(item.learnerId),
      participation: conferenceOutcome(item.state),
      status: conferenceStatus(item.state),
      openAllowed: true,
    }))
    .filter((row) =>
      [row.title, row.person, row.context, row.status.label].some((text) =>
        text.toLowerCase().includes(wanted),
      ),
    );

  return (
    <>
      <ConferencesView
        kind="conferences"
        context={
          offers
            ? 'Times you offer and the conversations families booked.'
            : bookings.data?.items.length === 0
              ? 'You have no conferences yet.'
              : 'Your conversations with teachers.'
        }
        query={query}
        onQueryChange={setQuery}
        onOpen={showConference}
        onRetry={() => void bookings.refetch().catch(() => undefined)}
        state={
          failure !== undefined
            ? { kind: 'error', message: failure }
            : !bookings.data
              ? { kind: 'loading' }
              : { kind: 'ready', rows }
        }
        supportingContent={
          <Stack gap="relaxed">
            {bookings.data?.complete === false ? (
              <Notice tone="attention">
                You may have more conferences than are shown.
              </Notice>
            ) : null}
            {requested && bookings.data && !booking ? (
              <Notice tone="attention">
                That conference is not in your list. It may have been moved or
                taken back.
              </Notice>
            ) : null}
            {self ? null : (
              <Notice tone="info">
                Return to your own account to book or change a conference.
              </Notice>
            )}
            {bookable.length ? (
              <Panel title="Book a conference">
                <Stack>
                  {bookable.length > 1 ? (
                    <Field label="Learner">
                      <Select
                        value={learner?.personId ?? ''}
                        onChange={(event) =>
                          setParams(
                            event.target.value
                              ? { learnerId: event.target.value }
                              : {},
                            { replace: true },
                          )
                        }
                      >
                        <option value="">Select a learner</option>
                        {bookable.map((item) => (
                          <option key={item.personId} value={item.personId}>
                            {item.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ) : null}
                  {learner ? (
                    <CollectionState
                      query={slots}
                      itemCount={open.length}
                      loadingLabel="Loading available times."
                      emptyLabel="No times are available"
                      emptyDescription="Times appear here when a teacher offers conferences."
                      incompleteLabel="More times may be available than are shown."
                    >
                      <RecordList label="Available times" presentation="plain">
                        {open.map((item) => (
                          <RecordRow
                            key={item.id}
                            title={conferenceWhen(item)}
                            detail={item.title}
                            actions={
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`Choose ${conferenceWhen(item)}`}
                                onClick={() => setSlot(item)}
                              >
                                Choose
                              </Button>
                            }
                          />
                        ))}
                      </RecordList>
                    </CollectionState>
                  ) : null}
                </Stack>
              </Panel>
            ) : null}
            {offers ? (
              <OfferedConferences query={series} operationId={operationId} />
            ) : null}
          </Stack>
        }
      />
      <Drawer
        title={booking?.title ?? 'Conference'}
        open={booking !== undefined}
        onClose={() => showConference()}
      >
        {booking ? (
          <ConferenceDetails
            key={booking.id}
            booking={booking}
            learnerName={nameOf(booking.learnerId)}
            organizes={organized.has(booking.seriesId)}
            attends={bookable.some(
              (item) => item.personId === booking.learnerId,
            )}
            refresh={refresh}
            onClose={() => showConference()}
          />
        ) : null}
      </Drawer>
      <Drawer
        title="Book a conference"
        open={slot !== undefined}
        onClose={() => setSlot(undefined)}
      >
        {slot && learner ? (
          <BookConference
            slot={slot}
            learner={learner}
            refresh={refresh}
            onDone={() => setSlot(undefined)}
          />
        ) : null}
      </Drawer>
    </>
  );
}
