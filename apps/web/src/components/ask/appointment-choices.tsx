import {
  Button,
  Inline,
  OverflowMenu,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  changeFormLocation,
  type AppointmentChange,
  type AppointmentChoice,
} from '../../lib/ask-appointments.js';
import { useGuardedNavigate } from '../unsaved-changes-guard.js';
import { AppointmentAction } from './appointment-action.js';

/** In more rows than this, two buttons become a menu. */
const mostWithButtons = 3;
/** More than this are shown only when asked for. */
const mostAtFirst = 5;

/**
 * The appointments an answer names, each with what the person can do with it.
 * A button opens the same confirmation as an offer does, or, for a move that
 * has no time yet, the calendar's own form. Nothing is asked of the AI.
 */
export function AppointmentChoices({
  choices,
}: {
  choices: readonly AppointmentChoice[];
}) {
  const navigate = useGuardedNavigate();
  const [open, setOpen] = useState<AppointmentChange>();
  const [all, setAll] = useState(false);
  const shown = all ? choices : choices.slice(0, mostAtFirst);

  function choose(change: AppointmentChange) {
    if (change.kind !== 'move_appointment' || change.to) {
      setOpen(change);
      return;
    }
    const { path, state } = changeFormLocation(
      change.eventId,
      change.from.startsAt,
    );
    navigate(path, state);
  }

  return (
    <Stack>
      <RecordList label="Your appointments">
        {shown.map(({ eventId, title, when, actions }) =>
          open?.eventId === eventId ? (
            <RecordRow key={eventId} title={title} detail={when}>
              <AppointmentAction
                key={`${open.kind}:${open.response ?? ''}`}
                change={open}
                onClose={() => setOpen(undefined)}
              />
            </RecordRow>
          ) : (
            <RecordRow
              key={eventId}
              title={title}
              detail={when}
              actions={
                choices.length > mostWithButtons && actions.length > 1 ? (
                  <OverflowMenu
                    label={`Actions for ${title}, ${when}`}
                    items={actions.map(({ label }) => ({ id: label, label }))}
                    onSelect={(id) => {
                      const chosen = actions.find(({ label }) => label === id);
                      if (chosen) choose(chosen.change);
                    }}
                  />
                ) : (
                  actions.map(({ label, change }) => (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${label} ${title}, ${when}`}
                      onClick={() => choose(change)}
                    >
                      {label}
                    </Button>
                  ))
                )
              }
            />
          ),
        )}
      </RecordList>
      {shown.length < choices.length && (
        <Inline>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setAll(true)}
          >
            Show all {choices.length} appointments
          </Button>
        </Inline>
      )}
    </Stack>
  );
}
